import test from 'node:test';import assert from 'node:assert/strict';import {transition,run} from '../scripts/world-food-stage3122-core.mjs';import {evaluateOperations} from '../scripts/world-food-stage3122-evaluate.mjs';import {readFile} from 'node:fs/promises';
const state=()=>({active:'p',vessels:{p:{kind:'pan',contents:[]}},mixtures:{},stock:{I1:{ids:['onion'],location:null},I2:{ids:['garlic'],location:null}},ledger:[],pending:[]});
test('atomic explicit addition',()=>{const s=state(),t=transition('Add onion and garlic to the pan.',s,'S1');assert.deepEqual(t.state.vessels.p.contents,['I1','I2']);assert.equal(s.vessels.p.contents.length,0);});
test('unknown ingredient abstains',()=>assert.equal(transition('Add onion and carrots to the pan.',state(),'S1').ops.length,0));
test('conditional abstains',()=>assert.equal(transition('If needed, add onion to the pan.',state(),'S1').ops.length,0));
test('heat follows prior contents',()=>{const s=transition('Add onion to the pan.',state(),'S1').state;const t=transition('Cook over low heat.',s,'S2');assert.equal(t.state.vessels.p.heat,'low');assert.equal(t.ops.length,2);});
test('explicit processing preserves location',()=>{const t=transition('Chop onion.',state(),'S1');assert.equal(t.ops.length,1);assert.equal(t.state.stock.I1.location,null);});
test('fixed evaluation',async()=>{const b=await run(JSON.parse(await readFile('fixtures/world-food-stage3113-snapshot.json','utf8')));const e=await evaluateOperations(b.after);assert.equal(e.expected,75);assert.ok(e.matched>=15);assert.equal(b.metrics.stage3122_integrity_errors,0);});
