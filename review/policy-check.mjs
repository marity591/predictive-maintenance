// Two policies, identical fixtures. Only compare dispatch, state and visible output.
import { makeWorkflow } from './workflow.mjs';
import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
const fixtures=[
 ['首轮通过',['pp'],'waiting',4,4],
 ['技术需改，复审通过',['rp','pp'],'waiting',7,7],
 ['验收需改，复审通过',['pr','pp'],'waiting',7,7],
 ['双评需改，复审通过',['rr','pp'],'waiting',7,7],
 ['技术仍未通过',['rp','rp'],'manual',7,6],
 ['验收仍未通过',['pr','pr'],'manual',7,6],
 ['复审双方均保留意见',['rr','rr'],'manual',7,6],
 ['技术首轮需人工判断',['hp'],'manual',4,3],
 ['验收首轮需人工判断',['ph'],'manual',4,3],
 ['两项均需人审',['hh'],'manual',4,3],
 ['技术评语缺字段',['xp'],'manual',4,3],
 ['验收返回空内容',['pe'],'manual',4,3],
 ['技术异常',['fp'],'manual',4,3],
 ['验收超时',['pt'],'manual',4,3],
 ['复审缺少验收意见',['pr','pf'],'manual',7,6],
 ['起草失败',[],'manual',1,1,'draft'],
 ['修订失败',['rp'],'manual',4,4,'edit'],
 ['通过后汇总失败',['pp'],'manual',4,4,'merge'],
 ['复审通过后汇总失败',['rr','pp'],'manual',7,7,'merge'],
 ['复审通过但汇总超时',['rp','pp'],'manual',7,7,'timeout']
];
const votes={p:'pass',r:'revise',h:'human'};
function emulate(code,key,n){
 if(code==='t')return new Promise(()=>{});
 if(code==='f')throw Error('synthetic error');
 if(code==='e')return {text:''};
 if(code==='x')return {text:'{"verdict":"pass"}'};
 return {text:JSON.stringify({verdict:votes[code],reason:key+' reason '+n,check:key+' test '+n})};
}
async function run(name,rounds,expected,limit,fail,skipBlocked){
 const w=makeWorkflow({file:':memory:',timeout:120,skipBlocked});
 try{
 let draftN=0,log=[],events=[];
 const ask=async(key,prompt)=>{
  log.push(key);
  if(key==='gpt'){
   ++draftN;
   if(fail==='draft'||(fail==='edit'&&draftN===2))throw Error('synthetic error');
   return {text:'draft '+draftN}
  }
  if(key==='deepseek'){
   if(fail==='timeout')return new Promise(()=>{});
   if(fail==='merge')throw Error('synthetic error');
   return {text:'综合建议'}
  }
  return emulate(rounds[draftN-1][key==='claude'?0:1],key,draftN)
 };
 const input={chat:'demo',owner:'sender',msg:'m',text:'/工作流 需求 示范任务',ask,notify:async(text,phase)=>{events.push({text,phase})}};
 await w.handle(input);await w.wait();
 const row=w.latest('demo','sender');const plan=JSON.parse(row.plan);
 assert.equal(row.state,expected,name);
 assert.equal(log.length,limit,name);
 assert.equal(log.length,plan.calls);
 assert.equal(log.length,plan.trace.length);
 assert.deepEqual(events.map(m=>m.phase),['ack','finish']);
 assert.ok(!events.at(-1).text.includes('synthetic error'));
 if(skipBlocked && rounds.length && !fail && expected==='manual'){
   assert.ok(!log.includes('deepseek'));
   assert.ok(plan.result.includes('需要发起人判断'));
   assert.ok(plan.result.includes('draft '+draftN));
   for(const vote of plan.rounds.at(-1).opinions)assert.ok(plan.result.includes(vote.reason));
 }
 if(fail==='merge'||fail==='timeout')assert.ok(plan.result.includes('draft '+draftN)&&plan.result.includes('汇总失败'));
 await w.handle(input);await w.wait();
 assert.equal(log.length,limit);assert.equal(events.length,2);
 return {name,state:row.state,calls:log.length,steps:log};
 }finally{w.close()}
}
const comparison=[];
for(const [name,rounds,state,n1,n2,fail] of fixtures){
 const before=await run(name,rounds,state,n1,fail,false);
 const after=await run(name,rounds,state,n2,fail,true);
 comparison.push({name,state,before:before.calls,after:after.calls,saved:before.calls-after.calls})
}
const traces=JSON.parse(readFileSync(new URL('./trace-fixtures.json',import.meta.url),'utf8'));
const replayed=[];
for(const sample of traces){
 let r=sample.rounds;const old=r.length*3+1;
 const before=await run(sample.name,r,sample.expected,old,sample.failedSummary?'merge':undefined,false);
 const now=await run(sample.name,r,sample.expected,sample.expected==='manual'?old-1:old,undefined,true);
 replayed.push({name:sample.name,before:before.calls,after:now.calls,oldSummaryMs:sample.summaryMs,totalMs:sample.totalMs});
}
const sum=k=>comparison.reduce((a,c)=>a+c[k],0);
const result={cases:comparison.length,changed:comparison.filter(c=>c.saved>0).length,before:sum('before'),after:sum('after'),comparison,replayed};
writeFileSync(new URL('./policy-results.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.log(result.cases,result.changed,result.before,result.after,JSON.stringify(replayed));

