// A disposable message transport for trying the bridge, with no credentials or model requests.
import {makeWorkflow} from './workflow.mjs';
import assert from 'node:assert/strict';
let seq=0,modelCalls=0;
const attempt=async()=>{modelCalls++;throw Error('No models in this demo')};
const app=makeWorkflow({file:':memory:',analyst:attempt});
async function run(text,drop=false){
  const id='local-'+(++seq),msg='/工作流 '+text;
  console.log('\n› '+msg);
  const send=async(content,phase)=>{
    if(drop&&phase==='finish'){
      console.log('[模拟] 网络中断，最终结果发送失败。');throw Error('simulated transport failure');
    }
    console.log(content);
  };
  const event={chat:'demo',owner:'demo-owner',msg:id,text:msg,ask:attempt,notify:send};
  await app.handle(event);await app.wait();
  if(drop){
    let n=0;
    await app.handle({...event,notify:async()=>{n++}});await app.wait();
    assert.equal(n,0);
    console.log('[模拟] 同一条消息再次到达，没有重复执行。');
  }
  return app.latest(event.chat,event.owner);
}
try{
  await run('查表 七批 30');
  const last=await run('查表 首轮 20 30',true);
  const plan=JSON.parse(last.plan);
  assert.equal(plan.delivery,'failed');assert.equal(plan.tools.length,2);
  await run('统计 7');
  await run('详情 '+last.id);
  assert.equal(modelCalls,0);
  console.log('\n演示结束。没有向飞书发送消息，模型调用次数为 0。');
}finally{app.close()}

