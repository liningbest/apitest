<div align="center">

<img src="apitest/static/favicon.svg" width="72" alt="apitest">

# apitest

**Latency & throughput benchmark for AI APIs** — TTFT, tokens/s, stability and gateway overhead, for any OpenAI-compatible / Anthropic / Gemini endpoint

[![Python](https://img.shields.io/badge/python-3.9%2B-3776ab?logo=python&logoColor=white)](https://www.python.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![CI](https://github.com/liningbest/apitest/actions/workflows/ci.yml/badge.svg)](https://github.com/liningbest/apitest/actions)

[简体中文](README.zh-CN.md)

</div>

---

How much latency does a relay add over calling the provider directly? Which gateway has the faster first token, and which one degrades at night? `apitest` turns "it feels slow" into a reproducible report: it sends real streaming requests to any OpenAI-compatible, Anthropic or Gemini endpoint, measures **TTFT, throughput, total time, success rate and stalls**, aggregates over multiple rounds with percentiles and variance, ranks the targets, and keeps every run in a local history.

<p align="center"><img src="docs/screenshots/run.png" width="880" alt="Live run view"></p>

## 0.6 workbench

Run `apitest web` for the overview, model hub, API checks, reports and monitoring. Chart.js is bundled. OpenAI Responses is available via `-p responses`. Try these commands against your own local mock server.

```bash
apitest lab --url http://127.0.0.1:8765 -m mock-fast --mode protocols --repeat 2
apitest lab --url http://127.0.0.1:8765 -m mock-fast --mode ladder --steps 1,2,4 --max-requests 24
apitest run --url http://127.0.0.1:8765 -p responses -m mock-fast -n 5 --export report.html
```

Lab modes include `inspect`, `batch`, `protocols`, `consistency` and `ladder`. Checks can incur charges. Model IDs, content differences and sampled context recall provide evidence only. Configure complete per-model prices before setting an estimated USD cap. Reserve estimates can differ from invoices. The budget ledger also counts warmups and retries.

SQLite imports legacy JSONL once, preserving the originals. Use `APITEST_DB` to override the default database path (`APITEST_HISTORY` plus `.sqlite3`). Monitor tasks run only while the local web server runs. Only explicitly created tasks send generation requests. Disable prompt and response retention for sensitive tests. Browser-saved plans contain prompts.

## Features

- **One methodology across providers** — OpenAI-compatible (incl. relays such as one-api / new-api, OpenRouter, DeepSeek), Anthropic Messages, Google Gemini; streaming and non-streaming.
- **Accurate metrics** — TTFB, TTFT, first *visible text* token, total time, output tok/s, longest stream stall, reasoning tokens, stop reason (truncated by `max_tokens` or not). Visible and end-to-end throughput are tracked separately.
- **Statistics, not single samples** — mean / P50 / P90 / P99 / min / max / std / CV; automatic warnings when the comparison is not trustworthy (too few samples, output length mismatch, estimated tokens).
- **Experiment design built in** — targets are interleaved round-robin by default to cancel time drift; mark a direct-to-provider target as *baseline* and get each gateway's overhead; estimated-token targets are excluded from throughput ranking.
- **Load modes** — rounds, concurrency, duration-based soak, warmup, retries, interval; Ctrl+C keeps what has completed.
- **Local web UI** — endpoint management (fetch model list, test connection, one-click quick test), live curves and streaming output, ranking, sortable summary, per-request details, history with comparison and trend charts, connectivity diagnostics, light/dark theme.
- **Keep records** — history includes per-request details; export JSON / CSV / Markdown / HTML; `--json` for scripting.
- **Connectivity diagnostics** — DNS / TCP / TLS / HTTP phase timing with its own history, to separate network from model latency.
- **Web UI in English, 简体中文 and 繁體中文** — picked automatically from the browser language, switchable in the top bar.

## Install

Python 3.9+. With [uv](https://github.com/astral-sh/uv):

```bash
git clone https://github.com/liningbest/apitest.git
cd apitest
uv sync
uv run apitest --help
```

or `pip install -e .`. Below, `apitest` stands for `uv run apitest`.

## Quick start

```bash
# one endpoint, no config
apitest run --url https://api.openai.com/v1 --key sk-xxx -m gpt-4o-mini -n 5

# several models on one endpoint
apitest run --url https://api.example.com/v1 --key sk-xxx -m gpt-4o-mini,deepseek-chat -n 5 --sort tps

# config file for long-term comparisons
apitest init          # writes ./apitest.yaml
apitest run --all
```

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
    models: [claude-sonnet-5]
  relay:
    base_url: https://api.some-relay.com/v1
    api_key: sk-xxx
    models: [gpt-4o-mini]
    headers: { X-Custom: value }
```

Gateway overhead in one command:

```bash
apitest run -e openai -e relay -m gpt-4o-mini -n 10 --baseline openai/gpt-4o-mini --export compare.md
```

## Web UI

```bash
apitest web            # opens http://127.0.0.1:8787
```

<p align="center"><img src="docs/screenshots/summary.png" width="880" alt="Summary and ranking"></p>

The **Overview** tracks recent performance and costs. **API checks** includes protocol comparisons and load steps. **Monitoring** schedules probes and shows failures and recoveries. Other pages include **Run** (scenario presets, live KPIs, per-target cards, streaming output, TTFT / throughput charts, ranking, sortable summary with Δ vs. last run and baseline deltas, details, export), **Endpoints** (auto-saved to `apitest.yaml`, fetch models, test connection, quick test), **History** (full report of any past run, compare multiple runs with matching conditions, per-target trend), **Models**, **Diagnostics** (DNS / TCP / TLS / HTTP with history), **Settings**. Keep the unauthenticated server on the default loopback address. Configuration backups contain credentials.

The UI follows your browser language (English / 简体中文 / 繁體中文) and can be switched from the top bar; `?lang=en` in the URL forces a language. Deep links: `#/run?replay=<run id>` replays a past run on the Run page, `#/history?show=<run id>` opens a history record.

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

## Try it without a key

```bash
python tests/mock_server.py 8765 &
apitest run --url http://127.0.0.1:8765/v1 -m mock-fast,mock-slow -n 3 --no-history
```

The `lab` command prints a table for each target. Add `--json` for machine-readable results or see `apitest lab --help` for the options for each mode.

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
