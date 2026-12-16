"""Bounded, opt-in capability probes and model comparisons."""

from __future__ import annotations
import asyncio
import base64
import json
import re
import secrets
import time
import struct
import zlib
from dataclasses import replace
from .budget import Budget, LimitReached, estimate, cost
from .history import database, encode
from .metrics import Stats
from .providers import PROVIDERS, build_body, parse_nonstream, models_url, chat_url, auth_headers, parse_models
from .runner import RunOptions, make_client, do_request, run_all
from .netcheck import diagnose, ping_once


def remember(t, kind, data):
    with database() as db:
        db.execute(
            "INSERT OR REPLACE INTO checks VALUES(?,?,?,?,?)", (t.name, t.model, kind, time.time(), encode(data))
        )


def catalog():
    with database() as db:
        return [
            dict(endpoint=r["endpoint"], model=r["model"], kind=r["kind"], at=r["at"], data=json.loads(r["data"]))
            for r in db.execute("SELECT * FROM checks ORDER BY at DESC")
        ]


def numeric(value, lo, hi):
    v = int(value)
    if not lo <= v <= hi:
        raise ValueError(f"取值范围 {lo}–{hi}")
    return v


def options(body, defaults):
    cap = numeric(defaults.get("max_parallel") or 64, 1, 512)
    return RunOptions(
        prompt="Reply with just OK.",
        max_tokens=96,
        rounds=1,
        keep_text=True,
        timeout=numeric(body.get("timeout") or defaults.get("timeout") or 60, 1, 3600),
        max_parallel=cap,
        proxy=body.get("proxy") or defaults.get("proxy") or None,
        verify_ssl=not body.get("insecure"),
        budget=Budget.from_settings(body, defaults, 100),
    )


def protocol_target(t, p):
    url = t.base_url.rstrip("/")
    if not url:
        if p != "gemini":
            raise ValueError("请先指定网关 URL")
        return t
    url = re.sub(r"/(responses|messages|chat/completions|models/[^/]+:(?:streamG|g)enerateContent.*)$", "", url)
    if p == "gemini":
        url = re.sub("/v1$", "", url)
    elif url.endswith("/v1beta"):
        url = url[:-7]
    return replace(t, base_url=url, provider=p)


def swatch():
    # A random solid color for a local vision challenge.
    color = secrets.choice(["red", "green", "blue"])
    rgb = bytes(255 if c == color else 0 for c in ["red", "green", "blue"])

    def chunk(k, b):
        return struct.pack(">I", len(b)) + k + b + struct.pack(">I", zlib.crc32(k + b))

    raw = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", 64, 64, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress((b"\0" + rgb * 64) * 64))
        + chunk(b"IEND", b"")
    )
    return color, base64.b64encode(raw).decode()


