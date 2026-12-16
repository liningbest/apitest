import asyncio
import base64
import io
import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch
import httpx
import yaml
import mock_server
from apitest import cli, history, lab, web, monitor
from rich.console import Console
from apitest.budget import Budget, LimitReached, cost
from apitest.config import endpoint_targets
from apitest.metrics import summarize, rank
from apitest.netcheck import diagnose
from apitest.providers import Target
from apitest.runner import RequestResult, RunOptions, do_request, _request_with_retry


class Workbench(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = mock_server.ThreadingHTTPServer(("127.0.0.1", 0), mock_server.H)
        cls.worker = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.worker.start()
        cls.url = f"http://127.0.0.1:{cls.server.server_port}"
        cls.mock = patch.dict(mock_server.OPTS, ttft=0.005, chunk_delay=0.01, chunks=8)
        cls.mock.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.worker.join()
        cls.mock.stop()

    async def asyncSetUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name)
        self.cfg = {
            "defaults": {},
            "endpoints": {
                "local": {
                    "base_url": self.url,
                    "models": ["mock-fast", "mock-slow"],
                    "api_key": "dummy-key",
                    "headers": {"X-Private": "dummy-header"},
                    "price": {"mock-fast": [1, 2]},
                }
            },
        }
        config = self.path / "config.yml"
        config.write_text(yaml.safe_dump(self.cfg))
        for obj, key, value in [
            (web, "CONFIG_PATH", config),
            (history, "LEGACY", self.path / "legacy.jsonl"),
            (history, "PING_HISTORY_PATH", self.path / "ping.jsonl"),
            (history, "HISTORY_PATH", self.path / "history.db"),
        ]:
            mock = patch.object(obj, key, value)
            mock.start()
            self.addCleanup(mock.stop)
        self.target = endpoint_targets("local", self.cfg["endpoints"]["local"])[0]
        self.api = httpx.AsyncClient(transport=httpx.ASGITransport(app=web.app), base_url="http://localhost")
        self.addAsyncCleanup(self.api.aclose)

    async def run_web(self, options, models=("mock-fast",)):
        res = await self.api.post(
            "/api/run", json={"targets": [{"endpoint": "local", "model": m} for m in models], "options": options}
        )
        self.assertEqual(res.status_code, 200, res.text)
        rid = res.json()["id"]
        await asyncio.wait_for(web.RUNS[rid].task, 6)
        return (await self.api.get("/api/run/" + rid)).json()

    async def test_protocols(self):
        for p in ("openai", "responses", "gemini", "anthropic"):
            for stream in (True, False):
                async with httpx.AsyncClient() as client:
                    r = await do_request(
                        client,
                        Target("x", p, self.url, "demo", "mock-fast"),
                        RunOptions("hello", stream=stream),
                        0,
                    )
                    self.assertTrue(r.ok, (p, stream, r.error))
                    self.assertEqual(r.ttft > 0, stream)
                    self.assertGreater(r.output_tokens, 0)
                    self.assertGreater(r.overall_tps, 0)

    async def test_incomplete_reasoning(self):
        result = await self.run_web({"rounds": 1}, ["mock-incomplete", "mock-reasoning", "mock-401"])
        self.assertEqual([r["error_kind"] for r in result["results"]], ["incomplete", "reasoning_only", "http"])
        self.assertFalse(any(result["ranking"].values()))

    async def test_retry(self):
        responses = [
            httpx.Response(502),
            httpx.Response(200, text='data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n'),
        ]
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req: responses.pop(0))) as client:
            r = await _request_with_retry(client, self.target, RunOptions("hello", retries=1), 0)
            self.assertTrue(r.ok)
            self.assertGreaterEqual(r.total, 1)
            self.assertGreaterEqual(r.ttft_text, 1)
            self.assertEqual(r.attempts[0]["status"], 502)
            self.assertEqual(summarize([r])[0].first_pass, 0)

    def test_reasoning_rate_and_small_sample(self):
        r = RequestResult(
            "A",
            "m",
            "openai",
            0,
            ok=True,
            output_tokens=100,
            reasoning_tokens=80,
            ttft=0.1,
            ttft_text=2,
            last_text=3,
            text_chunks=2,
            total=3.5,
        )
        self.assertEqual(r.tps, 20)
        self.assertIsNone(rank(summarize([r]))["stable"])

    async def test_comparison_and_download(self):
        snap = await self.run_web({"baseline": "local/mock-fast", "rounds": 1}, ["mock-fast", "mock-slow"])
        self.assertTrue(snap["summaries"][0]["baseline"])
        for kind, rid in [("run", snap["id"]), ("history", snap["history_id"])]:
            for fmt in ("json", "csv", "md", "html"):
                res = await self.api.get(f"/api/{kind}/{rid}/export?fmt={fmt}")
                self.assertEqual(res.status_code, 200)
                if fmt == "json":
                    self.assertEqual(res.json()["summaries"], snap["summaries"])
                self.assertNotIn("dummy-key", res.text)
            invalid = await self.api.get(f"/api/{kind}/{rid}/export?fmt=unknown")
            self.assertEqual(invalid.status_code, 400)
            self.assertIn("json/csv/md/html", invalid.json()["error"])
        after = (await self.api.get("/api/run/" + snap["id"])).json()
        self.assertEqual(snap["elapsed"], after["elapsed"])
        changed = await self.run_web({"rounds": 1, "prompt": "other"})
        self.assertNotEqual(
            snap["meta"]["fingerprints"]["local/mock-fast"], changed["meta"]["fingerprints"]["local/mock-fast"]
        )

    def test_lab_cli_tables(self):
        parser = cli.build_parser()
        for mode, header in [
            ("inspect", "检查项"),
            ("batch", "返回模型或错误"),
            ("consistency", "精确匹配"),
            ("ladder", "建议并发"),
            ("protocols", "协议"),
        ]:
            with self.subTest(mode=mode):
                args = parser.parse_args(
                    [
                        "lab",
                        "-e",
                        "local:mock-fast",
                        "--mode",
                        mode,
                        "--checks",
                        "models,stream",
                        "--steps",
                        "1,2",
                        "--repeat",
                        "1",
                    ]
                )
                out = io.StringIO()
                with patch.object(cli, "console", Console(file=out, width=100)):
                    self.assertEqual(cli.cmd_lab(args, self.cfg), 0)
                self.assertIn(header, out.getvalue())
                self.assertIn("local / mock-fast", out.getvalue())
                self.assertNotIn("'rows':", out.getvalue())

    def test_lab_cli_json_and_stop(self):
        base = [
            "lab",
            "-e",
            "local:mock-fast",
            "--mode",
            "ladder",
            "--steps",
            "1,2",
            "--repeat",
            "1",
            "--max-requests",
            "1",
        ]
        parser = cli.build_parser()
        out = io.StringIO()
        with patch("sys.stdout", out):
            self.assertEqual(cli.cmd_lab(parser.parse_args(base + ["--json"]), self.cfg), 2)
        result = json.loads(out.getvalue())
        self.assertEqual(result["budget"]["requests"], 1)
        self.assertEqual(len(result["rows"]), 1)
        self.assertTrue(result["stopped"])
        table = io.StringIO()
        with patch.object(cli, "console", Console(file=table, width=100)):
            self.assertEqual(cli.cmd_lab(parser.parse_args(base), self.cfg), 2)
        self.assertIn(result["stopped"], table.getvalue())

    async def test_masked_roundtrip(self):
        res = await self.api.get("/api/config")
        self.assertNotIn("dummy-key", res.text)
        self.assertNotIn("dummy-header", res.text)
        self.assertNotIn("dummy-key", (await self.api.get("/api/config/raw")).text)
        c = res.json()
        c["endpoints"]["new"] = c["endpoints"].pop("local")
        self.assertEqual((await self.api.post("/api/config", json=c)).status_code, 200)
        self.assertEqual(web._raw_config()["endpoints"]["new"]["api_key"], "dummy-key")
        response = await self.api.post("/api/backup", json={})
        self.assertIn("dummy-key", response.text)
        self.assertEqual(
            (await self.api.post("/api/backup", headers={"Origin": "https://other.invalid"}, json={})).status_code,
            403,
        )
        self.assertEqual((await self.api.post("/api/restore", json={"yaml": "invalid"})).status_code, 400)
        self.assertEqual((await self.api.post("/api/restore", json={"yaml": response.text})).status_code, 200)

    def test_legacy_import(self):
        rec = {
            "id": "old",
            "meta": {"time": "2020-03-01 00:00:00"},
            "summaries": [],
            "results": [{"text": "answer"}],
        }
        history.LEGACY.write_text(json.dumps(rec) + "\nbad line")
        history.PING_HISTORY_PATH.write_text(json.dumps({"endpoint": "e", "id": "ping1", "time": "2020-01-01"}))
        self.assertEqual(history.find_run("old"), rec)
        self.assertEqual(len(history.load_pings("e")), 1)
        history.annotate("old", {"favorite": True, "note": "hello"})
        history.retain(1)
        self.assertEqual(history.find_run("old")["meta"]["note"], "hello")
        self.assertEqual(len(history.load_pings()), 0)
        history.clear()
        history._ready.clear()
        self.assertEqual(history.load_runs(), [])
        self.assertTrue(history.LEGACY.exists())

    def test_budget(self):
        self.target.pricing = dict(cached=0.5, written=1.25, reasoning=3, multiplier=2)
        self.assertAlmostEqual(cost(self.target, 100, 20, 5, 20, 20), 0.00028)
        a, b = Budget(2, 0.01, 0.01), Budget(2, 0.01, 0.01)
        reservation = a.reserve(0.009)
        with self.assertRaises(LimitReached):
            b.reserve(0.002)
        a.settle(reservation, 0.001)
        b.reserve(0.002)
        with self.assertRaises(LimitReached):
            b.reserve(None)
        with self.assertRaises(LimitReached):
            b.reserve(0.009)
        b.reserve(0.001)
        with self.assertRaises(LimitReached):
            b.reserve(0.001)

    async def test_web_limit(self):
        snap = await self.run_web({"max_requests": 2, "rounds": 3, "warmup": 1})
        self.assertEqual(snap["status"], "stopped")
        self.assertEqual(snap["meta"]["budget"]["requests"], 2)
        self.assertEqual(len(snap["results"]), 1)

    async def test_privacy_and_filters(self):
        self.cfg["defaults"]["save_text"] = False
        web.CONFIG_PATH.write_text(yaml.safe_dump(self.cfg))
        snap = await self.run_web({"rounds": 1, "prompt": "private", "tag": "demo"})
        record = history.find_run(snap["history_id"])
        self.assertNotIn("private", str(record))
        self.assertFalse(record["results"][0]["text"])
        res = await self.api.get("/api/history?summary=1&provider=openai&model=mock-fast&target=local&tag=demo")
        self.assertNotIn("results", res.json()[0])
        self.assertEqual((await self.api.get("/api/history?offset=1")).json(), [])

    async def test_checks_and_media(self):
        rows = []
        body = {
            "checks": [
                "network",
                "models",
                "openai",
                "anthropic",
                "gemini",
                "responses",
                "stream",
                "tool",
                "json",
                "schema",
                "turns",
                "vision",
                "context",
                *lab.AUX,
            ],
            "audio": base64.b64encode(b"RIFFdemo").decode(),
        }
        await lab.evaluate([self.target], body, lab.options(body, {}), rows)
        self.assertEqual(len(rows), len(body["checks"]) + 1)
        self.assertFalse([r for r in rows if not r["ok"]], rows)

    async def test_batch_ladder_and_consistency(self):
        for mode in ["batch", "consistency", "ladder"]:
            rows = []
            body = {"mode": mode, "steps": "1,2", "repeat": 2}
            await lab.evaluate([self.target], body, lab.options(body, {}), rows)
            self.assertEqual(len(rows), 1 if mode == "batch" else 2)
            if mode == "consistency":
                self.assertTrue(all(r["format_ok"] for r in rows))
            if mode == "ladder":
                self.assertEqual(rows[-1]["n"], 4)
        self.assertTrue(lab.catalog())

    async def test_monitor_transition(self):
        monitor.update({"endpoint": "local", "model": "mock-fast", "threshold": 2}, self.cfg)
        t = monitor.tasks()[0]
        self.assertTrue(monitor.eligible(t, time.time() + 1))
        responses = [False, False, False, True, True]

        async def fake(*args):
            return RequestResult("local", "mock-fast", "openai", 0, ok=responses.pop(0))

        with patch.object(monitor, "do_request", fake):
            for _ in range(5):
                await monitor.tick(t, self.cfg)
        self.assertEqual([r["notice"] for r in monitor.list_samples(1)], ["", "故障", "", "恢复", ""])
        monitor.update({"id": t["id"], "enabled": False}, self.cfg)
        self.assertFalse(monitor.eligible(monitor.tasks()[0], time.time() + 1))
        monitor.update({"id": t["id"], "delete": True}, self.cfg)
        self.assertEqual(monitor.tasks(), [])

    async def test_ping(self):
        for code in (401, 403, 404, 429, 500):
            self.assertTrue(diagnose(code))
        res = await self.api.post("/api/ping", json={"endpoint": "local", "rounds": 1})
        r = res.json()["rows"][0]
        self.assertEqual(r["status"], 200)
        self.assertGreaterEqual(r["http"], sum(r[k] for k in ("dns", "tcp", "tls", "wait", "read")))

    def test_cannot_raise_configured_budget(self):
        x = Budget.from_settings({"max_requests": 40, "budget": 5}, {"max_requests": 2, "budget": 1})
        self.assertEqual((x.maximum, x.limit), (2, 1))
        with self.assertRaises(ValueError):
            Budget.from_settings({"max_requests": 0.5}, {})

    async def test_protocol_comparison(self):
        rows = []
        await lab.evaluate([self.target], {"mode": "protocols", "repeat": 1}, lab.options({}, {}), rows)
        self.assertEqual(len(rows), 4)
        self.assertTrue(all(x["ok"] and x["ttft"] > 0 for x in rows))

    async def test_monitor_webhook(self):
        from unittest.mock import AsyncMock

        self.cfg["defaults"]["webhook"] = "https://hooks.invalid/notify"
        monitor.update({"endpoint": "local", "model": "mock-fast", "threshold": 1}, self.cfg)
        t = monitor.tasks()[0]

        def result(ok):
            return RequestResult("local", "mock-fast", "openai", 0, ok=ok)

        call = AsyncMock(return_value=httpx.Response(200, request=httpx.Request("POST", "http://localhost")))
        with (
            patch.object(httpx.AsyncClient, "post", call),
            patch.object(monitor, "do_request", side_effect=[result(False), result(False), result(True)]),
        ):
            for _ in range(3):
                await monitor.tick(t, self.cfg)
        self.assertEqual([r.kwargs["json"]["event"] for r in call.await_args_list], ["down", "recovered"])
        self.assertNotIn("dummy-key", str(call.await_args_list))

    async def test_special_price_and_annotation(self):
        rec = await self.run_web({"rounds": 1})
        meta = history.annotate(rec["history_id"], {"billed_usd": 0.5})["meta"]
        self.assertEqual(meta["billed_usd"], 0.5)
        self.assertNotEqual(meta["budget"]["estimated_usd"], 0.5)
