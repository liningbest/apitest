"""连通性诊断：DNS / TCP / TLS / HTTP 各阶段耗时。"""

from __future__ import annotations

import http.client
import socket
import ssl
import time
from dataclasses import dataclass
from typing import Optional
from urllib.parse import urlparse

import httpx

from .providers import Target, auth_headers, models_url


@dataclass
class PingResult:
    host: str
    ip: str = ""
    dns: float = 0.0
    tcp: float = 0.0
    tls: float = 0.0
    wait: float = 0
    read: float = 0
    http: float = 0.0
    status: int = 0
    error: str = ""
    server: str = ""

    @property
    def ok(self) -> bool:
        return not self.error


def ping_once(
    target: Target, timeout: float = 10.0, proxy: Optional[str] = None, verify: bool = True
) -> PingResult:
    url = models_url(target)
    u = urlparse(url)
    host = u.hostname or ""
    port = u.port or (443 if u.scheme == "https" else 80)
    r = PingResult(host=host)
    if proxy:
        # 走代理时无法拆分阶段，只测 HTTP
        return _http_only(target, url, r, timeout, proxy, verify)
    t0 = time.perf_counter()
    sock = None
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        t1 = time.perf_counter()
        r.dns = t1 - t0
        for family, kind, proto, _, addr in infos:
            sock = socket.socket(family, kind, proto)
            sock.settimeout(timeout)
            try:
                sock.connect(addr)
                r.ip = addr[0]
                break
            except OSError as exc:
                sock.close()
                last = exc
        else:
            raise last
        r.tcp = time.perf_counter() - t1
        if u.scheme == "https":
            ctx = ssl.create_default_context()
            if not verify:
                ctx.check_hostname = False
                ctx.verify_mode = ssl.CERT_NONE
            t2 = time.perf_counter()
            sock = ctx.wrap_socket(sock, server_hostname=host)
            r.tls = time.perf_counter() - t2
        conn = http.client.HTTPConnection(host, port, timeout=timeout)
        conn.sock = sock
        t3 = time.perf_counter()
        conn.request(
            "GET",
            u.path + ("?" + u.query if u.query else ""),
            headers={**auth_headers(target), "Connection": "close"},
        )
        with conn.getresponse() as resp:
            t4 = time.perf_counter()
            r.wait = t4 - t3
            r.status = resp.status
            r.server = resp.getheader("server", "")
            resp.read(4 * 1024 * 1024)
            r.read = time.perf_counter() - t4
            r.http = time.perf_counter() - t0
            r.error = diagnose(r.status)
    except Exception as exc:
        r.error = f"{type(exc).__name__}: {exc}"
    finally:
        if sock:
            sock.close()
    return r


def diagnose(status):
    if 200 <= status < 300:
        return ""
    why = {401: "鉴权失败", 403: "没有权限", 404: "路径或模型不存在", 429: "限流或配额不足"}.get(
        status, "上游错误" if status >= 500 else "请求未成功"
    )
    return f"HTTP {status} · {why}"


def _http_only(
    target: Target, url: str, r: PingResult, timeout: float, proxy: Optional[str], verify: bool
) -> PingResult:
    kwargs = dict(timeout=timeout, verify=verify, follow_redirects=False)
    if proxy:
        kwargs["proxy"] = proxy
    try:
        with httpx.Client(**kwargs) as c:
            t3 = time.perf_counter()
            resp = c.get(url, headers=auth_headers(target))
            r.http = time.perf_counter() - t3
            r.status = resp.status_code
            r.server = resp.headers.get("server", "") or resp.headers.get("cf-ray", "")
            r.error = diagnose(resp.status_code)
    except Exception as e:  # noqa: BLE001
        r.error = f"{e.__class__.__name__}: {e}"
    return r
