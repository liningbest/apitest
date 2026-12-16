<div align="center">

<img src="apitest/static/favicon.svg" width="72" alt="apitest">

# apitest

**Benchmark, test and monitor LLM APIs from a local web UI or the command line.**

[![Python](https://img.shields.io/badge/python-3.9%2B-3776ab?logo=python&logoColor=white)](https://www.python.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![CI](https://github.com/liningbest/apitest/actions/workflows/ci.yml/badge.svg)](https://github.com/liningbest/apitest/actions)

[简体中文](README.zh-CN.md) · [Quick start](#quick-start) · [Web UI](#web-ui) · [Metrics](#metrics) · [Changelog](CHANGELOG.md)

</div>

---

How much longer do users wait for the first visible word when the same model runs through a gateway? At what concurrency do requests start to fail?

**apitest** sends the same prompt to multiple endpoints and compares first-token latency, visible text speed, success rate and estimated cost. It supports **OpenAI Chat Completions, OpenAI Responses, Anthropic Messages and Google Gemini**, including compatible gateways.

<p align="center"><img src="docs/screenshots/summary.png" width="880" alt="Two mock models compared by latency, throughput and success rate"></p>

## What you can do

| Task | What to look for |
|---|---|
| Compare gateways | Set a direct endpoint as the baseline. Compare time to first token (TTFT), time to first visible text, total time and stalls across repeated runs. |
| Check compatibility | Fetch the model list, then test generation, streaming, tool calls, structured output, vision and multi-turn conversations. |
| Test multiple models | Filter the catalog, run a batch check and retry failures. Compare reported models and output hashes across endpoints. |
| Find a concurrency limit | Increase load in steps and track P95 latency, aggregate tokens/s, throttling and the failure rate. |
| Monitor availability | Schedule probes, review hourly heatmaps and receive optional webhooks on failure and recovery. |
| Review cost and history | Set request limits and estimated budgets, compare matching runs in SQLite and export HTML, JSON, CSV or Markdown. |

## Quick start

Install [uv](https://github.com/astral-sh/uv) and use Python 3.9 or newer.

```bash
git clone https://github.com/liningbest/apitest.git
cd apitest
uv sync --locked
uv run apitest web
```

Open [the local dashboard](http://127.0.0.1:8787). Add an endpoint under **Endpoints**, check generation under **API checks**, then select targets under **Run**. The UI supports English, 简体中文 and 繁體中文.

### Try it without a provider key

Start the included simulator in one terminal.

```bash
uv run python tests/mock_server.py 8765
```

In a second terminal, run these commands from the project directory. The first creates a standalone `report.html`. The next two compare streaming protocols and test concurrency levels 1, 2 and 4.

```bash
uv run apitest run --url http://127.0.0.1:8765/v1 --key demo -m mock-fast,mock-slow -n 5 --export report.html
uv run apitest lab --url http://127.0.0.1:8765 --key demo -m mock-fast --mode protocols --repeat 2
uv run apitest lab --url http://127.0.0.1:8765 --key demo -m mock-fast --mode ladder --steps 1,2,4 --repeat 2
```

The `lab` modes are `inspect`, `protocols`, `batch`, `consistency` and `ladder`. Use `--json` for scripts or `apitest lab --help` for options.

### Test a real endpoint

Run `source .venv/bin/activate` in a macOS or Linux shell, or prefix the commands below with `uv run`. Set `APITEST_API_KEY` in your environment and replace the example URL and model with your provider's values. Use `-p responses` for OpenAI Responses.

```bash
apitest run --url https://api.example.com/v1 -m your-model -n 5
apitest init
```

Edit `apitest.yaml` to compare endpoints. Replace sample model IDs and prices with your provider's values. Keep credentials in environment variables.

```yaml
# apitest.yaml
defaults:
  rounds: 5
  max_tokens: 512
endpoints:
  openai:
    base_url: https://api.openai.com/v1
    api_key: ${OPENAI_API_KEY}
    models: [gpt-4o-mini, gpt-4o]
    price: { gpt-4o-mini: [0.15, 0.60] }   # USD per 1M tokens [input, output], optional
  claude:
    provider: anthropic
    base_url: https://api.anthropic.com
    api_key: ${ANTHROPIC_API_KEY}
    models: [your-anthropic-model]
  relay:
    base_url: https://relay.example.com/v1
    api_key: ${RELAY_API_KEY}
    models: [gpt-4o-mini]
    headers: { X-Custom: value }
```

Run ten rounds per endpoint and export the differences from the direct baseline.

```bash
apitest run -e openai -e relay -m gpt-4o-mini -n 10 --baseline openai/gpt-4o-mini --export compare.md
```

## Web UI

<p align="center"><img src="docs/screenshots/run.png" width="880" alt="Progress and streaming output for two local test models"></p>

The **Overview** shows recent performance and estimated spending. **Diagnostics** measures DNS, TCP, TLS and HTTP timing. **History** lets you replay a saved run, compare matching requests and export a report. The **Model hub** and **API checks** pages distinguish model discovery from successful generation. Output comparisons alone cannot establish model identity.

### Costs and local data

- Real requests can incur charges. Set model prices before enabling a USD budget. The estimate includes warmups and retries and may differ from the invoice.
- Monitoring runs while the web server is active and only for tasks you create.
- Keep the unauthenticated server on the default loopback address. Configuration backups may contain keys. Turn off text retention for sensitive tests. Saved browser plans contain prompts.
- SQLite imports old JSONL records once and preserves the originals. The default database is `~/.apitest/history.jsonl.sqlite3`. Set `APITEST_DB` to change it.

## Metrics

| Metric | Meaning |
|---|---|
| **TTFB** | Request sent → HTTP headers received (handshake + first byte) |
| **TTFT** | Request sent → first token (text or reasoning delta) |
| **TTFT text** | Request sent → first visible text token |
| **Total** | Request sent → end of stream |
| **tok/s** | Visible tokens divided by the span of text arrivals. Buffered responses use total time. |
| **±** | Standard deviation. Small samples give uncertain estimates of both variability and percentiles. |
| **CV** | std / mean, lower is more stable |
| **Stall** | Longest gap between consecutive stream chunks |
| **Truncated** | Runs whose stop reason was `length` / `max_tokens` |
| **est** | Token counts estimated from characters (no `usage` in response); excluded from throughput ranking |
| **vs baseline** | Delta against the baseline target; positive = slower |

## Making comparisons trustworthy

1. **Interleave** (default): round 1 hits A, B, C once each, then round 2… `--order sequential` or `--order parallel` when you really want them.
2. **Baseline**: `--baseline endpoint/model` reports each gateway's TTFT / total-time overhead.
3. **Fix the request**: same preset, same `max_tokens`, optionally `--temperature 0`. Output length and a text hash are recorded; a >30 % length spread is flagged.
4. **Look at the distribution**: at least 5 rounds, read P90 / ± / CV; for stability use `--duration 60 -c 4`.
5. **Diagnose first**: `apitest ping` shows how much of 800 ms is TLS.

## Browser regression tests

With Node.js 22 and uv installed, run these commands from the project root. The test harness starts its own loopback mock server with temporary configuration and storage.

```bash
npm ci --prefix tests
tests/node_modules/.bin/playwright install chromium
uv run --locked python tests/browser.py
```

To use an installed Google Chrome, skip the Chromium download and run `CHROME_CHANNEL=chrome uv run --locked python tests/browser.py`.

## Project layout

```
apitest/
├── providers.py   request builders + SSE parsers for the four API styles
├── runner.py      async execution: timing, concurrency, interleaving, soak
├── metrics.py     percentiles, stability, baseline deltas, comparability notes
├── report.py      terminal tables, JSON / CSV / Markdown / HTML export
├── history.py     SQLite reports and monitoring data
├── netcheck.py    DNS / TCP / TLS / HTTP phase timing
├── web.py         Starlette backend with SSE
├── static/        modular frontend, no build step
└── cli.py         CLI entry point
tests/mock_server.py   mock server for all four API styles
```

## License

[MIT](LICENSE)
