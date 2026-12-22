# 用自然语言查询项目数据

在仓库根目录使用 Node.js 24，不需要数据库服务和第三方包。以下指令全部在本地复算，使用已经记录的工具选择。

```sh
node review/local-demo.mjs
node review/desk/demo.mjs list
node review/desk/demo.mjs pooled
node review/desk/demo.mjs add
node review/desk/demo.mjs queue 30 all
node --test review/desk/tools.test.mjs
```

第一条命令使用临时内存库重放一次本地对话，模拟结果发送失败、同一消息重发、查询最近任务和恢复原结果。其余命令可逐项检查数据与工具调用。

## 飞书中的用法

在已配置的群聊里提及 GPT。以下五个例子由本机直接查询，省去模型等待。

```text
/工作流 查表 七批 30
/工作流 查表 首轮 20 30
/工作流 查表 设备
/工作流 查表 日志
/工作流 统计 7
```

前四条分别对比七批工单的复核顺序、列出新增覆盖的错例、核对两档设备阈值、检查最初六次演示任务。只写「查表 30」沿用首轮四批。写两个比例时，前一个是原比例，后一个是新比例。

“统计”单独查本机运行记录。按发起人、群和发起时间统计 1 到 30 天内的任务，列出未送达结果和待查看编号。默认 7 天。仅在桥接程序内执行，不向模型提供私有任务库。需要检查时用「/工作流 详情 任务号」查看自己的记录。

若要体验模型自主选择工具，可以依次发「/工作流 联审 七批工单每批看三成，按分差和分歧排序各能覆盖多少错分？」和「/工作流 追问 如果看一半呢？」。分析、联审、追问会消耗模型用量。联审先由 GPT 选择工具并取数，再由 Gemini 检查回应是否满足问题条件。普通聊天不触发工作流。

## 调用过程

1. [client.mjs](client.mjs) 给一次独立的 Codex CLI 请求附加本目录的 MCP 服务。模型可以根据问题选用已登记工具。安装了单独配置的 Codex CLI 后，可通过 makeAnalyst 传入可执行文件与工作目录。该路径会实际消耗模型用量，默认离线演示不走这里。
2. [server.mjs](server.mjs) 使用标准输入输出接收 JSON-RPC，处理初始化、工具发现和工具调用。[metrics.mjs](metrics.mjs) 校验工具名和参数，在内存 SQLite 库中执行固定的参数化查询。
3. 客户端读取 CLI 返回的实际工具事件，再用项目代码计算一次，检查返回值和参数是否一致。[assist.mjs](assist.mjs) 核对提问中的比例、范围和所需明细，用已核验字段生成正文。这个步骤可以发现调用结果不一致，算法本身另由独立排序、MySQL 和对照用例检查。
4. [workflow.mjs](../workflow.mjs) 负责接收用户指令、追问时读取同一发起人最近一次分析的参数、把证据交给第二个模型独立检查，并记录送达状态。查表走固定查询，分析使用协调模型，联审增加 Gemini 复核。任务查询可以找回未送达的结果。

| 工具 | 输入 | 输出 |
| --- | --- | --- |
| review_budget | percent、可选 baseline 和 cohort | 各批名额、两种顺序覆盖数及变化 |
| review_examples | percent、kind、可选 baseline 和 cohort | 新增或遗漏的错例编号与类别，新增需要提供原比例 |
| pump_check | 无 | 前 15 秒两档阈值的误报和漏报 |
| workflow_audit | 无 | 初始六次任务的日志完整性和失败步骤 |

工单工具默认范围 first 是首轮四批 257 条。extra 表示新增三批 243 条，all 表示合计七批。比例使用 0 到 100 的整数。查例子时按分差从小到大排序。每批单独向下取整。三种范围 × 101 档比例的选中编号和数量已用另一套数组排序实现交叉核对。

## 实验怎么读

[examples.json](examples.json) 的 reports 是分两轮执行的 12 个模型输入，记录工具名、实参、耗时和复算后的答复。其中 10 个问题触发 11 次工具执行，另两个分别缺少条件、超出可查询的数据范围。story 单独保留一次双模型联审、一次追问和一次直接查表。此前的 24 次草稿评审、六次完整记录和 20 组流程模拟分别计数。记录保留原始措辞。额外三批复验后，关于队列外工具接入类的建议改为先跨批验证，再决定是否加抽查名额。

[snapshot.json](snapshot.json) 只含工单编号、批次、类别和分值、演示任务的调用摘要与液压信号统计。液压信号来源为 Helwig 等（2015）的 [UCI 数据](https://doi.org/10.24432/C5CW21)，本项目提取四路按秒均值后按工况聚合，使用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可。

参考 [Codex MCP 文档](https://developers.openai.com/codex/mcp/)、[MCP 工具接口](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) 和 [stdio 传输](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)。

