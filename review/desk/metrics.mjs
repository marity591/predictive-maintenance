// The four operations share one immutable, de-identified snapshot.
// Only JSON numbers or a single enumeration enter parameterized queries.
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {strict as assert} from 'node:assert';
const rows=JSON.parse(readFileSync(new URL('./snapshot.json',import.meta.url),'utf8'));
const db=new DatabaseSync(':memory:');
db.exec(`CREATE TABLE cases(id INTEGER PRIMARY KEY, batch TEXT, actual TEXT, predicted TEXT, keyword TEXT, margin REAL CHECK(margin>=0)) STRICT;
CREATE TABLE calls(job INTEGER,step INTEGER,actor TEXT,state TEXT,ms INTEGER,PRIMARY KEY(job,step)) STRICT;
CREATE TABLE tasks(job INTEGER PRIMARY KEY,title TEXT,declared INTEGER) STRICT;
CREATE TABLE pump(cooler INTEGER, threshold INTEGER, fp INTEGER, fn INTEGER, weak INTEGER, severe INTEGER, PRIMARY KEY(cooler,threshold)) STRICT;`);
const insert=(name,columns,list)=>{const st=db.prepare('INSERT INTO '+name+' VALUES('+Array(columns).fill('?').join(',')+')');for(const r of list)st.run(...r)};
assert.equal(rows.issues.length,257);
assert.equal(rows.extra.length,243);
assert.equal(rows.workflows.length,6);
assert.equal(rows.pump.length,6);
insert('cases',6,[...rows.issues,...rows.extra].map(r=>[r.id,r.period,r.actual,r.pred,r.tfidf,r.margin]));
insert('tasks',3,rows.workflows.map((r,i)=>[i+1,r.name,r.count]));
insert('calls',5,rows.workflows.flatMap((r,i)=>r.steps.map(a=>[i+1,...a])));
insert('pump',6,rows.pump.map(r=>[r.cooler,r.threshold,r.fp,r.fn,r.weak_missed,r.severe_missed]));
db.exec(`CREATE TEMP VIEW ranked AS SELECT *,
 ROW_NUMBER() OVER(PARTITION BY batch ORDER BY margin,id) AS gap,
 ROW_NUMBER() OVER(PARTITION BY batch ORDER BY predicted=keyword,margin,id) AS dissent,
 COUNT(*) OVER(PARTITION BY batch) AS n FROM cases;
 PRAGMA query_only = ON;`);