def challenge(t, k, n):
    code = secrets.token_hex(4)
    schema = {
        "type": "object",
        "properties": {"code": {"type": "string"}},
        "required": ["code"],
        "additionalProperties": False,
    }
    prompt = f'Return only a JSON object with exactly this field: {{"code":"{code}"}}.'
    if k == "tool":
        prompt = f"Call echo with code {code}. No text."
    if k == "vision":
        prompt = "Which color fills this image? Reply only red, green or blue."
    if k == "turns":
        prompt = "Repeat only the earlier code."
    if k == "context":
        prompt = (
            "Secret code: " + code + "\n" + (" apple" * n) + "\nWhat was the secret code? Output only the code."
        )
    b = build_body(t, prompt, None, 128, None, False)
    p = t.provider
    if k == "tool":
        fn = {"name": "echo", "description": "Echo exactly the supplied code", "parameters": schema}
        if p == "openai":
            b.update(tools=[{"type": "function", "function": fn}], tool_choice="required")
        elif p == "responses":
            b.update(tools=[{"type": "function", **fn}], tool_choice="required")
        elif p == "anthropic":
            b.update(
                tools=[{"name": "echo", "description": "Echo code", "input_schema": schema}],
                tool_choice={"type": "tool", "name": "echo"},
            )
        else:
            b.update(tools=[{"functionDeclarations": [fn]}], toolConfig={"functionCallingConfig": {"mode": "ANY"}})
    if k in ("json", "schema"):
        structured = k == "schema"
        form = (
            {"type": "json_schema", "name": "check", "strict": True, "schema": schema}
            if structured
            else {"type": "json_object"}
        )
        if p == "openai":
            b["response_format"] = (
                {"type": "json_schema", "json_schema": {x: y for x, y in form.items() if x != "type"}}
                if structured
                else form
            )
        if p == "responses":
            b["text"] = {"format": form}
        if p == "gemini":
            b["generationConfig"]["responseMimeType"] = "application/json"
            if structured:
                b["generationConfig"]["responseJsonSchema"] = schema
        if p == "anthropic":
            if not structured:
                raise ValueError("此协议未配置独立 JSON Mode 探测，请使用 Schema")
            b["output_config"] = {"format": {"type": "json_schema", "schema": schema}}
    if k == "turns":
        messages = [
            {"role": "user", "content": "Remember " + code},
            {"role": "assistant", "content": "OK"},
            {"role": "user", "content": prompt},
        ]
        if p == "gemini":
            b["contents"] = [
                {"role": "model" if m["role"] == "assistant" else "user", "parts": [{"text": m["content"]}]}
                for m in messages
            ]
        else:
            b["input" if p == "responses" else "messages"] = messages
    if k == "vision":
        code, png = swatch()
        data = "data:image/png;base64," + png
        if p == "responses":
            b["input"] = [
                {
                    "role": "user",
                    "content": [
                        {"type": "input_text", "text": prompt},
                        {"type": "input_image", "image_url": data},
                    ],
                }
            ]
        elif p == "gemini":
            b["contents"][0]["parts"].append({"inlineData": {"mimeType": "image/png", "data": png}})
        else:
            image = (
                {"type": "image_url", "image_url": {"url": data}}
                if p == "openai"
                else {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": png}}
            )
            b["messages"][-1]["content"] = [{"type": "text", "text": prompt}, image]
    return b, code


def tool_ok(p, obj, code):
    if p == "openai":
        fn = obj["choices"][0]["message"]["tool_calls"][0]["function"]
    elif p == "responses":
        fn = next(x for x in obj["output"] if x["type"] == "function_call")
    elif p == "anthropic":
        fn = next(x for x in obj["content"] if x["type"] == "tool_use")
    else:
        fn = next(x["functionCall"] for x in obj["candidates"][0]["content"]["parts"] if "functionCall" in x)
    args = fn.get("arguments", fn.get("args", fn.get("input")))
    if isinstance(args, str):
        args = json.loads(args)
    return fn.get("name") == "echo" and args == {"code": code}


AUX = {
    "embedding": "embeddings",
    "rerank": "rerank",
    "image": "images/generations",
    "speech": "audio/speech",
    "transcribe": "audio/transcriptions",
}


async def probe(client, t, k, opts, body):
    headers = auth_headers(t)
    if k == "network":
        opts.budget.reserve(0)
        ping = await asyncio.to_thread(ping_once, t, opts.timeout, opts.proxy, opts.verify_ssl)
        return bool(ping.status), (
            f"网络可达 · HTTP {ping.status} · {ping.http:.3f}s · " + (ping.error or "模型列表请求已接受")
        ) if ping.status else ping.error
    if k == "models":
        opts.budget.reserve(0)
        res = await client.get(models_url(t), headers=headers)
        if not res.is_success:
            return False, diagnose(res.status_code)
        models = parse_models(t.provider, res.json())
        return bool(models), f"HTTP {res.status_code} · 请求已接受 · {len(models)} 个模型 · " + (
            "已列出" if any(m["id"] == t.model for m in models) else "未列出当前模型"
        )
    if k in PROVIDERS or k == "stream":
        target = t if k == "stream" else protocol_target(t, k)
        r = await do_request(client, target, replace(opts, stream=k == "stream"), 0)
        return r.ok, r.error or f"HTTP {r.status_code} · {r.total:.3f}s · {r.response_model or t.model}" + (
            f" · 首字 {r.ttft:.3f}s · {r.text_chunks} 段 · 最大间隔 {r.max_gap:.3f}s · "
            + ("疑似缓冲" if r.buffered else "分段到达")
            + " · "
            + ("估算" if r.tokens_estimated else "usage")
            + f" · 思考 {r.reasoning_tokens} tok / {r.reasoning_chars} 字"
            if k == "stream"
            else ""
        )
    if k in AUX:
        url = models_url(t).removesuffix("/models") + "/" + AUX[k]
        payload = {
            "embedding": {"input": "apple"},
            "rerank": {"query": "apple", "documents": ["car", "apple"]},
            "image": {"prompt": "A blue ceramic cup on a table", "n": 1},
            "speech": {"input": "Hello", "voice": "alloy"},
            "transcribe": {},
        }[k]
        args = {"json": {"model": t.model, **payload}}
        if k == "transcribe":
            audio = base64.b64decode(body.get("audio", ""), validate=True)
            if not audio or len(audio) > 5_000_000:
                raise ValueError("请选择 5MB 内的 WAV 或 MP3")
            headers.pop("Content-Type", None)
            args = {
                "data": {"model": t.model},
                "files": {"file": ("clip.wav" if audio[:4] == b"RIFF" else "clip.mp3", audio)},
            }
        flat = body.get("unit_price")
        opts.budget.reserve(float(flat) if flat not in (None, "") and float(flat) > 0 else None)
        res = await client.post(url, headers=headers, **args)
        if not res.is_success:
            return False, diagnose(res.status_code)
        if k == "speech":
            return res.headers.get("content-type", "").startswith("audio/") and bool(
                res.content
            ), f"{len(res.content)} bytes"
        data = res.json()
        if k == "embedding":
            v = data["data"][0]["embedding"]
            return isinstance(v, list) and bool(v), f"{len(v)} dimensions"
        if k == "rerank":
            return data["results"][0]["index"] == 1, "首位文档索引 " + str(data["results"][0]["index"])
        if k == "image":
            return bool(data["data"][0].get("url") or data["data"][0].get("b64_json")), "图像响应结构"
        return bool(data.get("text", "").strip()), f"{len(data.get('text', ''))} 字"
    n = numeric(body.get("context") or 4096, 64, 131072)
    b, code = challenge(t, k, n)
    reservation = opts.budget.reserve(estimate(t, json.dumps(b), 128))
    res = await client.post(chat_url(t, False), headers=headers, json=b)
    if not res.is_success:
        return False, diagnose(res.status_code)
    obj = res.json()
    text, _, usage, stop = parse_nonstream(t.provider, obj)
    if usage.get("input") and usage.get("output"):
        opts.budget.settle(
            reservation,
            cost(
                t,
                usage["input"],
                usage["output"],
                usage.get("reasoning", 0),
                usage.get("cached", 0),
                usage.get("written", 0),
            ),
        )
    if k == "tool":
        try:
            ok = tool_ok(t.provider, obj, code)
        except (StopIteration, KeyError, IndexError, TypeError, ValueError):
            ok = False
        return ok, "echo · 函数名与参数" + ("匹配" if ok else "缺失或不匹配")
    if k in ("json", "schema"):
        try:
            ok = json.loads(text) == {"code": code}
        except ValueError:
            ok = False
        return ok, "字段、类型与随机值" + ("匹配" if ok else "不匹配")
    ok = text.strip().lower() == code
    return ok, ("匹配" if ok else "答案不匹配") + (
        f" · {n} 重复词 · 输入 {usage.get('input') or '未知'} tok" if k == "context" else ""
    )


def clean_error(t, exc):
    msg = str(exc)[:300] or type(exc).__name__
    for v in (t.api_key, *t.headers.values()):
        if v:
            msg = msg.replace(str(v), "••••")
    return msg


async def inspect(client, t, opts, body, emit):
    kinds = body.get("checks") or [
        "network",
        "models",
        *PROVIDERS,
        "stream",
        "tool",
        "json",
        "schema",
        "turns",
        "vision",
    ]
    for k in dict.fromkeys(kinds):
        if k not in (
            "network",
            "models",
            *PROVIDERS,
            "stream",
            "tool",
            "json",
            "schema",
            "turns",
            "vision",
            "context",
            *AUX,
        ):
            raise ValueError("未知检查")
        start = time.perf_counter()
        try:
            ok, detail = await probe(client, t, k, opts, body)
        except LimitReached:
            raise
        except Exception as exc:
            ok, detail = False, clean_error(t, exc)
        row = dict(check=k, ok=ok, detail=detail, elapsed=time.perf_counter() - start)
        if k == "models":
            denied = "HTTP 401" in detail or "HTTP 403" in detail
            emit(
                t,
                dict(
                    check="auth",
                    ok=True if ok else (False if denied else None),
                    detail="列表接口接受当前凭据，生成权限单独检测" if ok else detail,
                    elapsed=row["elapsed"],
                ),
            )
        remember(t, k, row)
        emit(t, row)


async def ladder(t, opts, body, emit):
    steps = sorted(set(numeric(x, 1, opts.max_parallel) for x in str(body.get("steps", "1,2,4,8")).split(",")))
    repeats = numeric(body.get("repeat") or 2, 1, 100)
    threshold = numeric(body.get("stop_rate") or 20, 1, 100) / 100
    best = 0
    suggested = None
    first_limit = knee = None
    baseline = None
    for c in steps:
        if opts.budget.maximum and opts.budget.count + c * repeats > opts.budget.maximum:
            raise LimitReached("剩余请求额度不足以跑完下一阶")
        cfg = replace(
            opts,
            rounds=c * repeats,
            concurrency=c,
            prompt=body.get("prompt") or "Write 80 words about clouds.",
            max_tokens=numeric(body.get("tokens") or 160, 1, 8192),
        )
        started = time.perf_counter()
        rows = await run_all([t], cfg)
        elapsed = time.perf_counter() - started
        good = [r for r in rows if r.ok]
        rate = len(good) / len(rows)
        limited = sum(r.status_code == 429 for r in rows) / len(rows)
        p95 = Stats.of([r.ttft for r in good]).p95
        throughput = sum(r.output_tokens for r in good) / elapsed
        if limited and not first_limit:
            first_limit = c
        if baseline is None:
            baseline = p95
        if not knee and (rate < 0.95 or p95 > baseline * 2 or (best and throughput < best * 1.10)):
            knee = c
        if rate >= 0.95 and not limited and throughput > best and p95 <= baseline * 2:
            best, suggested = throughput, c
        emit(
            t,
            dict(
                concurrency=c,
                n=len(rows),
                success=rate,
                ttft=p95,
                tps=Stats.of([r.tps for r in good]).mean,
                total_tps=throughput,
                limited=limited,
                suggested=suggested,
                knee=knee,
                first_limit=first_limit,
                delta=p95 - baseline,
                peak=best,
                estimated=any(r.tokens_estimated for r in good),
                error=next((r.error for r in rows if r.error), ""),
            ),
        )
        if 1 - rate + 1e-9 >= threshold:
            raise LimitReached("达到阶梯异常停止阈值")


async def evaluate(targets, body, opts, rows):
    mode = body.get("mode", "inspect")

    def emit(t, data):
        rows.append({**data, "endpoint": t.name, "model": t.model})

    async with make_client(opts) as client:
        for t in targets:
            if mode == "protocols":
                repeat = numeric(body.get("repeat") or 3, 1, 50)
                for i in range(repeat):
                    for protocol in PROVIDERS:
                        try:
                            target = protocol_target(t, protocol)
                            r = await do_request(
                                client,
                                target,
                                replace(
                                    opts,
                                    prompt=body.get("prompt") or opts.prompt,
                                    max_tokens=numeric(body.get("tokens") or 128, 1, 8192),
                                ),
                                i,
                            )
                            emit(
                                t,
                                dict(
                                    provider=protocol,
                                    index=i + 1,
                                    ok=r.ok,
                                    ttft=r.ttft,
                                    total=r.total,
                                    tps=r.tps,
                                    error=r.error,
                                    estimated=r.tokens_estimated,
                                    buffered=r.buffered,
                                ),
                            )
                        except LimitReached:
                            raise
                        except Exception as exc:
                            emit(t, dict(provider=protocol, index=i + 1, ok=False, error=clean_error(t, exc)))
            elif mode == "inspect":
                await inspect(client, t, opts, body, emit)
            elif mode == "ladder":
                await ladder(t, opts, body, emit)
            elif mode in ("batch", "consistency"):
                repeat = 1 if mode == "batch" else numeric(body.get("repeat") or 3, 1, 30)
                prompt = body.get("prompt") or (
                    "Output only the exact string OK" if mode == "consistency" else opts.prompt
                )
                for i in range(repeat):
                    r = await do_request(
                        client,
                        t,
                        replace(opts, prompt=prompt, max_tokens=numeric(body.get("tokens") or 96, 1, 8192)),
                        i,
                    )
                    data = r.to_dict()
                    data.pop("attempts", None)
                    data.pop("text", None)
                    if mode == "batch":
                        remember(t, "batch", data)
                    else:
                        data["format_ok"] = r.ok and r.text.strip() == (body.get("expected") or "OK")
                        data["mismatch"] = bool(r.response_model and r.response_model != t.model)
                        if body.get("preview"):
                            data["preview"] = r.text[:250]
                    emit(t, data)
            else:
                raise ValueError("未知任务类型")
