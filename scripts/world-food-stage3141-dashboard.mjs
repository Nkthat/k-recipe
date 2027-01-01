import fs from 'node:fs/promises';
const data={};for(const mode of ['offline','mock',...(process.argv.includes('--live')?['live']:[])]){const dir='stage3141-review/'+mode;const manifest=JSON.parse(await fs.readFile(dir+'/manifest.json','utf8'));const raw=JSON.parse(await fs.readFile(dir+'/results.json','utf8'));const recipes=raw.flatMap(g=>g.recipes.map(r=>({id:g.id,source:r.source,steps:r.stage314.steps.map(s=>({...s,gold:manifest.evaluation.details.find(x=>x.recipe===g.id&&x.step===s.step)??null}))})));data[mode]={manifest,recipes};}
const template=await fs.readFile('stage3141-web/template.html','utf8');
await fs.writeFile('stage3141-web/index.html',template.replace('__REPORT_DATA__',()=>JSON.stringify(data).replaceAll('<','\\u003c')));
console.log('Dashboard: stage3141-web/index.html');