const all=(sql,...args)=>db.prepare(sql).all(...args).map(row=>({...row}));
const first=(sql,...args)=>all(sql,...args)[0];
const pct={type:'integer',minimum:0,maximum:100,description:'每批可看的百分比整数。三成填 30，一半填 50。'};
const cohort={type:'string',enum:['first','extra','all'],description:'默认省略，查询原四批257条。明确说复验三批243条用 extra，七批合计500条用 all。'};
const props={percent:pct,cohort,baseline:{...pct,description:'旧的复核比例，用户只问一个比例时省略。'}};
function spec(name,description,properties={},required=[]){
  return {name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false,idempotentHint:true}};
}
export const tools=[
 spec('review_budget','在工单项目上重算复核工作量、按前两类得分分差从小到大及两种方法分歧优先的错分覆盖数。只比较策略或比例用这个。比较两个比例时，percent 是目标，baseline 是旧值。',props,['percent']),
 spec('review_examples','查询分差优先的工单明细。用户要求列出提高比例后新增覆盖的错例编号时 kind=added，必须给 baseline。问漏掉的错分、流向、该抽查哪类时 kind=missed，省略 baseline。',{...props,kind:{type:'string',enum:['added','missed']}},['percent','kind']),
 spec('pump_check','在液压试验台前15秒数据上，对比报警阈值 0.50 和 0.60 时的误报与漏报，按冷却器工况统计。固定两档，无参数。'),
 spec('workflow_audit','核对最初六次飞书评审任务的29步记录，找出缺失和失败的调用及其耗时。只查询样例快照，无参数。')
];
export class InputError extends Error{constructor(msg){super(msg);this.name='InputError'}}
function valid(condition,message){if(!condition)throw new InputError(message)}
export function validate(name,a){
 const tool=tools.find(t=>t.name===name);
 valid(tool&&a&&typeof a==='object'&&!Array.isArray(a),'请使用已登记的工具和参数。');
 const spec=tool.inputSchema;
 valid(Object.keys(a).every(k=>Object.hasOwn(spec.properties,k))&&spec.required.every(k=>Object.hasOwn(a,k)),'请明确需要的参数，工单复核需指定每批比例。');
 if(Object.hasOwn(a,'cohort'))valid(['first','extra','all'].includes(a.cohort),'数据范围不在可选列表中。');
 for(const k of ['percent','baseline'])if(Object.hasOwn(a,k))valid(Number.isInteger(a[k])&&a[k]>=0&&a[k]<=100,'复核比例应为 0 至 100 的整数。');
 if(name==='review_examples'){
   valid(['added','missed'].includes(a.kind),'请选择新增或遗漏的错例。');
   if(a.kind==='added')valid(Number.isInteger(a.baseline)&&a.baseline<a.percent,'查新增错例需要原比例和更高的目标比例。');
   if(a.kind==='missed')valid(!Object.hasOwn(a,'baseline'),'查遗漏只需要一个复核比例。');
 }
}
const selection=c=>c==='all'?'1':c==='extra'?"batch IN ('nov10','nov24','dec08')":"batch IN ('nov03','nov17','dec01','dec21')";
function summary(percent,cohort){
 const groups=all(`SELECT batch,count(*) AS n,sum(actual<>predicted) AS errors,
  CAST(count(*)*?/100 AS INTEGER) AS places, sum(gap <= n*?/100 AND predicted<>actual) AS gap,
  sum(dissent <= n*?/100 AND predicted<>actual) AS dissent
  FROM ranked WHERE ${selection(cohort)} GROUP BY batch ORDER BY min(id)`,percent,percent,percent);
 const total=k=>groups.reduce((s,r)=>s+r[k],0);
 return {percent,reviewed:total('places'),gap:total('gap'),dissent:total('dissent'),byBatch:groups};
}
export function queue(percent,order='gap',cohort='first'){
 validate('review_budget',{percent,cohort});
 valid(order==='gap'||order==='dissent','排序方式不在列表里。');
 // The exported queue intentionally does not contain the reference label.
 return all(`SELECT batch,id,predicted,keyword,margin,`+order+` AS priority
 FROM ranked WHERE ${selection(cohort)} AND `+order+`<= n*?/100 ORDER BY substr(batch,1,3) DESC, batch, priority`,percent);
}
export function invoke(name,a){
 validate(name,a);
 const {percent,baseline,kind,cohort='first'}=a;
 const total=cohort==='all'?500:cohort==='extra'?243:257;
 if(name==='review_budget'){
   const current=summary(percent,cohort),out={dataset:'feedback-'+total,total,errors:first('SELECT sum(actual<>predicted) AS n FROM cases WHERE '+selection(cohort)).n,current};
   if(baseline!==undefined){
     const old=summary(baseline,cohort);
     out.previous=old;
     out.delta={reviewed:current.reviewed-old.reviewed,gap:current.gap-old.gap,dissent:current.dissent-old.dissent};
   }
   return out;
 }
 if(name==='review_examples'){
   const added=kind==='added';
   const bounds=selection(cohort)+' AND '+(added?'gap> n*?/100 AND gap<=n*?/100':'gap>n*?/100');
   const bind=added?[baseline,percent]:[percent];
   const picked=all(`SELECT id,batch,actual,predicted,gap FROM ranked WHERE actual<>predicted AND `+bounds+` ORDER BY substr(batch,1,3) DESC,batch,gap`, ...bind);
   const directions=all(`SELECT actual,predicted,COUNT(*) AS errors FROM ranked WHERE actual<>predicted AND `+bounds+` GROUP BY actual,predicted ORDER BY errors DESC,actual,predicted LIMIT 3`, ...bind);
   const groups=all(`SELECT predicted,count(*) AS n,sum(actual<>predicted) AS errors FROM ranked WHERE `+bounds+` GROUP BY predicted ORDER BY errors DESC,predicted`, ...bind);
   return {dataset:'feedback-'+total,kind,percent,...(added?{baseline}:{}),total:picked.length,ids:picked.map(r=>r.id),directions,groups};
 }
 if(name==='workflow_audit'){
   const checks=all(`SELECT tasks.job,title,declared,COUNT(step) AS steps,
     SUM(CASE WHEN state<>'完成' THEN 1 ELSE 0 END) AS failed
     FROM tasks LEFT JOIN calls USING(job) GROUP BY tasks.job ORDER BY tasks.job`);
   return {dataset:'review-6',tasks:checks.length,steps:checks.reduce((n,r)=>n+r.steps,0),incomplete:checks.filter(r=>r.declared!==r.steps),failures:all("SELECT title,step,actor,state,ms FROM tasks JOIN calls USING(job) WHERE state<>'完成' ORDER BY job,step")};
 }
 const byGroup=all('SELECT * FROM pump ORDER BY threshold,cooler');
 const totals=all('SELECT threshold,sum(fp) AS fp,sum(fn) AS fn,sum(weak) AS weak,sum(severe) AS severe FROM pump GROUP BY threshold ORDER BY threshold');
 return {dataset:'UCI-hydraulic-2205',seconds:15,thresholdUnit:'hundredths',totals,byGroup};
}
