# 飞书评审助手的流程和验收

[回到作品首页](../README.md) · [核心逻辑](workflow.mjs) · [快审样例](demo.mjs)

## 新增数据联审

[运行问数示例](desk/README.md)　·　[工具定义与 SQL](desk/metrics.mjs)　·　[工作流接入](workflow.mjs)

分析、追问和联审接入新工具。将 makeAnalyst 创建的函数作为 analyst 传入 makeReceiver，按需绑定模型和消息回复函数。查表可离线使用。原有快审与完整评审继续保留。

## 演示

在仓库根目录用 Node.js 24 执行。无需安装依赖。

```sh
node review/demo.mjs S8
node review/demo.mjs H4
node review/paired-report.mjs
node review/policy-check.mjs
node --test review/workflow.test.mjs review/quick.test.mjs review/desk/tools.test.mjs
```

S8 和 H4 是同一个导出需求的两份草稿。输入草稿后，示例会把对应的历史评语送回流程，显示回执和评审结果。更换题目可查看 [题库](paired_cases.json) 中的编号。

## 怎么接入

核心导出 makeWorkflow 和 makeReceiver。业务侧传入本机数据库路径、已绑定的机器人和回复函数。快审采用“/工作流 快审 要求 草稿：已有方案”的格式。完整评审接受需求、评测、复盘三类输入。快审只要求协调模型可用。

每条命令先检查群、绑定人和提及对象，再登记消息编号并回执。回执失败时不启动模型。支持查询进度、查看详情、取消与确认。取消会丢弃在途回复，确认只保存决定。演示脚本使用内存库，不读取真实会话。

完整评审的两位评审读取相同草稿，分别返回结论、理由和一个验收用例。不合格式的响应交给人工。最多修订一次。选项 skipBlocked 默认为 false，开启后遇到需要人工决定的分歧直接返回已有意见，双方通过才进入汇总。保留原设置是为了能用同一组输入复现两套流程。

## 两组对照如何解释

- [独立评审](paired-report.mjs) 使用 8 份草稿和 24 条真实模型判断。缺陷版应拦截，修正版应放行。双评使用相同输入下两个角色的既有判断。每份只试一次，样本和角色有限，不能将结果解释为通用模型排名。
- [流程回放](policy-check.mjs) 用相同的预设回复驱动两个版本。20 组预设场景各跑两遍，11 组少一次汇总，20 组最终状态相同。另回放两个简化的历史分支。这些调用数用于比较流程，不是在线费用估算。

设计参考了 [Anthropic 的工作流分解](https://www.anthropic.com/engineering/building-effective-agents) 和 [Agent 评测方法](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)。起草和评审的步骤由程序编排。数据查询由模型选择工具，相关适配代码见 desk 目录。外部账号和真实群聊配置由使用者自己提供。



