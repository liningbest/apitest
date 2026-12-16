# apitest 0.6 使用与升级

项目根目录运行 `uv sync --locked`，然后运行 `uv run apitest web`。macOS 用户也可以双击根目录的「启动 API 测试.command」。网页只需本机静态资源。关闭终端会停止 Web 服务和定时调度。

## 从一个新端点开始

1. 在「端点」添加 Base URL、主密钥和模型。可使用环境变量引用。备用密钥每行一个，编号 0 表示主密钥，1 表示第一个备用密钥。切换由用户指定。改地址时需重新输入密钥和私有请求头。备份保留原配置，可能含明文密钥。批量导入支持含 endpoints 字段的 YAML 或 JSON，跳过重名条目。
2. 在「接口体检」检查模型列表和实际生成。不同探测会调用同一地址的不同路径，请先确认网关支持的模型与授权范围。列表成功无法证明生成权限。工具检查只核对模拟函数 echo 的返回参数，不执行函数。图片理解使用本地随机色块。上下文测试验证指定重复词数的召回效果，实际输入量以 usage 为准。
3. 「协议对比」每轮用同一提示词分别发起四种流式请求。模型中心可以先从所有端点拉取列表，再按系列名称筛选。未勾选时批测当前筛选结果，有勾选时仅检测筛选内的勾选项。限流、超时、无权限和内容不完整分开显示。
4. 在「测速」设置基线、测试参数和预算。标准场景采用 5 轮，快速检查采用 1 轮。单次的稳定性无统计意义。至少有两个目标各有 5 个有效首字样本且成功率达到 95% 时才评选最稳定。可见吞吐扣除已知思考 tokens，思考计数无法分离时不计算可见速度。整体吞吐使用包含重试和退避的总时间。思考耗时仅在收到思考片段且随后出现文本时可观测。
5. 「历史」可多选不同时间的记录。相同目标的提示词、协议、端点地址、负载参数或附加请求体变化后，自动对比将跳过不匹配项。没有完整实验信息的旧记录仍能查阅。复测使用原请求参数和当前端点配置，请先确认地址及密钥。独立 HTML 为汇总报告，JSON 包含明细。

## 监控与数据

创建任务后在指定时段内自动请求，时段使用服务所在设备的本地时间，支持跨午夜。停止 Web 服务、睡眠或关机会暂停采样，不会补发缺失请求。重启后恢复未过期任务。建议同一数据库只开一个 Web 服务。监控使用低频短请求，热力图中灰色表示没有样本。达到连续失败阈值或恢复时记录事件。可选 Webhook 会收到 event、endpoint、model、at 和 failures，不发送密钥和正文。发送失败可在任务状态中查看。

SQLite 默认在 `~/.apitest/history.jsonl.sqlite3`。也可以用 APITEST_DB 单独指定路径。旧版 APITEST_HISTORY、APITEST_PING_HISTORY 作为 JSONL 导入来源，每个文件首次导入后不再重复加载。清理数据库不会改动原 JSONL 或用户自行导出的文件。保留期为空时不清理，启用后在服务启动及跨日时清理，收藏报告保留。配置备份与 SQLite 文件分别管理。迁移整套工作区时，先关闭服务，再复制配置和数据库。

历史默认保留提示词和每次响应前 400 字。设置中可以关闭，新记录将无法原样复测。运行中的流式面板仍显示实时内容。保存方案会把提示词写入当前浏览器，涉及敏感内容时请勿保存方案。临时任务最多保留最近 30 个，过期后通过历史报告查看。关闭写入历史时，预算仍计入当天的费用台账。

## 价格与压测

所有费率按每百万 tokens 的美元价格设置。价格可沿用旧的两项数组，也可通过端点编辑器设置特殊单价。以下仅为演示。

```yaml
defaults:
  max_requests: 200
  max_parallel: 32
  budget: 0.50
  daily_budget: 2
  save_text: false
endpoints:
  local:
    base_url: http://127.0.0.1:8765
    provider: openai
    models: [mock-fast]
    price:
      mock-fast: {input: 1, output: 3, cached: 0.2, written: 1.25, reasoning: 3, multiplier: 1}
```

费用按输入、输出、缓存、推理用量和倍率估算，人民币展示使用手动填写的汇率。每日上限按本地自然日计算。发送前按近似输入量、输出上限和特殊费率预留，返回用量后更新。缺少定价且设置预算时会停止收费探测。未返回可结算用量的请求可能保留预估金额。重试、预热与中断可能使台账和成功结果费用不同。手动录入的实付单独展示。估算存在偏差，严格费用限制需同时在供应商侧设置。

阶梯压测的请求数等于各并发档之和乘重复次数。每一阶结束后检查失败率，触发时不再发下一阶。首字 P95 超过第一阶的两倍、成功率低于 95% 或总吞吐增幅不足 10% 时提示拐点。总吞吐按成功输出 tokens 除以整阶耗时计算。延迟增量可能来自连接、排队或模型生成，客户端无法精确拆解网关内部耗时。

## 命令行与离线验收

```bash
uv run python tests/mock_server.py 8765
# 在另一终端运行
uv run apitest lab --url http://127.0.0.1:8765 -m mock-fast --mode inspect
uv run apitest lab --url http://127.0.0.1:8765 -m mock-fast --mode protocols --repeat 2
uv run apitest lab --url http://127.0.0.1:8765 -m mock-fast --mode ladder --steps 1,2,4 --max-requests 24
uv run apitest run --url http://127.0.0.1:8765 -p responses -m mock-fast -n 5 --export result.html
uv run python -m unittest discover -s tests -v
```

### 可选浏览器验收

在项目根目录使用 Node.js 22 和 npm 执行以下命令。安装仅作用于测试目录，应用本身无需 Node.js。脚本使用临时配置、数据库和模拟接口。

```bash
npm ci --prefix tests
# 已安装 Google Chrome 时
CHROME_CHANNEL=chrome uv run --locked python tests/browser.py
# 或使用 Playwright 提供的 Chromium
tests/node_modules/.bin/playwright install chromium
uv run --locked python tests/browser.py
```

若复用其他目录安装的 Playwright，可跳过 npm 安装，将 `NODE_PATH` 指向含有 `playwright` 的 `node_modules` 目录。Linux CI 使用 `playwright install --with-deps chromium` 安装浏览器与系统依赖。只运行 Python 回归测试时无需安装这些依赖。

手机端通过左上角的页面菜单切换功能，语言菜单位于右上角。中等宽度窗口的导航单独占一行。`apitest lab` 默认按端点和模型输出表格，自动化脚本可使用 `--json` 获取完整结构化结果，运行 `apitest lab --help` 可查看各项参数的单位和适用模式。

专用接口按模型选择 embedding、rerank、image、speech、transcribe 等检查。转写仅在选中后发送用户选择的 WAV 或 MP3。专用接口验证响应结构或格式，不评估图像、音频的创作品质。协议兼容性、一致性和内容特征都不能用于证明模型身份。
