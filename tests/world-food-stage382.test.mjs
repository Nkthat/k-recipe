import test from 'node:test';import assert from 'node:assert/strict';
import {uniqueOptions,select,coverage,reconcile,assembleSafe} from '../scripts/world-food-stage382-core.mjs';
const e=[{id:'E1',text:'cheese and potatoes'},{id:'E2',text:'cheese optional'},{id:'E3',text:'haricots blancs'}];
test('unique IDs retain evidence',()=>{const o=uniqueOptions(e);assert.equal(o.filter(x=>x.id==='cheese').length,1);assert.equal(o.find(x=>x.id==='cheese').evidence.length,2);assert.ok(o.some(x=>x.id==='beans'));});
test('selection uses exact evidence',()=>{const o=uniqueOptions(e),ref=o.findIndex(x=>x.id==='cheese');assert.throws(()=>select([{ref,usage:'core',evidence_id:'E3'}],o,e),/invalid evidence/);assert.throws(()=>select([{ref,usage:'core',evidence_id:'E2'}],o,e),/optional/);assert.equal(select([{ref,usage:'core',evidence_id:'E1'}],o,e)[0].all_evidence_ids.length,2);});
test('duplicate ID rejected',()=>{const o=uniqueOptions(e),s={ref:0,usage:'core',evidence_id:'E1'};assert.throws(()=>select([s,s],o,e),/duplicate/);});
test('missing dough held',()=>assert.throws(()=>coverage([{mode:'required',ids:['meat']}],[{text:'phyllo and meat'}]),/dough/));
test('unconfirmed beverage becomes unknown',()=>assert.equal(reconcile({type:'dish',food:'beverage',role:'main',evidence_id:'E1'},e).food,'unknown'));
test('individual meat safety rejects shared claim',()=>{const g=[{mode:'required',ids:['beef']},{mode:'required',ids:['pork']}];const plan={ingredients:[{id:'beef',amount:100,unit:'g'},{id:'pork',amount:100,unit:'g'}],steps:[{ids:['beef','pork'],text:'牛肉と豚肉を中心温度75℃で1分以上加熱する',evidence_id:'E1'},{ids:['beef'],text:'牛肉を切る',evidence_id:'E1'},{ids:['pork'],text:'豚肉を盛る',evidence_id:'E1'}]};assert.throws(()=>assembleSafe(g,plan,e),/individual meat safety/);});
