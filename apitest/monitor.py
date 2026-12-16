"""Local scheduler. Only explicitly created tasks are eligible to make requests."""

import asyncio
import datetime as dt
import json
import time
import uuid
import httpx
from .history import database, encode, retain
from .config import endpoint_targets, expand_env
from .lab import options, numeric
from .budget import LimitReached
from .runner import make_client, do_request


def tasks():
    with database() as db:
        return [json.loads(r[0]) for r in db.execute("SELECT config FROM tasks")]


def save(t):
    with database() as db:
        db.execute("INSERT OR REPLACE INTO tasks VALUES(?,?)", (t["id"], encode(t)))


def update(body, cfg):
    now = time.time()
    if body.get("id"):
        t = next((x for x in tasks() if x["id"] == body["id"]), None)
        if not t:
            raise ValueError("任务不存在")
        if body.get("delete"):
            with database() as db:
                db.execute("DELETE FROM tasks WHERE id=?", (t["id"],))
            return
        t["enabled"] = bool(body["enabled"])
        t["next"] = now
        if t["enabled"] and t["until"] <= now:
            raise ValueError("任务已到期，请新建")
    else:
        name, model = body["endpoint"], body["model"]
        target = endpoint_targets(name, expand_env(cfg["endpoints"][name]), [model])[0]
        hours = body.get("hours") or "00:00-00:00"
        a, b = hours.split("-")
        for v in (a, b):
            dt.datetime.strptime(v, "%H:%M")
        t = dict(
            id=uuid.uuid4().hex[:12],
            endpoint=name,
            model=model,
            interval=numeric(body.get("interval", 5), 1, 1440),
            threshold=numeric(body.get("threshold", 3), 1, 100),
            hours=hours,
            enabled=True,
            next=now,
            until=now + numeric(body.get("days", 7), 1, 3650) * 86400,
            failures=0,
            down=False,
            reason="",
            origin=target.base_url,
            provider=target.provider,
        )
    save(t)


def eligible(t, now):
    if not t["enabled"] or t["until"] <= now or t["next"] > now:
        return False
    a, b = t["hours"].split("-")
    minute = time.strftime("%H:%M", time.localtime(now))
    return a <= minute < b if a < b else minute >= a or minute < b


async def tick(t, cfg):
    d = expand_env(cfg["defaults"])
    error = notice = ""
    ttft = tps = 0
    ok = False
    name = t["endpoint"]
    try:
        ep = expand_env(cfg["endpoints"][name])
        if ep.get("disabled"):
            raise LimitReached("端点已停用")
        target = endpoint_targets(name, ep, [t["model"]])[0]
        if target.base_url != t["origin"] or target.provider != t["provider"]:
            raise LimitReached("地址或协议发生变化，请重建任务")
        opts = options({}, d)
        async with make_client(opts) as client:
            r = await do_request(client, target, opts, 0)
            ok, ttft, tps, error = r.ok, r.ttft, r.tps, r.error
    except (KeyError, LimitReached) as exc:
        t["reason"] = str(exc) if isinstance(exc, LimitReached) else "配置不存在"
        save(t)
        return
    except Exception as exc:
        error = type(exc).__name__
    if t not in tasks():
        return
    t["reason"] = ""
    t["failures"] = 0 if ok else t["failures"] + 1
    if ok and t["down"]:
        notice = "恢复"
    if not t["down"] and t["failures"] >= t["threshold"]:
        notice = "故障"
    if notice:
        t["down"] = not ok
    save(t)
    now = time.time()
    with database() as db:
        db.execute(
            "INSERT INTO samples(task,at,endpoint,model,ok,ttft,tps,error,notice) VALUES(?,?,?,?,?,?,?,?,?)",
            (t["id"], now, name, t["model"], ok, ttft, tps, error, notice),
        )
    if notice and d.get("webhook"):
        try:
            async with httpx.AsyncClient(timeout=8) as c:
                res = await c.post(
                    d["webhook"],
                    json=dict(
                        event="recovered" if ok else "down",
                        endpoint=name,
                        model=t["model"],
                        at=now,
                        failures=t["failures"],
                    ),
                )
                res.raise_for_status()
        except Exception:
            if t in tasks():
                t["reason"] = "Webhook 发送失败"
                save(t)


async def scheduler(config):
    last = None
    while True:
        try:
            cfg = config()
            day = time.strftime("%Y-%m-%d")
            if last != day:
                retain(int(cfg["defaults"].get("retention_days") or 0))
                last = day
            for t in tasks():
                now = time.time()
                if eligible(t, now) and t in tasks():
                    t["next"] = now + t["interval"] * 60
                    save(t)
                    await tick(t, cfg)
        except Exception:
            import logging

            logging.exception("监控调度异常")
        await asyncio.sleep(5)


def list_samples(days):
    with database() as db:
        return [
            dict(r)
            for r in db.execute("SELECT * FROM samples WHERE at>=? ORDER BY at", (time.time() - days * 86400,))
        ]
