import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import runner from '../scripts/run-tests-stage39721.cjs';
const script=resolve('scripts/run-tests-stage39721.cjs');
function fixture(fn){const root=mkdtempSync(join(tmpdir(),'runner-test-'));try{mkdirSync(join(root,'tests','nested'),{recursive:true});mkdirSync(join(root,'review'));fn(root);}finally{rmSync(root,{recursive:true,force:true});}}
test('only test files under tests, including nested files',()=>fixture(root=>{for(const f of ['tests/a.test.mjs','tests/nested/b.test.cjs','tests/a.test.mjs.txt','review/a.test.mjs'])writeFileSync(join(root,f),'');assert.deepEqual(runner.discoverTests(join(root,'tests')),[join(root,'tests/a.test.mjs'),join(root,'tests/nested/b.test.cjs')].sort());}));
test('empty discovery',()=>fixture(root=>assert.deepEqual(runner.discoverTests(join(root,'tests')),[])));
test('empty suite fails before compilation',()=>fixture(root=>{const r=spawnSync(process.execPath,[script],{cwd:root,encoding:'utf8'});assert.notEqual(r.status,0);assert.match(r.stderr,/No tests found/);}));
function integration(root,failCompile=false,failTest=false){const compiler=join(root,'node_modules/typescript/bin');mkdirSync(compiler,{recursive:true});writeFileSync(join(compiler,'tsc'),`const fs=require('node:fs');const a=process.argv;const out=a[a.indexOf('--outDir')+1];fs.writeFileSync('compile-dir.txt',out);fs.writeFileSync(require('node:path').join(out,'marker'),'compiled');process.exit(${failCompile?7:0});`);writeFileSync(join(root,'tests/a.test.cjs'),`const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');test('environment',()=>{assert.equal(fs.readFileSync(require('node:path').join(process.env.K_RECIPE_TEST_BUILD_DIR,'marker'),'utf8'),'compiled');assert.equal(process.env.NODE_PATH,require('node:path').resolve('node_modules'));fs.writeFileSync('test-ran.txt','yes');assert.equal(${failTest},false);});`);writeFileSync(join(root,'review/duplicate.test.cjs'),'throw Error("duplicate executed")');const r=spawnSync(process.execPath,[script],{cwd:root,encoding:'utf8'});const out=readFileSync(join(root,'compile-dir.txt'),'utf8');assert.throws(()=>readFileSync(join(out,'marker')));return r;}
test('compile then run with original environment and exclude review',()=>fixture(root=>{const r=integration(root);assert.equal(r.status,0,r.stdout+r.stderr);assert.equal(readFileSync(join(root,'test-ran.txt'),'utf8'),'yes');}));
test('compile failure propagates and prevents tests',()=>fixture(root=>{assert.equal(integration(root,true).status,7);assert.throws(()=>readFileSync(join(root,'test-ran.txt')));}));
test('test failure propagates and temporary build is removed',()=>fixture(root=>assert.equal(integration(root,false,true).status,1)));
