"""Web configuration: round-trip masked fields, validate before atomic replacement."""

import copy
import math
import os
import tempfile
import yaml
from .providers import PROVIDERS
from .config import expand_env

MASK = "••••••••"


def public(raw):
    config = copy.deepcopy(raw)
    for name, ep in config["endpoints"].items():
        ep["_source"] = name
        for k in ("key", "api_key"):
            if ep.get(k):
                ep[k] = MASK
        if ep.get("keys"):
            ep["keys"] = [MASK] * len(ep["keys"])
        if ep.get("headers"):
            ep["headers"] = {k: MASK for k in ep["headers"]}
    for k in ("webhook", "proxy"):
        if config["defaults"].get(k):
            config["defaults"][k] = MASK
    return config


def resolve(value, old):
    if isinstance(value, dict):
        return {k: resolve(v, old.get(k) if isinstance(old, dict) else None) for k, v in value.items()}
    if isinstance(value, list):
        return [
            resolve(v, old[i] if isinstance(old, list) and i < len(old) else None) for i, v in enumerate(value)
        ]
    if value == MASK:
        if old is None:
            raise ValueError("无法恢复已脱敏的密钥，请重新输入")
        return old
    return value


def merge_endpoints(entries, raw):
    result = {}
    for name, value in entries.items():
        ep = dict(value)
        old = dict(raw.get(ep.pop("_source", name), {}))
        if old.get("key"):
            old.setdefault("api_key", old["key"])
        if ep.get("base_url", ep.get("url")) != old.get("base_url", old.get("url")) and MASK in str(ep):
            raise ValueError("地址变更，请重新填写密钥和私有请求头")
        result[name] = resolve(ep, old)
    return result


def validate(data):
    if (
        not isinstance(data, dict)
        or not isinstance(data.get("endpoints"), dict)
        or not isinstance(data.get("defaults", {}), dict)
    ):
        raise ValueError("配置需要 endpoints 与 defaults 对象")
    d = data.setdefault("defaults", {})
    for k in (
        "daily_budget",
        "budget",
        "retention_days",
        "max_parallel",
        "max_requests",
        "rounds",
        "concurrency",
        "max_tokens",
        "timeout",
        "exchange",
    ):
        if d.get(k) not in (None, ""):
            x = float(d[k])
            if (
                not math.isfinite(x)
                or x < 0
                or (k not in ("daily_budget", "budget", "exchange", "timeout") and int(x) != x)
            ):
                raise ValueError("参数无效 " + k)
    for n, ep in data["endpoints"].items():
        if not isinstance(n, str) or not n.strip() or "|" in n or not isinstance(ep, dict):
            raise ValueError("端点名称或格式无效")
        if ep.get("provider") and ep["provider"] not in PROVIDERS:
            raise ValueError("未知协议")
        for k in ("price", "extra_body", "headers"):
            if k in ep and not isinstance(ep[k], dict):
                raise ValueError(k + " 需要 JSON 对象")
        if ep.get("active_key") and not 1 <= int(ep["active_key"]) <= len(ep.get("keys", [])):
            raise ValueError("密钥编号无效")
        for price in ep.get("price", {}).values():
            if not isinstance(price, (dict, list)):
                raise ValueError("价格格式无效")
            for x in price.values() if isinstance(price, dict) else price:
                if x is not None and (float(x) < 0 or not math.isfinite(float(x))):
                    raise ValueError("价格必须是非负数")
    return data


def write(path, data):
    validate(data)
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = tempfile.NamedTemporaryFile(mode="w", encoding="utf8", dir=path.parent, delete=False)
    try:
        with handle:
            yaml.safe_dump(data, handle, allow_unicode=True, sort_keys=False)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(handle.name, path)
    finally:
        if os.path.exists(handle.name):
            os.unlink(handle.name)


def proxy(value, raw):
    return expand_env(resolve(value or MASK, raw["defaults"].get("proxy", ""))) or None
