// Offline evaluation of one review pass per model and per draft. No API is used.
import { readFileSync, writeFileSync } from 'node:fs';
import { review } from './workflow.mjs';
import assert from 'node:assert/strict';
const json=f=>JSON.parse(readFileSync(new URL(f,import.meta.url),'utf8'));
const cases=json('paired_cases.json').samples;
const data=json('review_records.json');
const names=['gpt','claude','gemini'];
assert.equal(cases.length,8);
assert.equal(new Set(cases.map(r=>r.id)).size,8);
assert.equal(data.calls.length,24);
const rows=cases.map(({name,id,task,draft,expected,why})=>{
  const judges={};
  for(const key of names){
    const records=data.calls.filter(v=>v.sample===id&&v.key===key);
    assert.equal(records.length,1);
    const r=records[0];
    assert.ok(r.ms>0);
    const out=review(JSON.stringify(r.judgement));
    assert.deepEqual(out,r.judgement);
    judges[key]={...out,ms:r.ms,invalid:r.invalid};
  }
  const pair=['claude','gemini'].every(key=>judges[key].verdict==='pass');
  return {name,id,task,draft,expected,why,judges,pair:pair?'pass':'blocked'};
});
const namesInCases=[...new Set(rows.map(r=>r.name))];assert.equal(namesInCases.length,4);
for(const n of namesInCases){
 const twins=rows.filter(r=>r.name===n);
 assert.deepEqual(twins.map(r=>r.expected).sort(),['pass','revise']);
 assert.equal(twins[0].task,twins[1].task);
}
const metrics=[...names,'pair'].map(key=>{
 const release=r=>(key==='pair'?r.pair:r.judges[key].verdict)==='pass';
 const count=(want,pass)=>rows.filter(r=>r.expected===want&&release(r)===pass).length;
 const time=rows.map(r=>key==='pair'?Math.max(r.judges.claude.ms,r.judges.gemini.ms):r.judges[key].ms).sort((a,b)=>a-b);
 return {key,blocked:count('revise',false),missed:count('revise',true),extra:count('pass',false),passed:count('pass',true),
  pairs:namesInCases.filter(n=>rows.filter(r=>r.name===n).every(r=>release(r)===(r.expected==='pass'))).length,
  medianMs:(time[3]+time[4])/2,calls:key==='pair'?16:8};
});
const report={metrics,invalid:data.calls.filter(r=>r.invalid).length,rows};
writeFileSync(new URL('paired_report.json',import.meta.url),JSON.stringify(report,null,1));
console.table(metrics);
console.log('Invalid/failed replies',report.invalid);

