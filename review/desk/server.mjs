// A small, read-only MCP server using JSON-RPC over stdin/stdout.
import {createInterface} from 'node:readline';
import {tools, invoke} from './metrics.mjs';
const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const fail=(id,code,message)=>({jsonrpc:'2.0',id,error:{code,message}});
function dispatch(m) {
  if(!m || typeof m!=='object' || m.jsonrpc!=='2.0'||typeof m.method!=='string')return fail(null,-32600,'Invalid request');
  const {id,method,params}=m;
  if(!Object.hasOwn(m,'id'))return;
  const ok=result=>({jsonrpc:'2.0',id,result});
  if(method==='initialize')return ok({protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
    capabilities:{tools:{listChanged:false}},serverInfo:{name:'review-desk',version:'1.0.0'}});
  if(method==='ping')return ok({});
  if(method==='tools/list')return ok({tools});
  if(method==='tools/call'){
    if(!tools.some(t=>t.name===params?.name))return fail(id,-32602,'Unknown tool');
    try{
      const value=invoke(params.name,params.arguments??{});
      return ok({content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value});
    }catch(e){
      return ok({content:[{type:'text',text:e?.name==='InputError'?e.message:'数据校验失败，请重新核对本地数据。'}],isError:true});
    }
  }
  return fail(id,-32601,'Method not found');
}
const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
for await(const line of lines){
  if(!line.trim())continue;
  let result;
  try{result=dispatch(JSON.parse(line))}catch{result=fail(null,-32700,'Parse error')}
  if(result)process.stdout.write(JSON.stringify(result)+'\n');
}
