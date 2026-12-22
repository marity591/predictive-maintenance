import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeWorkflow, makeReceiver,review,commandText} from './workflow.mjs';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync,rmdirSync} from 'node:fs';
import {join} from 'node:path';
function setup(t,custom={},timeout=1000){
 const actions=[],sent=[],w=makeWorkflow({file:':memory:',timeout});t.after(()=>w.close());
 let no=0;
 const input={chat:'c',owner:'o',text:'/工作流 需求 用户想批量复核',ask:async(k,prompt)=>{
   actions.push(k);if(custom[k])return custom[k](actions.filter(x=>x===k).length,prompt);
   return k==='gpt'||k==='deepseek'?{text:'已提出明确的验收条件'}:vote('pass')
 },notify:async(s)=>sent.push(s)};
 const send=(q={})=>w.handle({...input,msg:'m'+(++no),...q});
 const get=()=>w.latest('c','o');
 const run=async q=>{await send(q);await w.wait();return get()};
 return {w,actions,sent,input,send,get,run};
}
const vote=(v)=>({text:JSON.stringify({verdict:v,reason:'条件成立',check:'输入两个样本'})});
const delay=n=>new Promise(r=>setTimeout(r,n));
test('普通聊天不进入工作流',async t=>{let x=setup(t);assert.equal(await x.send({text:'你好'}),false);assert.equal(commandText('/工作流量'),false);assert.deepEqual(x.sent,[])});
test('帮助不消耗模型',async t=>{let x=setup(t);await x.send({text:'/工作流'});assert.equal(x.actions.length,0);assert.match(x.sent[0],/需求/)});
test('缺少已绑定模型时停止',async t=>{let x=setup(t);await x.send({available:['gpt']});assert.equal(x.actions.length,0);assert.match(x.sent[0],/Claude/)});
test('正常流程与人工确认',async t=>{let x=setup(t),r=await x.run();assert.equal(r.state,'waiting');assert.deepEqual(x.actions,['gpt','claude','gemini','deepseek']);await x.send({text:'/工作流 确认 '+r.id});assert.equal(x.get().state,'confirmed');assert.equal(x.actions.length,4)});
test('并行评审互不读取对方意见',async t=>{let start=false;const x=setup(t,{claude:async()=>{await delay(10);return vote(start?'pass':'human')},gemini:async(n,p)=>{start=!p.includes('条件成立');return vote('pass')}});assert.equal((await x.run()).state,'waiting')});
test('有意见时只修订一次再复审',async t=>{let x=setup(t,{claude:n=>vote(n===1?'revise':'pass')});assert.equal((await x.run()).state,'waiting');assert.equal(x.actions.length,7)});
test('复审仍拒绝，不能伪确认',async t=>{let x=setup(t,{gemini:()=>vote('revise')});let r=await x.run();assert.equal(x.actions.length,7);await x.send({text:'/工作流 确认 '+r.id});assert.equal(x.get().state,'manual')});
test('超时只转人工，不自动重试',async t=>{let x=setup(t,{gemini:()=>new Promise(()=>{})},25);assert.equal((await x.run()).state,'manual');assert.equal(x.actions.length,4);assert.match(x.sent.at(-1),/超时/)});
test('非结构化评语不充当审核通过',async t=>{let x=setup(t,{claude:()=>({text:'好'})});assert.equal((await x.run()).state,'manual');assert.equal(review('{"verdict":"pass"}').verdict,'human')});
test('模型报错不外泄堆栈',async t=>{let x=setup(t,{gpt:()=>{throw Error('internal-demo-message')}});assert.equal((await x.run()).state,'manual');assert.equal(x.actions.length,1);assert.ok(!x.sent.join('').includes('internal-demo-message'))});
test('汇总失败保留两份评语',async t=>{let x=setup(t,{deepseek:()=>({text:''})});assert.equal((await x.run()).state,'manual');assert.match(x.sent.at(-1),/汇总失败/)});
test('重复推送与并发发起不会二次调用',async t=>{let x=setup(t,{gpt:async()=>{await delay(12);return {text:'draft'}}});await Promise.all([x.send({msg:'a'}),x.send({msg:'a'}),x.send({msg:'b'})]);await x.w.wait();assert.equal(x.actions.length,4);assert.equal(x.sent.length,3)});
test('取消会丢弃在途结果且停止派发',async t=>{let x=setup(t,{gpt:async()=>{await delay(18);return {text:'ok'}}});await x.send();await x.send({text:'/工作流 取消 '+x.get().id});await x.w.wait();assert.equal(x.actions.length,1);assert.equal(x.get().state,'cancelled');assert.equal(x.sent.length,2)});
test('跨群、跨用户查不到任务',async t=>{let x=setup(t),r=await x.run();for(const args of [{owner:'other'},{chat:'other'}]){await x.send({...args,text:'/工作流 详情 '+r.id});assert.match(x.sent.at(-1),/未找到/) }});
test('回执失败不调用模型',async t=>{let x=setup(t);await x.run({notify:async()=>{throw Error('fail')}});assert.equal(x.actions.length,0);assert.equal(x.get().state,'interrupted')});
test('持久化去重及重启查询',async t=>{let dir=mkdtempSync(join(tmpdir(),'workflow-test-'));const file=join(dir,'demo.db');let x=setup(t);let w=makeWorkflow({file});try{await w.handle({...x.input,msg:'original'});await w.wait();w.close();w=makeWorkflow({file});await w.handle({...x.input,msg:'original'});await w.wait();assert.equal(x.actions.length,4);assert.equal(w.latest('c','o').state,'waiting')}finally{w.close();for(const suffix of ['', '-wal','-shm'])rmSync(file+suffix,{force:true});rmdirSync(dir)}});
test('飞书入口限制绑定者身份、机器人与会话隔离',async t=>{
 let calls=0;const bots=['gpt','gemini','claude','deepseek'].map(key=>({key,ownOpenId:'bot-'+key,group:{chatId:'a',senderId:'owner',sessionId:'private'},ask:async(p,s)=>{calls++;assert.equal(s,null);assert.ok(!p.includes('private'));return vote('pass')}}));
 const w=makeReceiver({file:':memory:',bots,reply:async()=>{}});t.after(()=>w.close());
 const event={bot:bots[0],owner:true,isAddressed:true,senderId:'owner',message:{message_id:'m',chat_id:'a',mentions:[{id:{open_id:'bot-gpt'}}]},text:'/工作流 复盘 测试'};
 for(const patch of [{bot:bots[1]},{owner:false},{isAddressed:false},{senderId:'other'},{message:{...event.message,mentions:[]}}])await w.receive({...event,...patch});
 assert.equal(calls,0);await w.receive(event);await w.wait();assert.equal(calls,4);assert.equal(bots[0].group.sessionId,'private');
});

