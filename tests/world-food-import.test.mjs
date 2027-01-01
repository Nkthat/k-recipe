import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBindings } from '../scripts/import-world-food.mjs';
const row=(id,title,country)=>({item:{value:`http://www.wikidata.org/entity/${id}`},itemLabel:{value:title},countryLabel:{value:country}});
test('deduplicates source IDs and merges countries',()=>{const r=normalizeBindings([row('Q1','料理','日本'),row('Q1','料理','中国'),row('Q1','料理','日本')]);assert.equal(r.length,1);assert.deepEqual(r[0].regions,['中国','日本']);});
test('rejects missing labels and invalid identifiers',()=>assert.deepEqual(normalizeBindings([row('Q1','Q1','日本'),row('bad','料理','日本'),{}]),[]));
test('normalizes names and records provenance without publishing',()=>{const [r]=normalizeBindings([row('Q2',' Ａ料理 ','Q3')]);assert.equal(r.title,'A料理');assert.equal(r.status,'pending');assert.equal(r.license,'CC0-1.0');assert.equal(r.source_url,'https://www.wikidata.org/wiki/Q2');assert.deepEqual(r.regions,[]);});
