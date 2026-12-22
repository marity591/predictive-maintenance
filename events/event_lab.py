"""Simulated dashboard event handling, never connected to a device or alarm.
Minutes relative to 09:00. A missing source flag requires visible operator review.
"""
from dataclasses import dataclass,asdict,replace
from itertools import permutations
import json
from pathlib import Path

@dataclass(frozen=True)
class Reading:
    device:str
    boot:int
    seq:int|None
    minute:int
    value:str
    source:str|None
    @property
    def key(self): return (self.device,self.boot,self.seq)
    @property
    def payload(self): return self.minute,self.value,self.source

initial=Reading('A',1,1,45,'正常','live')
past=Reading('A',1,2,50,'异常','replay')
current=Reading('A',1,3,60,'正常','live')
fresh=Reading('A',1,4,61,'异常','live')

class Display:
    def __init__(self):
        self.current={};self.log={};self.flags=[];self.review=[];self.steps=[]
    def accept(self,e):
        last=self.current.get(e.device)
        def record(state):
            self.steps.append({'record':asdict(e),'action':state,'current':self.current.get(e.device,initial).value if e.device in self.current else None,'alerts':len(self.flags),'review':len(self.review)})
            return state
        if not e.device or e.seq is None or e.boot is None or e.minute is None or e.value not in ('正常','异常'):
            self.review.append(e);return record('缺少字段，待核对')
        if e.key in self.log:
            if self.log[e.key].payload==e.payload:return record('重复到达')
            self.review.append(e);return record('同号内容冲突，待核对')
        if e.source not in ('live','replay'):
            self.review.append(e);return record('来源不明，待核对')
        self.log[e.key]=e
        if e.source=='replay':return record('写入历史')
        if last is not None and e.minute<=last.minute:
            self.review.append(e);return record('时间未前进，待核对')
        self.current[e.device]=e
        if e.value=='异常':self.flags.append(e.key);return record('新异常提示')
        return record('更新读数')

def naive(events):
    # A plausible but insufficient baseline: treat any newer timestamp as live.
    last={};seen=set();alerts=[]
    for e in events:
        if e.key in seen:continue
        seen.add(e.key)
        if e.minute>last.get(e.device,-1):
            last[e.device]=e.minute
            if e.value=='异常':alerts.append(e.key)
    return alerts

def demo():
    samples=[
      ('旧异常先到',[past,current]),('新正常先到',[current,past]),
      ('旧异常连续三次',[past,past,past,current]),('旧异常穿插重发',[current,past,current,past]),
      ('缺补发标记',[replace(past,source=None),current]),
      ('缺记录编号',[replace(past,seq=None),current]),
      ('同号内容冲突',[past,replace(past,value='正常'),current]),
      ('实时消息来晚了',[current,replace(past,source='live')]),
      ('真的新异常',[current,fresh,fresh]),
      ('设备重启后复用编号',[current,replace(fresh,boot=2,seq=1)]),
      ('两台设备同号',[past,replace(fresh,device='B',seq=2)]),
      ('异常批次缺标记',[replace(fresh,source=None)]),
      ('采样时间相同',[current,replace(fresh,minute=60)])]
    rows=[]
    for title,ev in samples:
        sys=Display()
        for e in [initial]+ev:sys.accept(e)
        rows.append(dict(title=title,steps=sys.steps,naive=len(naive([initial]+ev)),alarms=len(sys.flags),
                         review=len(sys.review),written=len(sys.log)))
    return rows

def permutations_check():
    # Labeled replay, duplicate, and fresh normal: exactly three distinct orderings.
    checks=[]
    for xs in sorted(set(permutations([past,current,past])),key=lambda z:tuple(e.seq for e in z)):
        s=Display()
        for e in (initial,*xs):s.accept(e)
        assert s.current['A']==current and len(s.log)==3 and not s.flags
        checks.append(dict(order=[e.seq for e in xs],naive=len(naive([initial,*xs])),new=len(s.flags)))
    return checks
if __name__=='__main__':
    out=dict(examples=demo(),orders=permutations_check())
    (Path(__file__).parent/'events.json').write_text(json.dumps(out,ensure_ascii=False,indent=1),encoding='utf8')
    print(len(out['examples']),out['orders'])
