<div align="center">

<img src="apitest/static/favicon.svg" width="72" alt="apitest">

# apitest — LLM API Speed Test & Benchmark

**Compare AI gateways, load-test model endpoints and monitor availability from a local web UI or CLI.**

大模型 API 测速工具 · AI API 中转站测速与对比 · 首字延迟 · 并发压测 · 可用性监控

[![Python](https://img.shields.io/badge/python-3.9%2B-3776ab?logo=python&logoColor=white)](https://www.python.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![CI](https://github.com/liningbest/apitest/actions/workflows/ci.yml/badge.svg)](https://github.com/liningbest/apitest/actions)

[简体中文](README.zh-CN.md) · [Quick start](#quick-start) · [Compatibility](#api-compatibility) · [Examples](#benchmark-recipes) · [Download](https://github.com/liningbest/apitest/releases/latest) · [Changelog](CHANGELOG.md)

</div>

---

How much latency does a relay add? When do concurrent requests start hitting rate limits?

**apitest** sends the same prompt to multiple endpoints and measures time to first token (TTFT), time to first visible text, throughput in tokens/s, success rate and estimated cost. Compare a direct connection with an API gateway, or run a batch across **OpenAI, Anthropic Claude and Google Gemini** endpoints.

<p align="center"><img src="docs/screenshots/summary.png" width="880" alt="Two mock models compared by latency, throughput and success rate"></p>

[Watch an 18-second demo](docs/screenshots/demo.gif) · [View the screenshot gallery](docs/screenshots/README.md)

The screenshots and demo use mock data. The numbers illustrate how to read a report.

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

## API compatibility

| Protocol | CLI flag | Request path or method |
|---|---|---|
| OpenAI Chat Completions | `-p openai` | `/v1/chat/completions` |
| OpenAI Responses | `-p responses` | `/v1/responses` |
| Anthropic Claude Messages | `-p anthropic` | `/v1/messages` |
| Google Gemini | `-p gemini` | `generateContent` or `streamGenerateContent` |

**OpenAI-compatible endpoints.** For DeepSeek, OpenRouter, One API, New API or a local server such as Ollama, vLLM or LM Studio, check which protocol and base URL your deployment exposes. Select that protocol and use the model ID returned by your endpoint. These are integration examples. Features vary by model, gateway and server configuration.

Start with `apitest lab -e relay --checks models,stream` after configuring the example below. Model discovery and successful generation are separate checks. Response names and hashes alone cannot establish model identity.

## Test a real endpoint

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
    models: [gpt-4o-mini]
    price: { gpt-4o-mini: [0.15, 0.60] }   # USD per 1M tokens [input, output], optional
  claude:
    provider: anthropic
    base_url: https://api.anthropic.com
    api_key: ${ANTHROPIC_API_KEY}
    models: [your-anthropic-model]
  gemini:
    provider: gemini
    base_url: https://generativelanguage.googleapis.com
    api_key: ${GEMINI_API_KEY}
    models: [your-gemini-model]
  relay:
    base_url: https://relay.example.com/v1
    api_key: ${RELAY_API_KEY}
    models: [gpt-4o-mini]
    price: { gpt-4o-mini: [0.20, 0.80] }
    headers: { X-Custom: value }
```

## Benchmark recipes

The commands below use the endpoint names in `apitest.yaml`. Replace the example IDs and prices first. Real requests can incur charges.

### How much latency does an API relay add?

Send matching requests to the direct provider and the relay. A positive TTFT delta means the relay took longer to return the first token in this test. Check `apitest ping -e relay` for network timing.

```bash
apitest run -e openai -e relay -m gpt-4o-mini -n 10 --baseline openai/gpt-4o-mini --export compare.md
```

### Compare GPT, Claude and Gemini API latency

```bash
apitest run -e openai -e claude -e gemini --preset medium -n 5 --export models.html
```

Compare first visible text and total time for the same task. Differences here include model behavior. Use the same model on both routes to isolate gateway overhead more closely.

### Measure TTFT and tokens per second

Choose **Run → Standard** for five rounds, then open **Charts** to check the spread. TTFT includes reasoning deltas. Look at **TTFT text** to see how long a reader waited. Use `apitest run -e openai --preset long -n 5` to measure sustained output speed.

### Batch-test model availability

In **Model hub**, fetch the model list, filter by name and test the selection. Retry failed requests after checking permissions and rate limits. To test the models configured for a relay from a script, run `apitest lab -e relay --mode batch --json`.

### Load-test an endpoint and check rate limits

Use **API checks → Load steps** on an endpoint you have permission to test. This example sends at most 14 requests, two per concurrency slot at each step. A failure rate of 20% or more stops the next step. Compare P95 latency with aggregate tokens/s before raising concurrency.

```bash
apitest lab -e relay --mode ladder --steps 1,2,4 --repeat 2 --stop-rate 20 --max-requests 14
```

### Monitor uptime and latency over time

In **Monitoring**, choose a model, schedule and failure threshold. The hourly heatmap shows slow periods and failures. Gray cells have no samples. Configure an optional webhook for outages and recoveries. [See an example](docs/screenshots/monitor.png).

### Compare cost per successful request

Set input and output rates per million tokens in **Endpoints**. Run the same prompt on each route, then open **Cost** to compare estimated cost per success and per 10,000 output tokens alongside throughput. Missing prices are shown separately.

## Web UI

<details>
<summary>Watch a local benchmark from model selection to the latency charts (18 seconds)</summary>

![Selecting two mock models, running five rounds and comparing their latency and throughput](docs/screenshots/demo.gif)

</details>

| [Overview](docs/screenshots/overview.png) | [Protocol comparison](docs/screenshots/protocols.png) |
|---|---|
| ![Latency by hour and endpoint availability](docs/screenshots/overview.png) | ![Successful requests, TTFT and throughput by protocol](docs/screenshots/protocols.png) |

Open **History** to replay a run, compare reports with matching conditions or export HTML, JSON, CSV or Markdown. [Browse all screenshots](docs/screenshots/README.md).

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

- Interleave requests across endpoints to reduce time-of-day bias. Parallel runs can compete for local bandwidth.
- Keep the prompt, output limit and sampling settings fixed. Check output lengths before comparing total times.
- Run at least five rounds and review P90, standard deviation and CV. A single fast request says little about stability.
- Distinguish HTTP connectivity, model discovery and successful generation when diagnosing failures.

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
