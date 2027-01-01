import http from 'node:http';import {spawn} from 'node:child_process';import fs from 'node:fs/promises';import assert from 'node:assert/strict';import os from 'node:os';import path from 'node:path';
const project=path.resolve(process.argv[2]??'.'),out=path.resolve(process.argv[3]??'stage3141-http-simulation'),cwd=await fs.mkdtemp(path.join(os.tmpdir(),'krecipe-stage3141-http-')),key='fake-integration-key',model='Qwen/Qwen2.5-7B-Instruct-AWQ';
await fs.mkdir(out,{recursive:true});
for(const p of ['scripts','fixtures','stage314-review'])await fs.cp(path.join(project,p),path.join(cwd,p),{recursive:true});
let mode='success',gets=0,posts=0;
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.headers.authorization!=='Bearer '+key){res.statusCode=401;return res.end('{}');}if(req.url==='/v1/models'){gets++;if(mode==='auth'){res.statusCode=401;return res.end(JSON.stringify({error:key}));}return res.end(JSON.stringify({data:[{id:model}]}));}
if(req.url==='/v1/chat/completions'){posts++;if(mode==='chat-failure'){res.statusCode=503;return res.end(JSON.stringify({error:key}));}return res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"proposals":[]}'}}]}));}res.statusCode=404;res.end('{}');});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
try{for(const scenario of ['success','auth','chat-failure','wrong-model']){
 mode=scenario;gets=posts=0;
 const child=spawn(process.execPath,['scripts/world-food-stage3141.mjs','live'],{cwd,env:{...process.env,STAGE310_ENDPOINT:'http://127.0.0.1:'+server.address().port+'/v1/chat/completions',STAGE310_MODEL:scenario==='wrong-model'?'wrong-model':model,STAGE310_API_KEY:key}});
 let log='';child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d);const code=await new Promise(r=>child.on('close',r));
 const m=JSON.parse(await fs.readFile(cwd+'/stage3141-review/live/manifest.json'));
 assert.equal(m.evaluation.matched,66);assert.equal(m.stats.integrity_errors,0);assert.equal(m.live_verified,scenario==='success');assert.equal(code,scenario==='success'?0:1);assert.equal(gets,1);assert.ok(!log.includes(key));assert.ok(!JSON.stringify(m).includes(key));
 if(scenario==='success'){assert.equal(m.live_diagnostics.phases.benchmark.successes,29);assert.equal(posts,m.live_diagnostics.transport.requests-1);}
 if(scenario==='auth'||scenario==='wrong-model'){assert.equal(posts,0);assert.equal(m.stats.ai_calls,0);}
 if(scenario==='chat-failure'){assert.equal(posts,1);assert.equal(m.live_diagnostics.transport.skipped,posts===1?m.stats.ai_calls-1+(m.live_diagnostics.phases.holdout?.skipped??0):0);}
 await fs.writeFile(out+'/http-simulation-'+scenario+'.log',log);
 await fs.writeFile(out+'/http-simulation-'+scenario+'-manifest.json',JSON.stringify(m,null,2));
 console.log(scenario, 'PASS', 'GET',gets,'POST',posts,'exit',code,'live_verified',m.live_verified);
}}finally{server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(cwd,{recursive:true,force:true});}
