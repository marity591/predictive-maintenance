import {invoke} from './metrics.mjs';
import {isDeepStrictEqual} from 'node:util';
const names={'mcp':'工具接入','model-behavior':'模型行为','rate-limits':'用量限制','performance':'运行性能','skills':'技能与插件'};
export const titles={review_budget:'比较复核策略',review_examples:'追查工单明细',workflow_audit:'核对评审日志',pump_check:'比较报警阈值'};
export const analysisModes=['分析','联审','追问','查表'];
const cn={'零':0,'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10};
function number(s){
 if(/^[+-]?\d+(\.\d+)?$/.test(s))return Number(s);
 if(Object.hasOwn(cn,s))return cn[s];
 if(s==='一百')return 100;
 const z=s.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/u);
 return z?(cn[z[1]]??1)*10+(cn[z[2]]??0):NaN;
}
export function rates(q){
 const re=/([+-]?\d+(?:\.\d+)?)\s*[%％]|百分之([零一二两三四五六七八九十百\d]+)|([一二三四五六七八九十两零]|\d+)\s*成(半|[一二三四五六七八九\d])?|一半/gu;
 return [...q.normalize('NFKC').matchAll(re)].map(([,a,b,c,d])=>a?number(a):b?number(b):c?10*number(c)+(d==='半'?5:d?number(d):0):50);
}
function compareLine(r){
 const d=r.gap-r.dissent,by=d>0?'分差优先':'分歧优先';
 return '每批最多看 '+r.percent+'%，共复核 '+r.reviewed+' 条。按分差从小到大能覆盖 '+r.gap+' 条错分，先看两种方法分类不同的能覆盖 '+r.dissent+' 条。'+(d?by+'多找到 '+Math.abs(d)+' 条。':'两种顺序覆盖数量相同。');
}
function direction(n,pos,neg){return n>0?pos+n:n<0?neg+Math.abs(n):'不变，差值为 0'}
function render({name,value:v}){
 const subset=v.dataset==='feedback-500'?'七批':v.dataset==='feedback-243'?'复验三批':'首轮四批';
 if(name==='review_budget'){
   return [v.previous?compareLine(v.previous):'',compareLine(v.current),
   v.delta?'按分差排序，'+direction(v.delta.reviewed,'多看 ','少看 ')+' 条，'+direction(v.delta.gap,'多覆盖 ','少覆盖 ')+' 条错分。':'',
   '依据为'+subset+' '+v.total+' 条工单，其中 '+v.errors+' 条错分。名额逐批向下取整。'].filter(Boolean).join('\n');
 }
 if(name==='review_examples'){
   const first=v.directions[0],key=v.groups[0],list=v.ids.slice(0,12).map(x=>'#'+x).join('、')+(v.ids.length>12?' 等':'');
   return [v.kind==='added'?'按分差排序，从 '+v.baseline+'% 提至 '+v.percent+'% 后，新覆盖 '+v.total+' 条错分。':
     subset+'样本中，先看每批分差最小的 '+v.percent+'%，还有 '+v.total+' 条错分未进入复核队列。',
     first?'最常见的方向为'+names[first.actual]+'被分到'+names[first.predicted]+'，共 '+first.errors+' 条。':'',
     key&&v.total&&v.kind==='missed'?'在队列外，推荐为'+names[key.predicted]+'的 '+key.n+' 条中有 '+key.errors+' 条错分。可用其他批次检验这一比例是否稳定。':'',
     list?'可复查的工单编号　'+list:''].filter(Boolean).join('\n');
 }
 if(name==='pump_check'){
   const [a,b]=v.totals;
   return ['前 '+v.seconds+' 秒筛查，阈值从 0.50 提到 0.60。','误报 '+a.fp+' → '+b.fp+'，漏报 '+a.fn+' → '+b.fn+'。','少了 '+(a.fp-b.fp)+' 次误报，新增 '+(b.weak-a.weak)+' 次轻微漏报。严重漏报两档均为 '+a.severe+' 次。','依据为 UCI 液压试验台的 2,205 个周期，按冷却器工况分组验证。'].join('\n');
 }
 return ['最初 '+v.tasks+' 次任务共 '+v.steps+' 条调用记录，'+(v.incomplete.length?'有 '+v.incomplete.length+' 个任务数量不符。':'声明数与实记数相符。'),
   '失败 '+v.failures.length+' 步。',...v.failures.map(r=>'“'+r.title+'”的第 '+r.step+' 步，'+r.actor+'，耗时 '+(r.ms/1000).toFixed(3)+' 秒，状态为'+r.state+'。')].join('\n');
}
const quickHelp='查表示例　/工作流 查表 七批 30　或　/工作流 查表 首轮 20 30。范围可选首轮、复验、七批，比例用 0 到 100 的整数。也可以查表 设备 或 查表 日志。';
function directPlan(input){
 const q=input.trim().normalize('NFKC');
 if(q==='设备'||q==='日志')return [{name:q==='设备'?'pump_check':'workflow_audit',args:{}}];
 const match=q.match(/^(?:(首轮(?:四批)?|四批|复验(?:三批)?|七批|全部)\s*)?(100|[1-9]?\d)%?(?:\s+(100|[1-9]?\d)%?)?$/u);
 if(!match)return [];
 const [,scope='',x,y]=match;
 const cohort=scope==='七批'||scope==='全部'?'all':scope.startsWith('复验')?'extra':'first';
 const args={percent:Number(y??x),...(y?{baseline:Number(x)}:{}),...(scope?{cohort}:{})};
 const calls=[{name:'review_budget',args}];
 if(y&&Number(x)<Number(y))calls.push({name:'review_examples',args:{...args,kind:'added'}});
 return calls;
}
export function plainRun(input){
 return {calls:directPlan(input).map(({name,args})=>({name,args,value:invoke(name,args)}))};
}
const missing='请告诉我每批最多能看百分之几。比较两档时，请写清原比例和目标比例。';
const choices='我可以比较工单复核顺序、查新增和遗漏的错分、比较液压泵的两档阈值，或核对六次评审的步骤。请补充要查的项目和条件。';
function needs(text){return {verified:false,text,events:[]}}
function previousPct(ctx){return ctx?.name?.startsWith('review_')?ctx.args?.percent:undefined}
export function verifiedReport(question,previous,reply,direct=false){
 const calls=reply?.calls;
 const planned=direct?directPlan(question):null;
 if(direct&&(!planned.length||!Array.isArray(calls)||!isDeepStrictEqual(planned,calls.map(c=>({name:c.name,args:c.args})))))return needs(quickHelp);
 const pcts=direct?[planned[0].args.baseline,planned[0].args.percent].filter(Number.isInteger):rates(question);
 const hasScope=(s)=>s.test(question.normalize("NFKC"));
 const scopes=[/七批|7\s*批|500\s*条|合并两轮|全部批次/,/复验|后三批|新增三批|243\s*条/,/首轮|原四批|四批|257\s*条/].filter(hasScope);
 if(!direct&&scopes.length>1)return needs('一次请指定一个范围。可分别查询首轮四批和复验三批，或直接问七批合计。');
 const topic=/工单|复核|分差|分类|分歧|错分|抽查|漏分|错例/.test(question)||previousPct(previous)!==undefined;
 if(!Array.isArray(calls)||!calls.length||calls.length>3)return needs(direct?quickHelp:topic&&!pcts.length?missing:choices);
 const verified=[];
 for(const call of calls){
   let expected;try{expected=invoke(call.name,call.args)}catch{return needs(choices)}
   if(!isDeepStrictEqual(call.value,expected))return needs('调用结果和本地复算不一致，已停止生成结论。');
   if(call.name.startsWith('review_')){
      const {percent,baseline}=call.args;
      const group=hasScope(/七批|7\s*批|500\s*条|合并两轮|全部批次/)?'all':hasScope(/复验|后三批|新增三批|243\s*条/)?'extra':hasScope(/首轮|原四批|四批|257\s*条/)?'first':previous?.args?.cohort??'first';
      if(!direct&&(call.args.cohort??'first')!==group)return needs('需要明确查询范围。请指定首轮四批、复验三批或合计七批。');
      const prior=previousPct(previous);
      if(!direct&&!topic)return needs(choices);
      if(!direct&&!pcts.length&&/\d+\s*(条|个|件)/.test(question)&&!/257\s*条|500\s*条|243\s*条/.test(question))return needs(missing);
      if(!pcts.length&&prior===undefined)return needs(missing);
      if(!pcts.length&&prior!==percent)return needs(missing);
      if(pcts.some(p=>!Number.isInteger(p)||p>100||p<0))return needs('请使用 0 至 100 之间的整数百分比。');
      if(pcts.length&&!pcts.includes(percent))return needs(missing);
      if(baseline!==undefined&&!pcts.includes(baseline)&&baseline!==prior)return needs(missing);
      if(pcts.length===2&&new Set(pcts).size===2&&(/从|提高到|升到|改为|降到/.test(question))&&(baseline!==pcts[0]||percent!==pcts[1]))return needs('两档复核顺序需要核对，请用“从两成改为三成”这样的句子说明。');
   }
   if(call.name==='pump_check'&&(!/泵|设备|工况|阈值|液压|报警|误报|漏报|内泄/.test(question)&&previous?.name!=='pump_check'||/(?:60|六十)\s*秒|0\.(?!50?(?!\d)|60?(?!\d))\d+/.test(question)))return needs('设备工具只比较前 15 秒、阈值为 0.50 和 0.60 的两档结果。');
   if(call.name==='workflow_audit'&&!/评审|任务|调用|工作流|失败|日志|汇总/.test(question)&&previous?.name!=='workflow_audit')return needs(choices);
   if(!verified.some(v=>v.name===call.name&&isDeepStrictEqual(v.args,call.args)))verified.push(call);
 }
 const budgetCalls=verified.filter(v=>v.name==='review_budget'||v.name==='review_examples');
 if(budgetCalls.length){
   if(/新增|新覆盖|新找到|多找到|多覆盖|多查出/.test(question)&&/编号|错例|明细|哪几条/.test(question)&&!budgetCalls.some(v=>v.name==='review_examples'&&v.args.kind==='added'))return needs('请明确原比例和目标比例，以便定位新增覆盖的错例。');
   if(/遗漏|漏掉|队列外/.test(question)&&budgetCalls.some(v=>v.name==='review_examples'&&v.args.kind!=='missed'))return needs('需要查询队列外的错例，请说明本次复核比例。');
   const represented=new Set(budgetCalls.flatMap(v=>[v.args.percent,v.args.baseline]));
   if(pcts.some(p=>!represented.has(p)))return needs(missing);
   if(/编号|明细|漏掉|遗漏|哪几条|抽查/.test(question)&&!budgetCalls.some(c=>c.name==='review_examples'))return needs('本次只取得汇总，请补充要查的是队列外的遗漏工单，还是提高比例后新增的工单编号。');
 }
 const focus=budgetCalls.find(v=>v.name==='review_budget')??verified.at(-1);
 return {verified:true,context:{name:focus.name,args:focus.args},text:verified.map(render).join('\n\n'),
   events:verified.map(x=>({name:x.name,args:x.args,source:x.value.dataset,summary:render(x)}))};
}
