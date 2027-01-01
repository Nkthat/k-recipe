import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createLiveClient,parseProposals} from '../scripts/world-food-stage3141-client.mjs';
import {analyzeRecipe,run,mock} from '../scripts/world-food-stage314-core.mjs';
import {evaluateOperations} from '../scripts/world-food-stage314-fixed-evaluate.mjs';
import fs from 'node:fs/promises';
const KEY='integration-test-token', MODEL='Qwen/Qwen2.5-7B-Instruct-AWQ';
const input={text:'Chop root.',stock:[{id:'I1:carrot'}],focus:[],candidates:[{operation:'chop',start:0,quote:'Chop root.'}]};
const wrap=content=>({choices:[{finish_reason:'stop',message:{content}}]});
async function server(handler,fn){
 const s=http.createServer(async(req,res)=>{try{let b='';for await(const c of req)b+=c;await handler(req,res,b);}catch{res.writeHead(500);res.end('{}');}});
 await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve)});
 try{return await fn('http://127.0.0.1:'+s.address().port)}finally{s.closeAllConnections();await new Promise(r=>s.close(r));}
}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));}
const models=(res)=>json(res,200,{data:[{id:MODEL}]});
const client=(endpoint,extras={})=>createLiveClient({endpoint,model:MODEL,key:KEY,...extras});
test('endpoint variants route to one models and one chat endpoint, bearer header preserved',async()=>{
 await server((req,res,b)=>{assert.equal(req.headers.authorization,'Bearer '+KEY);if(req.url==='/v1/models')return models(res);assert.equal(req.url,'/v1/chat/completions');assert.equal(JSON.parse(b).model,MODEL);assert.equal(JSON.parse(b).chat_template_kwargs.enable_thinking,false);json(res,200,wrap('{"proposals":[]}'));},async(base)=>{
  for(const path of ['', '/v1/', '/v1/chat/completions']){const c=client(base+path);await c.preflight();assert.deepEqual(await c.generate(input),[]);const d=c.diagnostics();assert.equal(d.preflight.status,'passed');assert.equal(d.transport.successes,2);assert.equal(d.phases.benchmark.successes,1);assert.ok(!JSON.stringify(d).includes(KEY));}
 });
});
test('single available model auto-selected, no silent substitution when configured model differs',async()=>{
 await server((req,res)=>models(res),async(base)=>{const a=client(base,{model:undefined});assert.equal((await a.preflight()).selected_model,MODEL);const b=client(base,{model:'wrong-model'});await assert.rejects(b.preflight(),{code:'MODEL_NOT_FOUND'});assert.equal(b.diagnostics().preflight.available_models[0],MODEL);});
});
test('multiple models require explicit selection',async()=>{
 await server((req,res)=>json(res,200,{data:[{id:'a'},{id:'b'}]}),async(base)=>{await assert.rejects(client(base,{model:undefined}).preflight(),{code:'MODEL_SELECTION_REQUIRED'});});
});
test('auth/HTTP errors classified and error body never recorded',async()=>{
 for(const [status,code] of [[401,'AUTHENTICATION_FAILED'],[403,'AUTHENTICATION_FAILED'],[404,'ENDPOINT_NOT_FOUND'],[400,'REQUEST_REJECTED'],[429,'RATE_LIMITED'],[503,'SERVER_ERROR']]){
  await server((req,res)=>json(res,status,{error:'private secret '+KEY}),async(base)=>{const c=client(base);await assert.rejects(c.preflight(),{code});assert.equal(c.diagnostics().preflight.error.status,status);assert.equal(c.diagnostics().transport.requests,1);await assert.rejects(c.generate(input),{code:'CIRCUIT_OPEN'});assert.equal(c.diagnostics().transport.requests,1);assert.ok(!JSON.stringify(c.diagnostics()).includes(KEY));});
 }
});
test('network cause classified and no raw message leaked',async()=>{
 const c=client('http://127.0.0.1:8000',{fetchImpl:async()=>{throw new TypeError('private '+KEY,{cause:{code:'ECONNREFUSED'}})}});
 await assert.rejects(c.preflight(),{code:'CONNECTION_REFUSED',networkCode:'ECONNREFUSED'});assert.ok(!JSON.stringify(c.diagnostics()).includes(KEY));
});
test('timeout, DNS and TLS codes classified',async()=>{
 for(const [error,code] of [[new DOMException('private','TimeoutError'),'TIMEOUT'],[new TypeError('private',{cause:{code:'ENOTFOUND'}}),'DNS_FAILURE'],[new TypeError('private',{cause:{code:'SELF_SIGNED_CERT_IN_CHAIN'}}),'TLS_FAILURE']]){
  await assert.rejects(client('http://127.0.0.1:8000',{fetchImpl:async()=>{throw error}}).preflight(),{code});
 }
});
test('configuration rejects credentials embedded in URL, non-local plaintext and invalid path',()=>{
 for(const endpoint of ['https://abc:def@example.com/v1','http://example.com/v1','http://127.0.0.1:8000/wrong','http://127.0.0.1:8000/v1?k=secret'])assert.throws(()=>client(endpoint));
 assert.throws(()=>client('http://localhost:8000',{key:''}),{code:'MISSING_API_KEY'});
});
test('chat fails once and stops actual subsequent requests',async()=>{
 await server((req,res)=>req.method==='GET'?models(res):json(res,503,{error:KEY}),async(base)=>{const c=client(base);await c.preflight();await assert.rejects(c.generate(input),{code:'SERVER_ERROR'});await assert.rejects(c.generate(input),{code:'CIRCUIT_OPEN'});const d=c.diagnostics();assert.equal(d.transport.requests,2);assert.equal(d.transport.failures,1);assert.equal(d.transport.skipped,1);});
});
test('strict JSON and whole fenced JSON accepted, prose and invalid shapes rejected',()=>{
 assert.deepEqual(parseProposals('{"proposals":[]}'),[]);
 assert.deepEqual(parseProposals('<think>reasoning</think>\n{"proposals":[]}'),[]);
 assert.deepEqual(parseProposals('\x60\x60\x60json\n{"proposals":[]}\n\x60\x60\x60'),[]);
 for(const s of ['Here {"proposals":[]}', '{"proposals":[null]}','{"proposals":[{"operation":"add"}]}','[]'])assert.throws(()=>parseProposals(s));
});
test('truncated output fails, then next valid response can proceed',async()=>{
 let n=0;await server((req,res)=>req.method==='GET'?models(res):json(res,200,++n===1?{choices:[{finish_reason:'length',message:{content:'{}'}}]}:wrap('{"proposals":[]}')),async(base)=>{const c=client(base);await c.preflight();await assert.rejects(c.generate(input),{code:'MODEL_OUTPUT_TRUNCATED'});assert.deepEqual(await c.generate(input),[]);assert.equal(c.diagnostics().transport.failures,1);});
});
test('real HTTP proposal can pass shared reducer; unknown targets still rejected',async()=>{
 let count=0;await server((req,res,b)=>{if(req.method==='GET')return models(res);const data=JSON.parse(JSON.parse(b).messages[1].content);const proposal={...data.candidates[0],targets:[++count===1?'I1:carrot':'I99:unknown'],targetEvidence:'root'};json(res,200,wrap(JSON.stringify({proposals:[proposal]})));},async(base)=>{
  const c=client(base);await c.preflight();const recipe={ingredients:[{instance_id:'I1',ids:['carrot'],text:'1 carrot (root)'}],steps:[{step_id:'S1',text:'Chop the root.'}]};
  const a=await analyzeRecipe(recipe,{generate:c.generate});const b=await analyzeRecipe(recipe,{generate:c.generate});
  assert.equal(a.stats.ai_accepted,1);assert.equal(b.stats.ai_accepted,0);assert.equal(b.stats.ai_rejected,1);assert.equal(a.stats.integrity_errors,0);
 });
});
test('fixed offline and mock hold 65/75 with integrity zero',async()=>{
 const input=JSON.parse(await fs.readFile('fixtures/world-food-stage314-input.json','utf8'));
 for(const opts of [{},{generate:mock}]){const result=await run(input,opts);const e=await evaluateOperations(result);assert.equal(e.expected,75);assert.ok(e.matched>=65);assert.ok(result.flatMap(g=>g.recipes).every(r=>r.stage314.stats.integrity_errors===0));}
});
test('invalid HTTP JSON reports a separate parse code',async()=>{
 await server((req,res)=>{res.writeHead(200);res.end('not JSON');},async(base)=>{const c=client(base);await assert.rejects(c.preflight(),{code:'INVALID_HTTP_JSON'});});
});
test('place or put over heat is heat adjustment, not ingredient transfer',async()=>{
 const recipe={ingredients:[{instance_id:'I1',ids:['stock'],text:'stock'}],steps:[{step_id:'S1',text:'Add stock to a pot.'},{step_id:'S2',text:'Put over low heat.'}]};
 const a=await analyzeRecipe(recipe);assert.deepEqual(a.steps[1].applied.map(e=>e.operation),['heat_set']);assert.equal(a.stats.integrity_errors,0);
});
test('explicit mixture transfer uses actual source even when destination is active',async()=>{
 const recipe={ingredients:[{instance_id:'I1',ids:['egg'],text:'egg'},{instance_id:'I2',ids:['oil'],text:'oil'}],steps:[{step_id:'S1',text:'Beat egg in a bowl.'},{step_id:'S2',text:'Heat oil in a pan.'},{step_id:'S3',text:'Add egg mixture to the pan.'}]};
 const a=await analyzeRecipe(recipe);assert.equal(a.steps[2].applied[0].operation,'transfer');assert.deepEqual(a.steps[2].applied[0].value.targets,['I1:egg']);assert.equal(a.state.stock['I1:egg'].location,a.state.stock['I2:oil'].location);assert.equal(a.stats.integrity_errors,0);
});
