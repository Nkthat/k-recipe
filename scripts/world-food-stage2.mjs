import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { normalizeBindings } from './import-world-food.mjs';
const origin = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).origin : '';
export async function request(url, options={}, fetcher=fetch, sleep=ms=>new Promise(r=>setTimeout(r,ms))) {
  for(let i=0;i<4;i++) {
    let response;
    try { response=await fetcher(url,{...options,signal:AbortSignal.timeout(60000)}); }
    catch { if(i===3) throw Error('Network request failed'); }
    if(response?.ok) return response;
    if(response && ![429,500,502,503,504].includes(response.status)) throw Error(`HTTP ${response.status}`);
    if(i===3) throw Error(`HTTP ${response?.status ?? 'network failure'}`);
    const header=response?.headers.get('retry-after');
    const delay=header ? (/^\d+$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now()) : 0;
    await sleep(Math.max(1000*2**i,Number.isFinite(delay)?delay:0));
  }
}
export function validate(rows) {
  if(!Array.isArray(rows)||!rows.length) throw Error('Expected nonempty array');
  const seen=new Set();
  return rows.map(r=>{
    if(!r || !/^Q[1-9]\d*$/.test(r.source_id) || seen.has(r.source_id) || typeof r.title!=='string' || !r.title.trim() || r.title.length>200 || r.source_url!==`https://www.wikidata.org/wiki/${r.source_id}` || r.license!=='CC0-1.0' || r.status!=='pending' || !Array.isArray(r.regions) || r.regions.some(x=>typeof x!=='string'||!x.trim())) throw Error('Invalid or duplicate candidate');
    seen.add(r.source_id);
    const ingredient_labels=r.ingredient_labels??[];
    if(!Array.isArray(ingredient_labels)||ingredient_labels.some(x=>typeof x!=='string'||!x.trim())) throw Error('Invalid ingredients');
    return {source_id:r.source_id,title:r.title,source_url:r.source_url,license:r.license,status:'pending',regions:r.regions,ingredient_labels};
  });
}
export async function collect(target, run, pause=()=>new Promise(r=>setTimeout(r,1000))) {
  if(!Number.isInteger(target)||target<1||target>1000) throw Error('Target must be 1..1000');
  const rows=new Map(); let offset=0; let scanned=0;
  while(rows.size<target && offset<10000) {
    const ids=await run(`SELECT DISTINCT ?item WHERE { ?item wdt:P31/wdt:P279* wd:Q746549 . } ORDER BY ?item LIMIT 100 OFFSET ${offset}`);
    if(!ids.length) break;
    const values=[...new Set(ids.map(b=>/^https?:\/\/www\.wikidata\.org\/entity\/(Q[1-9]\d*)$/.exec(b.item?.value??'')?.[1]).filter(Boolean))];
    if(!values.length) throw Error('No valid page IDs');
    await pause();
    const bindings=await run(`SELECT ?item ?itemLabel ?countryLabel ?ingredientLabel WHERE { VALUES ?item { ${values.map(x=>'wd:'+x).join(' ')} } OPTIONAL { ?item wdt:P495 ?country } OPTIONAL { ?item wdt:P527 ?ingredient } SERVICE wikibase:label { bd:serviceParam wikibase:language "ja,en". } }`);
    scanned+=values.length;
    const ingredients=new Map();
    for(const b of bindings){const v=b.ingredientLabel?.value; if(v&&!/^Q\d+$/.test(v)){const s=ingredients.get(b.item.value)??new Set();s.add(v);ingredients.set(b.item.value,s);}}
    for(const r of normalizeBindings(bindings)) if(!rows.has(r.source_id)) rows.set(r.source_id,{...r,ingredient_labels:[...(ingredients.get('http://www.wikidata.org/entity/'+r.source_id)??ingredients.get('https://www.wikidata.org/entity/'+r.source_id)??[])]});
    offset+=100; if(ids.length<100) break; await pause();
  }
  return {rows:[...rows.values()].slice(0,target),scanned};
}
export async function upload(rows, send) {
  const valid=validate(rows); let inserted=0;
  for(let i=0;i<valid.length;i+=100){const batch=valid.slice(i,i+100); const result=await send(batch); if(!Array.isArray(result)||result.length>batch.length) throw Error('Unexpected DB response'); inserted+=result.length;}
  return {submitted:valid.length,inserted,duplicates:valid.length-inserted};
}
async function main([mode,arg,file]) {
  if(mode==='collect') {
    const run=async query=>(await (await request('https://query.wikidata.org/sparql?'+new URLSearchParams({query,format:'json'}),{headers:{'User-Agent':'K-recipe catalog importer/2.0 (https://github.com/Nkthat/k-recipe)','Accept':'application/sparql-results+json'}})).json()).results.bindings;
    const {rows,scanned}=await collect(Number(arg??1000),run); validate(rows); await writeFile(file??'world-food-stage2-preview.json',JSON.stringify(rows,null,2),'utf8'); console.log({scanned,accepted:rows.length,target:Number(arg??1000)}); return;
  }
  if(!['validate','apply'].includes(mode)||!arg) throw Error('Usage: collect [target] [file] | validate file | apply file');
  const rows=validate(JSON.parse(await readFile(arg,'utf8'))); if(mode==='validate'){console.log(`Validated ${rows.length} pending candidates`);return;}
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(process.env.SUPABASE_URL!==origin||!key) throw Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for your own Supabase project');
  console.log(await upload(rows,async batch=>(await (await request(origin+'/rest/v1/world_food_candidates?on_conflict=source_id&select=source_id',{method:'POST',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(batch)})).json())));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
