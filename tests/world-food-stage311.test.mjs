import {test} from 'node:test';import assert from 'node:assert/strict';import {balance,consume,auditBalance,propose,apply,run} from '../scripts/world-food-stage311-core.mjs';import {initial} from '../scripts/world-food-stage31081-core.mjs';import {readFile} from 'node:fs/promises';
const text='Add 20 g flour to the bowl.';function state(){const s=initial([{instance_id:'I1',ids:['flour'],quantity:{valid:true,min:20,max:20,unit:'g'}}]);s.vessels.B={kind:'bowl',contents:[]};return s;}
test('exact balance',()=>assert.deepEqual(consume(balance({amount:20,unit:'g'}),5,'g'),{original:{amount:20,unit:'g'},used:5,remaining:15,unit:'g'}));
test('unknown cannot be consumed',()=>assert.throws(()=>consume(balance(null),1,'g')));
test('wrong unit rejected',()=>assert.throws(()=>consume(balance({amount:20,unit:'g'}),1,'ml')));
test('overdraw rejected',()=>assert.throws(()=>consume(balance({amount:20,unit:'g'}),21,'g')));
test('invalid balance detected',()=>assert.equal(auditBalance({original:{amount:20},used:5,remaining:20}),false));
test('measured operation atomic',()=>{const s=state(),t=apply(text,s,'S1',propose(text,s));assert.equal(t.ops.length,1);assert.equal(t.state.stock.I1.allocation.remaining,0);assert.deepEqual(s.vessels.B.contents,[]);});
test('forged candidate rejected',()=>{const s=state();assert.equal(apply(text,s,'S1',{...propose(text,s),amount:19}).ops.length,0);});
test('partial allocation abstains',()=>{const s=state(),x='Add 5 g flour to the bowl.';assert.equal(apply(x,s,'S1',propose(x,s)).ops.length,0);});
test('ambiguous destination abstains',()=>{const s=state();s.vessels.C={kind:'bowl',contents:[]};assert.equal(propose(text,s),null);});
test('conditional text abstains',()=>assert.equal(propose('If needed, '+text,state()),null));
test('fixed benchmark regression',async()=>{const snapshot=JSON.parse(await readFile('world-food-stage3-v21/stage39721-offline/snapshot.json'));const b=await run(snapshot);assert.equal(b.metrics.refs,182);assert.equal(b.metrics.unique_refs,158);assert.equal(b.metrics.stage311_integrity_errors,0);assert.equal(b.metrics.stage311_operations,14);});
