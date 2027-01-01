import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {run,mock} from './world-food-stage314-core.mjs';
import {evaluateOperations} from './world-food-stage314-fixed-evaluate.mjs';
import {evaluateHoldout} from './world-food-stage314-holdout.mjs';
import {createLiveClient} from './world-food-stage3141-client.mjs';
const mode=process.argv[2]??'offline';if(!['offline','mock','live'].includes(mode))throw Error('mode: offline|mock|live');
const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
const inputPath='fixtures/world-food-stage314-input.json',goldPath='fixtures/world-food-stage3113-gold.json';
const hash=async p=>createHash('sha256').update(await fs.readFile(p)).digest('hex');
const fingerprints=await read('fixtures/world-food-stage314-fingerprints.json');
for(const [p,h] of Object.entries(fingerprints))if(await hash(p)!==h)throw Error('Frozen fixture/evaluator digest mismatch: '+p);
const input=await read(inputPath);
let client=null,setup_error=null,preflightOk=false;
const start=performance.now();
if(mode==='live'){
 try{client=createLiveClient({endpoint:process.env.STAGE310_ENDPOINT,model:process.env.STAGE310_MODEL,key:process.env.STAGE310_API_KEY,timeout:Number(process.env.STAGE3141_TIMEOUT_MS??60000)});await client.preflight();preflightOk=true;}
 catch(e){setup_error={code:e?.name==='LiveError'?e.code:'LIVE_SETUP_FAILED'};}
}
const options=mode==='mock'?{generate:mock}:mode==='live'&&preflightOk?{generate:data=>client.generate(data,'benchmark')}:{};
const results=await run(input,options);
const evaluation=await evaluateOperations(results);
const holdout=await evaluateHoldout(await read('fixtures/world-food-stage314-holdout.json'),mode==='live'&&preflightOk?{generate:data=>client.generate(data,'holdout')}:options);
const elapsed_ms=performance.now()-start;
const live_diagnostics=mode==='live'?{setup_error,...(client?client.diagnostics():{})}:null;
const recipes=results.flatMap(g=>g.recipes);const stats=Object.fromEntries(Object.keys(recipes[0].stage314.stats).map(k=>[k,recipes.reduce((n,r)=>n+r.stage314.stats[k],0)]));
const refs=recipes.flatMap(r=>r.steps.flatMap(s=>s.refs));const baseline=await read('stage314-review/baseline-'+(mode==='mock'?'mock':'offline')+'.json');
const manifest={stage:'3.14.1',mode,elapsed_ms,evaluation,holdout,stats,recipes:recipes.length,steps:recipes.reduce((n,r)=>n+r.steps.length,0),refs:refs.length,unique_refs:refs.filter(r=>r.resolution==='legacy_unique').length,baseline_matched:baseline.operation_evaluation.matched,baseline_expected:baseline.operation_evaluation.expected,baseline_recognition:baseline.recognition_evaluation.matched,guarded:recipes.reduce((n,r)=>n+r.stage314.state.branches.length,0),pending:recipes.reduce((n,r)=>n+r.stage314.state.pending.length,0),fingerprints,live_diagnostics,production_ready:false,live_verified:mode==='live'&&preflightOk&&stats.ai_calls>0&&stats.ai_errors===0&&live_diagnostics.transport.failures===0&&live_diagnostics.transport.skipped===0&&live_diagnostics.phases.benchmark?.successes===stats.ai_calls};
manifest.quality_gate=evaluation.expected===75&&evaluation.matched>=65&&evaluation.unexpected<=5&&evaluation.complete>=32&&holdout.expected===25&&holdout.matched===25&&stats.integrity_errors===0&&stats.rollbacks===0&&manifest.refs===182&&manifest.unique_refs===158;
if(mode==='live'&&!manifest.live_verified)manifest.quality_gate=false;
const dir='stage3141-review/'+mode;await fs.mkdir(dir,{recursive:true});await fs.writeFile(dir+'/manifest.json',JSON.stringify(manifest,null,2));await fs.writeFile(dir+'/results.json',JSON.stringify(results,null,2));
console.log(JSON.stringify({mode,matched:evaluation.matched,expected:evaluation.expected,unexpected:evaluation.unexpected,complete:evaluation.complete,recall:evaluation.recall,holdout:holdout.matched+'/'+holdout.expected,stats,live_verified:manifest.live_verified,live_diagnostics,recipes:manifest.recipes,steps:manifest.steps,refs:manifest.refs,unique_refs:manifest.unique_refs,pending:manifest.pending,guarded:manifest.guarded,elapsed_ms,quality_gate:manifest.quality_gate,production_ready:false},null,2));
if(!manifest.quality_gate)process.exitCode=1;
