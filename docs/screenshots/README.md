# apitest screenshot gallery · 功能截图

[English guide](../../README.md) · [中文介绍](../../README.zh-CN.md) · [18-second demo / 18 秒演示](demo.gif)

All views use local mock endpoints and example prices. The monitoring history is synthetic. These figures illustrate the interface and do not describe any provider's performance.

全部界面使用本地模拟端点和示例价格。监控历史为模拟数据，图中数字仅用于说明如何查看结果。

## Run and compare · 测速与对比

![Selecting a baseline, running two models and opening the charts](demo.gif)

| Live output · 实时输出 | Rankings · 汇总排行 |
|---|---|
| [![Live output](run.png)](run.png) | [![Rankings](summary.png)](summary.png) |
| [![实时输出](run.zh.png)](run.zh.png) | [![汇总排行](summary.zh.png)](summary.zh.png) |

## API checks · 接口体检

| Protocols · 四协议对比 | Model hub · 模型批测 |
|---|---|
| [![Streaming protocol comparison](protocols.png)](protocols.png) | [![Batch test across three mock endpoints](models.png)](models.png) |
| [![四协议流式生成结果](protocols.zh.png)](protocols.zh.png) | [![三个模拟端点的批量检测结果](models.zh.png)](models.zh.png) |

## Monitoring · 可用性监控

| Overview · 总览 | Uptime and latency · 可用率与延迟 |
|---|---|
| [![Hourly performance by endpoint](overview.png)](overview.png) | [![Hourly heatmap and incident log](monitor.png)](monitor.png) |
| [![各端点的小时延迟曲线](overview.zh.png)](overview.zh.png) | [![首字延迟热力图和近期异常](monitor.zh.png)](monitor.zh.png) |

## Load testing and history · 阶梯压测与历史对比

| Concurrency steps · 并发档位 | Run comparison · 历史对比 |
|---|---|
| [![逐阶增大并发，观察吞吐和失败率](ladder.zh.png)](ladder.zh.png) | [![对比相同测试条件下的多轮结果](comparison.zh.png)](comparison.zh.png) |

In the load test, the final step shows a failed connection on the mock server. The history view compares two runs with the same targets and settings.

阶梯压测示例中，最高档出现了模拟服务连接失败。历史页示例展示相同目标与参数下两次测试的差异。
