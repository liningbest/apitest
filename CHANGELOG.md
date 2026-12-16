# Changelog

## 0.6.0 — 2026-12-16

- Added Responses, capability probes, protocol comparisons, consistency checks and stepped load tests.
- Added overview, batch model hub, opt-in monitoring, failure and recovery webhooks, budgets and pricing.
- Moved history to SQLite with non-destructive JSONL import. Added comparable-run filters, annotations and standalone HTML.
- Fixed incomplete streams, retry timing, premature rankings, stale endpoint selection, reconnect and replay exports.
- Bundled Chart.js and split the UI into local modules. Added Python and browser regression suites.
- Added per-target CLI tables for all five lab modes and documented their flags.
- Fixed narrow navigation, untranslated job states, empty sampling and history views, and stale export links during replay.
- Added isolated browser test dependencies and a Chromium CI job.

## 0.1.0 — 2026-09-14

First public release.

- OpenAI-compatible, Anthropic and Gemini endpoints; streaming and non-streaming
- Metrics: TTFB, TTFT, TTFT to first text token, total time, tok/s, stalls, reasoning tokens, stop reason, cost estimate
- Statistics: mean / P50 / P90 / P99 / std / CV, comparability warnings
- Interleaved multi-target execution, baseline deltas, concurrency and soak tests, warmup, retries
- Terminal live board and summary tables; JSON / CSV / Markdown export
- Local web UI: endpoint management, live charts, ranking, history with comparison and trends, diagnostics, replay deep links
- Web UI in English, 简体中文 and 繁體中文, chosen from the browser language
- Connectivity diagnostics (DNS / TCP / TLS / HTTP) with history
- Mock server for testing without an API key
