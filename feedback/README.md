# 按复核能力给英文工单排队

[回到作品首页](../README.md) · [评测代码](evaluate.py) · [预测结果](predictions.json)

## 先复算

在仓库根目录执行下面的命令，只用 Python 3.12 标准库。

```sh
python feedback/evaluate.py --percent 30
python feedback/evaluate.py --percent 50
python -m unittest discover -s feedback
```

每个样本保留公开工单编号、批次、仓库目标标签、两套预测和 BGE 前两类的得分差。选入队列时不读取参考标签。默认先在各批内部按分差升序，再按编号升序。每批名额向下取整。随机基线为各批名额乘以批内错误比例再求和。

## 分类方法

- 目标取自 [openai/codex](https://github.com/openai/codex/issues) 的 rate-limits、mcp、model-behavior、performance、skills 标签。先建立 200 条参考库，另用 50 条选方案、100 条测试。三部分均按类平衡。
- 比较 TF-IDF、[BGE-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5) 和等权组合。按验证集宏平均 F1 选择 BGE。参考集估计均值，向量中心化后再次归一化，按每类最相似的三个参考标题取平均。最高分类分数与次高分数的差用于排序。初测分对 66/100。
- 追加四个 UTC 窗口，2026 年 11 月 3–4 日、11 月 17–18 日、12 月 1–2 日、12 月 21 日至 22 日 04:30。300 条候选中排除目标标签多于一个的 27 条、格式不符的 6 条、近重复的 10 条。词集合 Jaccard 相似度达到 0.85 视为近重复。追加样本均晚于参考和验证样本。
- 追加样本中，BGE 命中 199/257，TF-IDF 命中 162/257。固定验证集分差阈值约 0.06846。标签取自采样快照，可能随仓库维护调整。额外比较的分歧优先策略需在新样本中再验证。

## 输入自己的标题

[router.py](router.py) 中的 route_titles 接收参考标题列表、同序的目标标签和待分流标题。每类至少三条参考数据。编码需要 NumPy、PyTorch、Transformers 及本地 BGE 权重。用环境变量 MODEL_DIR 指定权重文件夹，默认仅加载本地缓存。

公开包仅含重算指标需要的数值与分类，不分发整批原始标题、作者或评论。可使用编号到原仓库查看单条公开反馈，如 [#65282](https://github.com/openai/codex/issues/65282)。方案参考了 [VS Code 的议题分流实践](https://github.com/microsoft/vscode/wiki/Automated-Issue-Triaging)。

