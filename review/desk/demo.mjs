import {readFileSync} from 'node:fs';
import {invoke,queue} from './metrics.mjs';
import {verifiedReport} from './assist.mjs';
const tests=JSON.parse(readFileSync(new URL('./examples.json',import.meta.url),'utf8'));
const [cmd='pooled',arg,subset='first']=process.argv.slice(2);
if(cmd==='queue'){
 const percent=Number(arg);
 const data=queue(percent,'gap',subset);
 console.log('batch,id,predicted,keyword,margin,priority');
 for(const x of data)console.log([x.batch,x.id,x.predicted,x.keyword,x.margin,x.priority].join(','));
}else if(cmd==='list'){
 for(const row of tests.reports)console.log(row.id,'·',row.question)
}else{
 const row=tests.reports.find(r=>r.id===cmd);
 if(!row)throw Error('Run node demo.mjs list to see examples');
 const calls=row.calls.map(t=>({...t,value:invoke(t.name,t.args)}));
 const result=verifiedReport(row.question,row.previous,{calls});
 console.log(row.question,'\n',calls.map(t=>t.name+' '+JSON.stringify(t.args)).join(' → '),'\n',result.text);
}
