"""离线计算延迟统计，输入和输出的时间单位均为毫秒。"""

from math import isfinite
from numbers import Rational, Real
from statistics import mean


def summarize(values):
    """返回 [条数, 算术均值, 最小值, 最大值]，均值用 round 保留两位。

    输入必须是非空列表，元素为非负有限实数，布尔值除外。
    输入不符合要求时抛出 ValueError。
    """
    if not isinstance(values, list) or not values:
        raise ValueError("请提供非空列表")

    for index, value in enumerate(values):
        if (isinstance(value, bool) or not isinstance(value, Real)
                or value < 0
                or (not isinstance(value, Rational) and not isfinite(value))):
            raise ValueError(f"values[{index}] 必须是非负有限实数，不能是布尔值")

    return [len(values), round(mean(values), 2), min(values), max(values)]
