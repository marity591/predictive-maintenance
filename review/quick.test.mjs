import test from 'node:test';
import assert from 'node:assert/strict';
import {makeWorkflow, quickInput, quickPrompt} from './workflow.mjs';
import {readFileSync} from 'node:fs';
const data=f=>JSON.parse(readFileSync(new URL(f,import.meta.url),'utf8'));
const cases=data('paired_cases.json').samples;
const {cfg,calls}=data('review_records.json');
const text='/工作流 快审 要求 草稿：现有设计';
const ok=JSON.stringify({verdict:'pass',reason:'符合',check:'核对保留记录'});
const fix=JSON.stringify({verdict:'revise',reason:'需调整',check:'核对历史'});
const run=async fn=>{
 const w=makeWorkflow({file:':memory:',timeout:45});
 try{
   let prompts=[],events=[];
   const submit=async(msg,ask=async()=>({text:ok}),body=text,ops={})=>w.handle({
     chat:'demo',owner:'owner',msg,text:body,available:['gpt'],ask:async(k,p)=>{assert.equal(k,'gpt');prompts.push(p);return ask(p)},
     notify:async(m,t)=>events.push([m,t]),...ops});
   const last=()=>w.latest('demo','owner');
   await fn({w,prompts,events,submit,last});
 }finally{w.close()}
};
test('快审只需要协调模型，输出可确认，命令重放不再次调用',()=>run(async({w,prompts,events,submit,last})=>{
  await submit('a');await w.wait();await submit('a');await w.wait();
  assert.equal(prompts.length,1);assert.equal(last().state,'waiting');
  assert.deepEqual(events.map(r=>r[1]),['ack','finish']);assert.match(events[1][0],/1\/1 次调用/);
  await submit('b',undefined,'/工作流 确认 '+last().id);assert.equal(last().state,'confirmed');
}));
test('格式不全、重复标记或缺少绑定时不消耗额度',()=>run(async({w,prompts,submit,last})=>{
  for(const [i,s] of ['一段话',' 草稿：内容','要求 草稿：','要求 草稿：A 草稿：B','甲'.repeat(2001)+' 草稿：X'].entries())await submit(String(i),undefined,'/工作流 快审 '+s);
  await submit('b',undefined,text,{available:['gemini']});
  await w.wait();assert.equal(prompts.length,0);assert.ok(!last());
  assert.deepEqual(quickInput('要求\n草稿: 方案'),{task:'要求',draft:'方案'});
}));
test('快审不自动修改用户的原稿',()=>run(async({w,prompts,submit,last,events})=>{
  await submit('a',async()=>({text:fix}));await w.wait();
  assert.equal(prompts.length,1);assert.equal(last().state,'manual');assert.match(events[1][0],/建议修改后再审/);
  assert.equal(JSON.parse(last().plan).rounds[0].draft,'现有设计');
}));
test('异常、超时或无效 JSON 均需人工复查',()=>run(async({w,prompts,submit,last})=>{
  for(const [n,fn] of [async()=>({text:'pass'}),async()=>{throw Error()},()=>new Promise(()=>{})].entries()){
     await submit(String(n),fn);await w.wait();assert.equal(last().state,'manual');
  }
  assert.equal(prompts.length,3);
}));
test('取消在途快审后不再派发结果',()=>run(async({w,prompts,submit,last,events})=>{
  let finish;
  await submit('a',()=>new Promise(r=>finish=r));await submit('b',undefined,'/工作流 取消 '+last().id);
  finish({text:ok});await w.wait();
  assert.equal(last().state,'cancelled');assert.equal(prompts.length,1);assert.ok(!events.some(r=>r[1]==='finish'));
}));
test('八条旧评审按原输入复现快审提示，核对记录，不发新请求',()=>run(async({w,prompts,submit,last})=>{
  for(const {id,task,draft} of cases){
    const record=calls.find(r=>r.key==='gpt'&&r.sample===id);
    const expected=[cfg.guard,cfg.roles.gpt,cfg.policy,cfg.contract,cfg.preface,JSON.stringify({task,draft})].join('\n');
    assert.equal(quickPrompt({task,draft}),expected);
    await submit(id,async p=>({text:JSON.stringify(record.judgement)}),'/工作流 快审 '+task+' 草稿：'+draft);
    await w.wait();assert.equal(prompts.at(-1),expected);
    assert.equal(last().state,record.judgement.verdict==='pass'?'waiting':'manual');
    assert.equal(JSON.parse(last().plan).calls,1);
  }
  assert.equal(prompts.length,8);
}));

test('中文标点分开要求和草稿，不需要在句号后另加空格',()=>run(async({w,prompts,submit,last})=>{
  for(const stop of ['。','！','？','；','，','.', ';', '\n','。 ']){
    const requirement='导出要保留最终类别'+stop;
    assert.deepEqual(quickInput(requirement+'草稿：只看当前页'),{task:requirement.trim(),draft:'只看当前页'});
  }
  await submit('punctuation',undefined,'/工作流 快审 已知要求：筛选不能影响导出范围，保留每个改判编号的最终类别。草稿：点击导出时，只看当前页。');
  await w.wait();
  assert.equal(prompts.length,1);assert.equal(last().state,'waiting');
  assert.match(prompts[0],/筛选不能影响导出范围/);assert.match(prompts[0],/只看当前页/);
}));
test('句内提到草稿不作为分隔符，空字段和多个分隔符仍需澄清',()=>run(async({submit,last,prompts})=>{
  for(const [k,s] of ['内容里写到我的草稿：不是分隔符','草稿：内容','要求。草稿： ','要求。草稿：A。草稿：B','要求 草稿：A；草稿:B'].entries()){
    assert.equal(quickInput(s),null);
    await submit('ambiguous-'+k,undefined,'/工作流 快审 '+s);
  }
  assert.equal(prompts.length,0);assert.equal(last(),undefined)
}));
