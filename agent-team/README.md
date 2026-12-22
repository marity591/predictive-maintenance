# 飞书多智能体协作实跑

[下载演示](https://github.com/marity591/predictive-maintenance/raw/refs/heads/portfolio/agent-team/walkthrough.html)后，用浏览器离线打开。选“试用成品”切换模型，或选“16 项验收”查看每项结果。页面内嵌了交付网页的交互逻辑，原始交付文件单独保存在本目录。

## 先看谁交给谁

响应时间对比工具的分工由发起人指定。DeepSeek 和 Codex 可同时动手。Gemini 需要前两项的结果，Claude 在三个文件就绪后独立复核。

| 成员 | 操作 | 结果 | 工具调用 |
|---|---|---|---:|
| DeepSeek | 读取 [8 行模拟记录](calls.csv)，分组统计 | [summary.csv](summary.csv) | 5 |
| Codex | 编写统计函数，检查非法输入 | [stats.py](stats.py) | 8 |
| Gemini | 读取统计表和计算脚本，制作图表和筛选器 | [index.html](index.html) | 7 |
| Claude | 另行复算均值，对照三个文件查验结果 | [验收记录摘录](evidence.json) | 13 |

工具调用统计包括文件读写、计算与自测。Atlas、Birch 是演示数据中的代号，250 和 400 毫秒用于验证展示结果。

## 复核结果

运行 `python -B verify.py`。只用 Python 标准库，脚本会重新计算两组数据并执行 6 个函数用例。其余检查可对照 [evidence.json](evidence.json) 的历史记录。浏览器中打开原始交付文件 index.html，点击 Atlas、Birch、全部，确认图表和表格同时切换到一行、一行、两行。

| 验收内容 | 通过数 |
|---|---:|
| 三个文件的基本格式和可读性 | 3 |
| 统计表所需的五个字段 | 5 |
| Python 正常值、舍入和异常输入 | 6 |
| 页面加载与筛选交互 | 2 |
| 合计 | 16 |

## 如何汇总不同意见

器材借还网页是单独的方案讨论案例。四个模型各写了一份提案，再分别点评另一份方案，由 GPT 整理。简报中保留了各自建议、方案取舍和验收标准。点演示里的“另一例 · 方案简报”可对照讨论内容。两项本机演练的公开记录只保留了示例相关字段。

[返回作品集](../README.md)
