import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {invoke,queue} from './metrics.mjs';
import {verifiedReport,rates,plainRun} from './assist.mjs';
import {verifiedCall} from './client.mjs';
import {makeWorkflow} from '../workflow.mjs';
const data=JSON.parse(readFileSync(new URL('./snapshot.json',import.meta.url),'utf8'));
const examples=JSON.parse(readFileSync(new URL('./examples.json',import.meta.url),'utf8'));
const call=(name,args)=>({name,args,value:invoke(name,args)});
const talk=(percent=30)=>({calls:[call('review_budget',{percent})]});
function start(t,config={}){
 const sent=[];
 const w=makeWorkflow({file:':memory:',timeout:80,analyst:async()=>talk(),...config});
 t.after(()=>w.close());
 let n=0;
 async function send(arg,override={}){
   await w.handle({text:'/工作流 '+arg,chat:'one',owner:'user',msg:String(++n),notify:async(s,p)=>sent.push([s,p]),...override});
 }
 async function complete(arg,override={}){
   await send(arg,override);await w.wait();
   return w.latest(override.chat??'one',override.owner??'user')
 }
 return {sent,w,send,complete,last:()=>sent.at(-1)?.[0]};
}
test('MCP handshake, discovery, call, invalid params and unsupported method',()=>{
 const msgs=[
   {id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}},
   {method:'notifications/initialized'},
   {id:2,method:'tools/list'},{id:3,method:'tools/call',params:{name:'review_budget',arguments:{percent:30}}},
   {id:4,method:'tools/call',params:{name:'unknown',arguments:{}}},
   {id:5,method:'tools/call',params:{name:'review_budget',arguments:{percent:-2}}},
   {id:6,method:'nothing'}];
 const r=spawnSync(process.execPath,['--no-warnings',fileURLToPath(new URL('./server.mjs',import.meta.url))],{
  input:msgs.map(m=>JSON.stringify({...m,jsonrpc:'2.0'})).join('\n')+'\n',encoding:'utf8',timeout:4500,windowsHide:true});
 assert.equal(r.status,0);
 const [init,list,value,err,bad,notFound]=r.stdout.trim().split(/\r?\n/).map(e=>JSON.parse(e));
 assert.equal(init.result.protocolVersion,'2025-06-18');
 assert.equal(list.result.tools.length,4);
 assert(list.result.tools.every(t=>t.annotations.readOnlyHint));
 assert.deepEqual(value.result.structuredContent,talk().calls[0].value);
 assert.deepEqual(JSON.parse(value.result.content[0].text),value.result.structuredContent);
 assert.equal(err.error.code,-32602);assert(bad.result.isError);assert.equal(notFound.error.code,-32601)
});
test('Across 303 settings, independent arrays match SQL quotas, IDs and both ranking policies',()=>{
 for(const cohort of ['first','extra','all']){
   const z=cohort==='first'?data.issues:cohort==='extra'?data.extra:[...data.issues,...data.extra];
   const batches=Object.values(Object.groupBy(z,r=>r.period));
   for(let percent=0;percent<=100;percent++){
     const res=invoke('review_budget',{percent,cohort});
     assert.equal(res.total,z.length);assert.equal(res.errors,z.filter(r=>r.actual!==r.pred).length);
     for(const policy of ['gap','dissent']){
       const pick=batches.flatMap(r=>r.slice().sort((a,b)=>(policy==='gap'?0:(a.pred===a.tfidf)-(b.pred===b.tfidf))||a.margin-b.margin||a.id-b.id).slice(0,Math.floor(r.length*percent/100)));
       const q=queue(percent,policy,cohort);
       assert(q.every(r=>!Object.hasOwn(r,'actual')));
       assert.deepEqual(new Set(q.map(r=>r.id)),new Set(pick.map(r=>r.id)));
       assert.equal(res.current.reviewed,pick.length);
       assert.equal(res.current[policy],pick.filter(r=>r.actual!==r.pred).length);
     }
   }
 }
});
test('reproduce the twelve observed routing examples against live SQL',()=>{
 assert.equal(examples.reports.length,12);
 for(const r of examples.reports){
  const calls=r.calls.map(x=>call(x.name,x.args));
  const report=verifiedReport(r.question,r.previous,{calls});
  assert.equal(report.verified,r.status==='verified',r.id);// Keep the original captured wording. The follow-up experiment qualified the suggestion.
  assert.equal(report.text,r.text.replace('可以在下一批优先抽查该类。','可用其他批次检验这一比例是否稳定。'),r.id);
 }
});
test('different ranking wins at 50% only in the first four batches',()=>{
 const a=invoke('review_budget',{percent:50,baseline:30});
 assert.deepEqual([a.current.gap,a.current.dissent,a.previous.gap,a.previous.dissent],[48,50,37,32]);
 const b=invoke('review_budget',{percent:50,baseline:30,cohort:'extra'});
 assert.deepEqual([b.current.gap,b.current.dissent,b.previous.gap,b.previous.dissent],[62,56,43,41]);
});
test('only new wrong decisions and no duplicate ids',()=>{
 const a=invoke('review_examples',{kind:'added',percent:30,baseline:20});
 assert.deepEqual(a.ids,[59156,62001,65051,64867,65187,65189,69825,69703,69974]);
 const missed=invoke('review_examples',{kind:'missed',percent:30});
 assert.equal(missed.total,21);assert.equal(missed.directions[0].errors,6);
 assert.deepEqual(missed.groups[0],{predicted:'mcp',n:30,errors:10});
});
test('failure is distinct from missing and light is distinct from severe',()=>{
 const a=invoke('workflow_audit',{}),b=invoke('pump_check',{});
 assert.deepEqual([a.tasks,a.steps,a.incomplete.length,a.failures.length,a.failures[0].ms],[6,29,0,1,90034]);
 assert.deepEqual(b.totals.map(r=>[r.fp,r.fn,r.severe]),[[34,7,5],[7,11,5]]);
});
test('reject invalid or guessed inputs',()=>{
 for(const a of [{},{percent:NaN},{percent:true},{percent:12.3},{percent:'30'},{percent:101},{percent:-1},{percent:30,q:'extra'},{percent:30,cohort:'bad'}])assert.throws(()=>invoke('review_budget',a));
 assert.throws(()=>invoke('pump_check',{extra:1}));assert.throws(()=>invoke('other',{}));
 assert.throws(()=>invoke('review_examples',{kind:'added',percent:30}));
 assert(!verifiedReport('能找到多少工单错分？',null,talk()).verified);
 assert(!verifiedReport('每批只看五成工单',null,talk()).verified);
 assert(!verifiedReport('每批看30条工单',null,talk()).verified);
 assert(!verifiedReport('七批工单看三成',null,talk()).verified);
 assert(!verifiedReport('看三成，列出错例编号',null,talk()).verified);
 assert(!verifiedReport('设备比较 60 秒筛查',null,{calls:[call('pump_check',{})]}).verified);
 assert.deepEqual(rates('从两成、三成半、５０％到百分之七十，再回一半'),[20,35,50,70,50]);
});
test('a forged output and an unregistered source both fail local verification',()=>{
 const result=talk();result.calls[0].value.current.gap=44;
 assert(!verifiedReport('工单看三成',null,result).verified);
 const event={type:'mcp_tool_call',server:'review_desk',status:'completed',tool:'review_budget',arguments:{percent:30},result:{structured_content:talk().calls[0].value}};
 assert.equal(verifiedCall(event).name,'review_budget');
 assert.throws(()=>verifiedCall({...event,server:'other'}));assert.throws(()=>verifiedCall({...event,result:{structured_content:{}}}));
});
test('zero-model path does not ask the model',async t=>{
 const h=start(t,{analyst:async()=>{throw Error('should not run')}});
 const row=await h.complete('查表 30',{available:['gpt']});
 assert.equal(row.state,'completed');assert.equal(JSON.parse(row.plan).calls,0);assert.match(h.last(),/75 条/);
 assert.equal((await h.complete('查表 150')).state,'manual');
});
test('two agents with separate evidence, only registered tools',async t=>{
 const h=start(t);let reviews=0;
 const r=await h.complete('联审 每批工单看三成',{ask:async(key,q)=>{
  reviews++;assert.equal(key,'gemini');assert(q.includes('37 条'));
  return {text:JSON.stringify({verdict:'pass',reason:'已包含两个策略。',check:'抽查原始工单。'})}
 }});
 assert.equal(reviews,1);assert.equal(r.state,'completed');
 const z=JSON.parse(r.plan);assert.equal(z.calls,2);assert.equal(z.tools.length,1);assert.match(z.result,/验收通过/);
});
test('separate requester, chat and thirty-minute window',async t=>{
 let stamp=10000000,lastContext;const h=start(t,{now:()=>stamp,analyst:async(_,p)=>{lastContext=p;return talk(p?50:30)}});
 await h.complete('分析 每批看三成工单');
 for(const change of [{owner:'other'},{chat:'two'}]){
  await h.send('追问 如果一半呢',change);assert.match(h.last(),/近 30 分钟/);
 }
 await h.complete('追问 如果一半呢');
 assert.deepEqual(lastContext,{name:'review_budget',args:{percent:30}});
 stamp+=1800001;await h.send('追问 现在呢');assert.match(h.last(),/近 30 分钟/);
});
test('repeat delivery returns previous status after failed final reply; no new model run',async t=>{
 let count=0;const h=start(t,{analyst:async()=>{count++;return talk()}});
 const ctx={msg:'repeat',notify:async(_,phase)=>{if(phase==='finish')throw Error('lost')}};
 const r=await h.complete('分析 工单看三成',ctx);await h.complete('分析 工单看三成',ctx);
 assert.equal(JSON.parse(r.plan).delivery,'failed');assert.equal(count,1);
 await h.send('详情 '+r.id);assert.match(h.last(),/已从本机恢复/);assert.match(h.last(),/37 条/);
});
test('cancel in-flight analysis and discard late reply',async t=>{
 const h=start(t,{analyst:(_,__,{signal})=>new Promise(resolve=>signal.addEventListener('abort',()=>resolve(talk())))});
 await h.send('分析 工单看三成');const r=h.w.latest('one','user');await h.send('取消 '+r.id);await h.w.wait();
 assert.equal(h.w.latest('one','user').state,'cancelled');assert.equal(h.sent.filter(x=>x[1]==='finish').length,0)
});
test('missing model, clarification, timeout and independent review failure',async t=>{
 const h=start(t,{analyst:null});await h.send('分析 工单三成');assert.match(h.last(),/尚未连接/);
 const p=start(t,{analyst:async()=>({calls:[]})});assert.equal((await p.complete('分析 工单看多少')).state,'manual');
 const f=start(t,{analyst:async()=>new Promise(()=>{}),timeout:20});assert.equal((await f.complete('分析 工单三成')).state,'manual');
 const k=start(t);await k.complete('联审 工单三成',{ask:async()=>{throw Error('not ready')}});assert.match(k.last(),/37 条/);
 const x=start(t);await x.send('联审 工单三成',{available:['gpt']});assert.match(x.last(),/尚未绑定/);
});



