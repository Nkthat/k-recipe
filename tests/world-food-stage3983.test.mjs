import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {descendant,clauses,purpose,quantityMatch,canonical,validate,analyzeRecipe} from '../scripts/world-food-stage3983-core.mjs';
const f=JSON.parse(readFileSync(new URL('./fixtures/world-food-stage3983.json',import.meta.url)));
test('parent',()=>{assert(descendant('jalapeno','chili'));assert(!descendant('chili','jalapeno'));});
test('clauses',()=>assert.equal(clauses(f.clauses).length,2));
test('purpose',()=>assert.equal(purpose(f.purpose),'soak'));
test('quantity',()=>assert(quantityMatch(f.quantity,{quantity:{valid:true,unit:'cup',min:3,max:3}})));
test('canonical',()=>assert.deepEqual(canonical({ids:['old'],leaves:[{id:'new'}],relation:{type:'ingredient'}}).ids,['new']));
test('validation',()=>assert.deepEqual(validate([],[{}]),['missing_evidence']));
test('review only',()=>{const r=analyzeRecipe({ingredients:[],steps:[{line:1,text:f.clauses,refs:[{id:'water',candidates:[]}]}]});assert.equal(r.meal_eligible,false);assert.equal(r.events[0].status,'review');});
