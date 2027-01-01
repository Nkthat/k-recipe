import test from 'node:test';import assert from 'node:assert/strict';import {proof,validate,run} from '../scripts/world-food-stage3105-core.mjs';import {readFile} from 'node:fs/promises';
test('heat and vessel mentions',()=>{const p=proof('Put a large casserole on the stove on medium heat.');assert.deepEqual(p.map(x=>x.kind),['heat','vessel']);});
test('lid and heat',()=>assert.equal(proof('Cover and lower the heat.').length,2));
test('conditional abstention',()=>assert.deepEqual(proof('If needed, lower the heat.'),[]));
test('alternative abstention',()=>assert.deepEqual(proof('Cover the pot or remove the lid.'),[]));
test('reject forged quote',()=>assert.equal(validate({kind:'heat',operation:'set',quote:'high heat',offset:0},'Cover the pot.'),null));
test('exact evidence offsets',()=>{const t='Cover and lower the heat.';for(const p of proof(t))assert.equal(t.slice(p.offset,p.offset+p.quote.length),p.quote);});
test('legacy metrics preserved',async()=>{const s=JSON.parse(await readFile('world-food-stage3-v21/stage39721-offline/snapshot.json','utf8'));const r=await run(s,{generate:async()=>{throw Error('mock failure')}});assert.equal(r.metrics.integrated_targeted,16);assert.ok(r.metrics.stage3105_typed_mentions>0);assert.equal(r.metrics.stage3105_ai_gain,0);});