test('local report: shorthand scope, full-width numbers and quota changes without an LLM',async t=>{
 const h=start(t,{analyst:async()=>{throw Error('not expected')}});
 for(const [input,expect,tools] of [['七批 30',/146 条[\s\S]*80 条[\s\S]*73 条/,1],['复验 ５０％',/121 条[\s\S]*62 条[\s\S]*56 条/,1],['首轮 20 30',/多看 25 条[\s\S]*#59156/,2],['全部 50 30',/少看 102 条/,1],['四批 0',/复核 0 条/,1],['设备',/少了 27 次误报/,1],['日志',/29 条调用记录/,1]]){
  const r=await h.complete('查表 '+input),p=JSON.parse(r.plan);
  assert.equal(r.state,'completed',input);assert.equal(p.calls,0);assert.equal(p.tools.length,tools);assert.match(p.result,expect)
 }
});
test('local report: do not execute a malformed request or accept a different tool event',()=>{
 for(const q of ['三批 32','七批 1000','30.5','-2','设备 20','30 20 10','1;2','10%误报','三成','x'])
  assert.equal(plainRun(q).calls.length,0,q);
 assert(!verifiedReport('七批 30',null,plainRun('30'),true).verified);
 assert(!verifiedReport('复验 30 40',null,plainRun('复验 30'),true).verified);
 assert(!verifiedReport('首轮和复验都看三成工单',null,talk(30)).verified);
 assert(!verifiedReport('七批５００条工单，看３０％',null,talk(30)).verified);
});
test('personal activity stays local, day filter and message deduplication',async t=>{
 let stamp=1000000000,models=0;const h=start(t,{now:()=>stamp,analyst:async()=>{models++;return talk()}});
 await h.send('统计');assert.match(h.last(),/没有发起/);
 await h.complete('分析 查三成工单 私人题目');
 stamp+=2*86400000;
 const job=await h.complete('查表 七批 20 30');await h.complete('分析 查三成工单',{owner:'other'});
 await h.complete('查表 50',{chat:'another'});
 await h.send('统计 1',{msg:'same'});assert.match(h.last(),/发起 1 项任务/);assert.match(h.last(),/模型请求 0 次，已核对工具结果 2 条/);
 const n=h.sent.length;await h.send('统计 1',{msg:'same'});assert.equal(h.sent.length,n);
 await h.send('统计');assert.match(h.last(),/发起 2 项任务/);assert.match(h.last(),/模型请求 1 次，已核对工具结果 3 条/);
 assert.doesNotMatch(h.last(),/私人题目|500 条|工单/);
 assert.equal(h.w.latest('one','user').id,job.id);assert.equal(models,2);
 for(const input of ['31','0','小组','7天','7 1']){await h.send('统计 '+input);assert.match(h.last(),/1 至 30 天/)}
});
test('personal activity identifies undelivered replies and does not lose follow-up scope',async t=>{
 let prior=null;const h=start(t,{analyst:async(_,ctx)=>{prior=ctx;return {calls:[call('review_budget',{percent:50,cohort:'all'})]}}});
 const job=await h.complete('查表 七批 30',{notify:async(_,p)=>{if(p==='finish')throw Error('down')}});
 await h.send('统计 30');assert.match(h.last(),/发送失败 1 项/);assert.ok(h.last().includes('详情 '+job.id));
 await h.send('统计 30',{chat:'new'});assert.doesNotMatch(h.last(),/发送失败/);
 await h.send('统计 30',{owner:'second'});assert.doesNotMatch(h.last(),/发送失败/);
 const follow=await h.complete('追问 改为一半呢');assert.equal(follow.state,'completed');
 assert.equal(prior.args.cohort,'all');assert.match(JSON.parse(follow.plan).result,/110 条/);
});
