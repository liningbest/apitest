<div align="center">

<img src="apitest/static/favicon.svg" width="72" alt="apitest">

# apitest

**在本地网页或命令行中检测、对比和监控大模型 API。**

[![Python](https://img.shields.io/badge/python-3.9%2B-3776ab?logo=python&logoColor=white)](https://www.python.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![CI](https://github.com/liningbest/apitest/actions/workflows/ci.yml/badge.svg)](https://github.com/liningbest/apitest/actions)
[![Providers](https://img.shields.io/badge/providers-OpenAI%20%7C%20Anthropic%20%7C%20Gemini%20%7C%20%E4%B8%AD%E8%BD%AC%E7%AB%99-555)](#支持的接口)

[English](README.md) · [快速开始](#快速开始) · [Web 界面](#web-界面) · [指标口径](#指标口径) · [对比实验怎么做才可信](#对比实验怎么做才可信)

</div>

---

同一个模型，走中转站比直连多等多久才能看到第一个字？并发升到多少会开始限流？哪家网关在晚高峰仍然稳定？

**apitest** 用相同的提示词向多个端点发起请求，对比首字延迟、可见文本生成速度、成功率和预估费用。支持 **OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 和 Google Gemini**，也可以测试兼容这些协议的中转站。

<p align="center"><img src="docs/screenshots/summary.zh.png" width="880" alt="两个模拟模型的首字延迟、吞吐和成功率对比"></p>

## 可以做什么

| 任务 | 查看结果 |
|---|---|
| 对比网关 | 把直连端点设为基线，多轮对比首个 token、首个可见文字、总耗时和卡顿。 |
| 检查接口兼容性 | 拉取模型列表，再验证实际生成、流式响应、工具调用、结构化输出、图片理解和多轮对话。 |
| 批量检测模型 | 筛选模型、批量测试、复测失败项，跨端点对比返回的模型名和文本哈希。 |
| 选择并发档位 | 逐阶增加并发，观察首字 P95、总吞吐、限流率和失败率，查看建议并发数。 |
| 长期监控 | 按时段自动采样，查看小时热力图，在连续失败和恢复时通过 Webhook 接收通知。 |
| 估算费用与复盘 | 设置请求数和预算上限，按相同测试条件对比历史记录，导出 HTML、JSON、CSV 或 Markdown。 |

[0.6 使用与升级指南](docs/workbench.zh-CN.md) · [版本记录](CHANGELOG.md)

## 快速开始

使用 Python 3.9 或更高版本，并安装 [uv](https://github.com/astral-sh/uv)。

```bash
git clone https://github.com/liningbest/apitest.git
cd apitest
uv sync --locked
uv run apitest web
```

打开[本地工作台](http://127.0.0.1:8787)，在「端点」添加地址和密钥，进入「接口体检」验证生成能力，再到「测速」选择模型。macOS 用户也可以双击项目中的「启动 API 测试.command」。

### 不用真实密钥，先跑一份报告

在一个终端启动项目自带的模拟服务。

```bash
uv run python tests/mock_server.py 8765
```

另开一个终端，在同一项目目录执行以下命令。第一条会生成可独立打开的 `report.html`，后两条分别用于对比四种流式协议和测试 1、2、4 三个并发档位。

```bash
uv run apitest run --url http://127.0.0.1:8765/v1 --key demo -m mock-fast,mock-slow -n 5 --export report.html
uv run apitest lab --url http://127.0.0.1:8765 --key demo -m mock-fast --mode protocols --repeat 2
uv run apitest lab --url http://127.0.0.1:8765 --key demo -m mock-fast --mode ladder --steps 1,2,4 --repeat 2
```

`apitest lab` 提供 `inspect`、`protocols`、`batch`、`consistency` 和 `ladder` 五种模式。默认按目标输出表格，加 `--json` 可供脚本读取，参数说明见 `apitest lab --help`。

真实请求可能产生费用。设置预算前请先填写模型单价，预估费用与供应商账单可能有差异。监控只在本机 Web 服务运行期间对已创建的任务采样。

## 支持的接口

| 类型 | 说明 | 示例 |
|---|---|---|
| OpenAI 兼容 | `/v1/chat/completions`，包括 OpenAI、DeepSeek、Moonshot、OpenRouter、one-api / new-api 等中转站 | `https://api.openai.com/v1` |
| Responses | 选择 `responses`，支持流式与非流式 | `https://api.openai.com/v1` |
| Anthropic | `/v1/messages`，支持思考片段与 usage | `https://api.anthropic.com` |
| Gemini | `generateContent` / `streamGenerateContent`，支持 thoughts | `https://generativelanguage.googleapis.com` |

## 接入真实端点

在 macOS 或 Linux 终端执行 `source .venv/bin/activate`，或为下文的 `apitest` 命令加上 `uv run` 前缀。先设置环境变量 `APITEST_API_KEY`，再将示例地址和模型名替换为实际值。测试 Responses 时显式指定 `-p responses`。

```bash
apitest run --url https://api.example.com/v1 -m your-model -n 5
apitest init
```

需要反复对比多家网关时，可以编辑 `apitest init` 生成的 `apitest.yaml`。请按实际情况替换示例模型名和单价，通过环境变量引用密钥。

```yaml
# apitest.yaml
defaults:
  rounds: 5
  max_tokens: 512

endpoints:
  openai:
    base_url: https://api.openai.com/v1
    api_key: ${OPENAI_API_KEY}            # 支持引用环境变量
    models: [gpt-4o-mini, gpt-4o]
    price: { gpt-4o-mini: [0.15, 0.60] }  # USD / 1M tokens [输入, 输出]，可选，用于估算费用
  claude:
    provider: anthropic
    base_url: https://api.anthropic.com
    api_key: ${ANTHROPIC_API_KEY}
    models: [your-anthropic-model]
  relay:
    base_url: https://relay.example.com/v1
    api_key: ${RELAY_API_KEY}
    models: [gpt-4o-mini]
    headers: { X-Custom: value }          # 可选：附加请求头
```

执行 `apitest run --all` 可交替测试已配置的模型。下面是一份两端点对比的示例。

```
                                测速汇总  (10 次请求，用时 41.2s)
╭──┬────────────────────┬──────┬───────┬─────────────┬──────────┬─────────────┬────────┬─────────┬───────┬────────┬──────╮
│# │ 目标 / 模型        │ 成功 │  TTFB │  TTFT ±波动 │ TTFT P90 │ TTFT vs基线 │ 总耗时 │ 输出tok │ tok/s │ 稳定CV │ 卡顿 │
├──┼────────────────────┼──────┼───────┼─────────────┼──────────┼─────────────┼────────┼─────────┼───────┼────────┼──────┤
│1 │ openai/gpt-4o-mini │  5/5 │ 412ms │ 480ms ±61ms │    556ms │        基线 │  4.21s │     318 │  86.3 │    13% │ 210ms│
│2 │ relay/gpt-4o-mini  │  5/5 │ 690ms │ 812ms ±95ms │    937ms │      +332ms │  4.60s │     311 │  82.9 │    12% │ 640ms│
╰──┴────────────────────┴──────┴───────┴─────────────┴──────────┴─────────────┴────────┴─────────┴───────┴────────┴──────╯
```

## Web 界面

```bash
apitest web               # 自动打开 http://127.0.0.1:8787
apitest web --port 9000 --no-open
```

<p align="center"><img src="docs/screenshots/run.zh.png" width="880" alt="测速进度与实时流式输出"></p>

| 页面 | 功能 |
|---|---|
| **总览** | 最近测速、监控健康度、24 小时延迟趋势、异常与当日费用估算 |
| **接口体检** | 协议对比、能力校验、一致性测试、阶梯压测 |
| **监控** | 定时检查、连续失败与恢复提醒、按小时的热力图 |
| **测速** | 勾选模型，选场景（快速检查 / 标准 / 吞吐 / 稳定性）或自定义参数，`⌘/Ctrl+Enter` 开始。实时 KPI、每目标进度卡片与迷你曲线、流式输出内容、TTFT / 吞吐曲线、平均对比、TTFT 分布；结束后有排行、可排序汇总（含与上次同目标的 Δ、基线增量，点行展开每次请求）、逐次明细、导出 |
| **端点** | 卡片式管理，改动自动保存到 `apitest.yaml`。编辑框里「测试连接」「拉取模型列表」并勾选加入；「快速测试」一键验证 Key |
| **历史** | CLI 与 Web 共用。点开任意记录看完整报告；筛选、多条同条件对比、按目标看 TTFT / 吞吐历史趋势 |
| **模型** | 拉取端点模型，搜索、加入测试、按筛选结果批测、失败复测、同模型跨站对比 |
| **诊断** | 多端点拆解 DNS / TCP / TLS / HTTP 延迟，历史与趋势按端点查看 |
| **设置** | 默认参数、主题、查看配置、清空历史 |

默认监听本机 `127.0.0.1`，图表使用内置 Chart.js。本地应用没有登录机制，配置备份包含密钥，请勿将服务直接开放给他人。

界面语言按浏览器语言自动选择（简体中文 / 繁體中文 / English），顶栏可切换，URL 加 `?lang=en` 可强制指定。深链接：`#/run?replay=记录ID` 在测速页回放某次记录，`#/history?show=记录ID` 直接打开某条历史。

## 指标口径

| 指标 | 含义 |
|---|---|
| **TTFB** | 发出请求到收到 HTTP 响应头，可能包含连接和上游等待时间 |
| **TTFT** | 发出请求到收到第一个 token（文本或思考片段） |
| **TTFT 文本** | 到第一个可见文本 token。思考片段是否透传不影响它 |
| **总耗时** | 发出请求到流结束 |
| **tok/s** | 已知可见 tokens ÷ 首末文本片段之间的时长。单段或不足 50ms 时使用总耗时，流式集中返回不参与吞吐排名 |
| **±** | 标准差。样本少时，波动和分位数的估计都可能不稳定 |
| **CV** | 标准差 / 均值，越小越稳（<15% 绿，<40% 黄） |
| **卡顿** | 流式响应相邻两个 chunk 的最长间隔，对 coding 场景很敏感 |
| **截断** | 结束原因为 `length` / `max_tokens` 的次数 |
| **估** | 接口未返回 usage，token 数按字符估算，不参与吞吐排名 |
| **vs 基线** | 相对基线目标的增量，正数表示更慢 |

## 对比实验怎么做才可信

1. **交替轮询**（默认）：第 1 轮 A、B、C 各一次，再第 2 轮……把供应商负载随时间的漂移摊平。`--order sequential` 逐个跑完；`--order parallel` 全部并行会互相抢带宽，只适合压测。
2. **设基线**：`--baseline 端点/模型` 把直连上游设为基线，报告直接给出每个网关的 TTFT / 总耗时增量。
3. **固定请求**：同一预设、同一 `max_tokens`；需要完全可复现时加 `--temperature 0`（部分模型不接受该参数）。每次输出的字数与文本哈希都会记录，输出长度差异超过 30% 会被标记为不可比。
4. **看分布不看均值**：至少 5 轮，看 P90、± 和 CV；稳定性场景用 `--duration 60 -c 4`。
5. **先诊断再测速**：`apitest ping` 能告诉你 800ms 里有多少是 TLS 握手。

```bash
apitest run -e openai -e relay -m gpt-4o-mini -n 10 --baseline openai/gpt-4o-mini --export compare.md
```

## 更多用法

```bash
apitest run -e openai --preset long -n 3            # 长输出看吞吐
apitest run -e openai --preset long-input           # 长输入看 prefill
apitest run -e relay --duration 60 -c 4 --sort ttft # 稳定性压测
apitest run -e openai --prompt "翻译成英文：今天天气很好" --system "你是翻译" --max-tokens 100
apitest run --all -n 5 -d --show-output --export result.md --export result.json
apitest run -e openai --json --no-history | jq '.summaries[0].ttft.p90'

apitest models -e relay -f gpt        # 列出模型
apitest ping -e relay -n 5            # 连通诊断
apitest ping --history -e relay       # 诊断历史
apitest history --last 10             # 测速历史
apitest history --show 20260908-1530  # 某次详情
apitest presets                       # 内置提示词预设
```

内置预设：`short`（首字延迟）、`medium`（默认）、`long`（吞吐）、`code`、`long-input`（约 3000 token 输入，测 prefill）、`json`。

## 配置与数据

| 项目 | 位置 |
|---|---|
| 配置文件 | `--config` → `./apitest.yaml` → `~/.config/apitest/config.yaml` → `~/.apitest/config.yaml` |
| SQLite | `~/.apitest/history.jsonl.sqlite3`，可设置 `APITEST_DB` |
| 旧测速历史（只读导入） | `~/.apitest/history.jsonl`（`APITEST_HISTORY` 可改） |
| 旧诊断历史（只读导入） | `~/.apitest/ping_history.jsonl`（`APITEST_PING_HISTORY` 可改） |
| 环境变量 | `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY`、`APITEST_API_KEY`、`APITEST_PROXY` |

## 项目结构

```
apitest/
├── providers.py   四类接口的请求构造与 SSE 解析
├── runner.py      异步执行：计时、并发、交替轮询、持续压测
├── metrics.py     分位数、稳定性、基线增量、可比性提示
├── report.py      终端表格、导出 JSON / CSV / Markdown / HTML
├── history.py     测速与诊断历史（SQLite）
├── netcheck.py    DNS / TCP / TLS / HTTP 分阶段诊断
├── web.py         Starlette 后端，SSE 推送实时结果
├── static/        分模块静态前端（无构建步骤）
└── cli.py         命令行入口
tests/mock_server.py   本地模拟四种接口
```

## 常见问题

**中转站返回的 token 数和官方不一样？** 报告里标"估"的目标说明接口没返回 usage，工具按字符估算，只能参考。两边都有 usage 但数值不同，通常是内容本身不同，看"字数"列和"截断"列。

**tok/s 高得离谱？** 说明网关把整段内容一次性返回、没有真流式。此时工具会改按总耗时计算，同时"chunk"列会是 1。

**Anthropic 报 temperature 错误？** 带思考的新模型不接受该参数，不要加 `--temperature`。

**能测 Azure OpenAI / 自建 vLLM 吗？** 任何 OpenAI 兼容接口都可以，把 `base_url` 指到 `/v1` 即可；需要额外请求头用 `headers` 或 `-H`。

## 参与

欢迎提 issue 和 PR。改动请附上 `tests/mock_server.py` 能复现的验证方式。

## 许可证

[MIT](LICENSE)
