<div align="center">

<img src="apitest/static/favicon.svg" width="72" alt="apitest">

# apitest — 大模型 API 测速与中转站对比工具

**用本地网页或命令行对比首字延迟、输出速度和费用，批量检测模型，持续监控 API 可用性。**

LLM API Speed Test · Benchmark · Load Testing · Uptime Monitoring

[![Python](https://img.shields.io/badge/python-3.9%2B-3776ab?logo=python&logoColor=white)](https://www.python.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![CI](https://github.com/liningbest/apitest/actions/workflows/ci.yml/badge.svg)](https://github.com/liningbest/apitest/actions)
[![Providers](https://img.shields.io/badge/providers-OpenAI%20%7C%20Anthropic%20%7C%20Gemini%20%7C%20%E4%B8%AD%E8%BD%AC%E7%AB%99-555)](#支持的接口)

[English](README.md) · [快速开始](#快速开始) · [协议与兼容性](#支持的接口) · [使用场景](#使用场景) · [下载最新版](https://github.com/liningbest/apitest/releases/latest) · [升级指南](docs/workbench.zh-CN.md)

</div>

---

同一个模型，走中转站要多等多久才能看到第一个字？并发升到多少会开始限流？晚高峰哪家网关更稳定？

**apitest** 向多个端点交替发送相同提示词，分别记录首个 token 延迟（TTFT）、首个可见文字延迟、每秒输出 token 数、成功率和预估费用。可以把直连设为基线，也可以批量对比 **OpenAI、Claude、Gemini** 和兼容接口。

<p align="center"><img src="docs/screenshots/summary.zh.png" width="880" alt="两个模拟模型的首字延迟、吞吐和成功率对比"></p>

[观看 18 秒操作演示](docs/screenshots/demo.gif) · [查看功能截图](docs/screenshots/README.md) · [版本记录](CHANGELOG.md)

截图与演示均使用模拟数据，展示如何解读报告，不代表真实厂商的性能。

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

| 协议 | 命令行参数 | 路径或方法 |
|---|---|---|
| OpenAI Chat Completions | `-p openai` | `/v1/chat/completions` |
| OpenAI Responses | `-p responses` | `/v1/responses` |
| Anthropic Claude Messages | `-p anthropic` | `/v1/messages` |
| Google Gemini | `-p gemini` | `generateContent` 或 `streamGenerateContent` |

**OpenAI 兼容接口**可用于接入 DeepSeek、OpenRouter 等服务，或通过 One API、New API 等中转站测试。Ollama、vLLM、LM Studio 等本地服务也可在开放兼容接口时使用。以上是按协议接入的示例，具体能力取决于模型、网关和部署配置，未逐一实网认证。

配置好下方示例中的 `relay` 后，可运行 `apitest lab -e relay --checks models,stream` 分别检查模型列表和流式生成。能列出模型不代表拥有生成权限，返回的模型名和文本哈希也无法单独证明模型身份。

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
    models: [gpt-4o-mini]
    price: { gpt-4o-mini: [0.15, 0.60] }  # USD / 1M tokens [输入, 输出]，可选，用于估算费用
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
    headers: { X-Custom: value }          # 可选：附加请求头
```

## 使用场景

以下命令沿用上面的端点名称。请先替换示例地址、模型名和单价。调用真实接口可能产生费用。

### 如何测试 AI API 中转站速度？

把直连设为基线，两条线路使用同一个模型，各发起 10 次请求。报告中的 TTFT 增量为正，表示这次测试中走中转站等得更久。再运行 `apitest ping -e relay`，查看 DNS、TCP、TLS 等网络阶段的耗时。

```bash
apitest run -e openai -e relay -m gpt-4o-mini -n 10 --baseline openai/gpt-4o-mini --export compare.md
```

### 如何对比 Claude、GPT 和 Gemini 的 API 延迟？

```bash
apitest run -e openai -e claude -e gemini --preset medium -n 5 --export models.html
```

比较同一任务下的首个可见文字延迟与总耗时。不同模型的推理和回答长度也会影响结果。想单独看线路差异时，尽量固定模型。

### 如何测量首字延迟和每秒输出 token 数？

进入「测速」选择「标准」场景，完成 5 轮测试后打开「图表」。TTFT 会计入思考片段，想知道用户等多久才看到回答，请看「TTFT 文本」。长文本吞吐可以用 `apitest run -e openai --preset long -n 5` 测量。

### 如何批量检测 API 模型是否可用？

在「模型中心」拉取列表，按名称筛选后批测，排查权限或限流问题后只复测失败项。脚本可用 `apitest lab -e relay --mode batch --json` 检测该端点已配置的模型。

### 如何测试并发上限和限流？

在有权测试的端点上打开「接口体检 → 阶梯压测」。下面的命令依次测试并发 1、2、4，每档请求数为并发数的两倍，最多 14 次。单档失败率达到 20% 就不再升档。结合首字 P95、总吞吐和限流率选档。[查看阶梯压测示例](docs/screenshots/ladder.zh.png)。

```bash
apitest lab -e relay --mode ladder --steps 1,2,4 --repeat 2 --stop-rate 20 --max-requests 14
```

### 如何长期监控 API 稳定性？

在「监控」中选择模型，设置间隔、时段与连续失败阈值。用小时热力图查看晚高峰的延迟和故障，灰色表示没有样本。需要收到故障和恢复通知时，在设置中配置 Webhook。监控期间需保持本机 Web 服务运行。

### 如何比较不同供应商的性价比？

在「端点」按每百万 token 填写输入、输出单价。用同一提示词测速，打开「性价比」，对比每次成功请求、每万输出 token 的预估费用和整体吞吐。未定价请求会单独标注。

## Web 界面

```bash
apitest web               # 自动打开 http://127.0.0.1:8787
apitest web --port 9000 --no-open
```

<details>
<summary>展开查看 18 秒演示，从选择模型到查看延迟和吞吐曲线（英文界面）</summary>

![在本地选择两个模拟模型，对比五轮测速结果与图表](docs/screenshots/demo.gif)

</details>

| [总览与可用率](docs/screenshots/overview.zh.png) | [四协议对比](docs/screenshots/protocols.zh.png) |
|---|---|
| ![总览页的小时延迟曲线和各端点可用率](docs/screenshots/overview.zh.png) | ![四种 API 协议的成功率、首字延迟和吞吐](docs/screenshots/protocols.zh.png) |

「历史」支持按相同条件对比、回放、收藏、备注和趋势分析，可导出 HTML、JSON、CSV 或 Markdown。[查看历史对比](docs/screenshots/comparison.zh.png) · [浏览全部截图](docs/screenshots/README.md)。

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

1. 默认交替轮询各目标，减少不同时段造成的偏差。`--order parallel` 会并行跑多个目标，可能争用本机带宽。
2. 固定提示词、输出上限和采样参数。各模型对 `--temperature 0` 的支持不同，输出仍可能变化。
3. 至少跑 5 轮，结合 P90、标准差和 CV 看波动。输出长度相差过大时，谨慎解读总耗时与吞吐排名。
4. 区分诊断与生成。HTTP 连通、能拉取模型列表、能完成一次生成分别回答不同的问题。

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
