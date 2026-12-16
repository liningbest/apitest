"""Start an isolated app + mock server for the Playwright acceptance suite."""

import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
import httpx
import yaml
import mock_server


class BrowserMock(mock_server.H):
    def handle(self):
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError):
            # Stopping an active benchmark closes its upstream stream mid-write.
            print("Mock stream closed by client", flush=True)


def main():
    with (
        tempfile.TemporaryDirectory() as temp,
        mock_server.ThreadingHTTPServer(("127.0.0.1", 0), BrowserMock) as mock,
    ):
        mock_server.OPTS.update(ttft=0.04, chunk_delay=0.01, chunks=12)
        threading.Thread(target=mock.serve_forever, daemon=True).start()
        root = Path(temp)
        cfg = root / "config.yml"
        cfg.write_text(
            yaml.safe_dump(
                dict(
                    defaults={"max_tokens": 512},
                    endpoints={
                        name: dict(
                            base_url=f"http://127.0.0.1:{mock.server_port}",
                            api_key="key-for-test",
                            models=models,
                            provider=p,
                            price={m: [1, 2] for m in models},
                        )
                        for name, p, models in [
                            ("A", "openai", ["mock-fast", "mock-slow", "mock-401"]),
                            ("B", "responses", ["mock-fast"]),
                        ]
                    },
                )
            )
        )
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        env = dict(
            os.environ,
            APITEST_DB=str(root / "db"),
            APITEST_HISTORY=str(root / "old"),
            APITEST_PING_HISTORY=str(root / "pings"),
            NO_PROXY="127.0.0.1",
            no_proxy="127.0.0.1",
        )
        proc = subprocess.Popen(
            [sys.executable, "-m", "apitest", "--config", str(cfg), "web", "--no-open", "--port", str(port)],
            env=env,
        )
        try:
            for _ in range(60):
                try:
                    if httpx.get(url, trust_env=False).is_success:
                        break
                except httpx.HTTPError:
                    pass
                time.sleep(0.1)
            subprocess.run(
                ["node", str(Path(__file__).with_name("browser.cjs")), url], check=True, env=env, timeout=120
            )
        finally:
            proc.terminate()
            proc.wait(timeout=10)
            mock.shutdown()


if __name__ == "__main__":
    main()
