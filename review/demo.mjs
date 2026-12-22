// One complete offline run with an archived response to a public test specification.
import { makeWorkflow } from './workflow.mjs';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const load = f => JSON.parse(readFileSync(new URL(f,import.meta.url),'utf8'));
const samples = load('paired_cases.json').samples;
const id = process.argv[2] || 'S8';
const sample = samples.find(v=>v.id===id);
if (!sample) throw Error('Choose '+samples.map(v=>v.id).join(', '));
const judgement = load('review_records.json').calls.find(v=>v.sample===id&&v.key==='gpt').judgement;
const engine = makeWorkflow({file:':memory:',skipBlocked:true});
try {
  const text = '/工作流 快审 '+sample.task+' 草稿：'+sample.draft;
  const request = {
    chat:'demo', owner:'demo', msg:'test-1', text, available:['gpt'],
    ask:async(key,prompt)=>{
      assert.equal(key,'gpt');
      assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)),{task:sample.task,draft:sample.draft});
      return {text:JSON.stringify(judgement)};
    },
    notify:async msg=>console.log(msg)
  };
  await engine.handle(request);
  await engine.wait();
  const last = engine.latest('demo','demo');
  assert.equal(JSON.parse(last.plan).calls,1);
  assert.equal(last.state,judgement.verdict==='pass'?'waiting':'manual');
} finally {
  engine.close();
}

