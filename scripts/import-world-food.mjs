import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
export function normalizeBindings(bindings) {
  const rows = new Map();
  for (const b of bindings) {
    const id = /^https?:\/\/www\.wikidata\.org\/entity\/(Q[1-9]\d*)$/.exec(b.item?.value ?? '')?.[1];
    const title = b.itemLabel?.value?.normalize('NFKC').trim();
    if (!id || !title || title === id || title.length > 200) continue;
    const row = rows.get(id) ?? { source_id: id, title, source_url: `https://www.wikidata.org/wiki/${id}`, license: 'CC0-1.0', regions: [], status: 'pending' };
    const region = b.countryLabel?.value?.trim();
    if (region && !/^Q\d+$/.test(region) && !row.regions.includes(region)) row.regions.push(region);
    rows.set(id, row);
  }
  return [...rows.values()].map(r => ({...r, regions: r.regions.sort()}));
}
export async function main(args) {
  const limit = Number(args[0] ?? 100);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw Error('limit must be 1..1000');
  const query = `SELECT ?item ?itemLabel ?countryLabel WHERE { { SELECT DISTINCT ?item WHERE { ?item wdt:P31/wdt:P279* wd:Q746549 . } ORDER BY ?item LIMIT ${limit} } OPTIONAL { ?item wdt:P495 ?country } SERVICE wikibase:label { bd:serviceParam wikibase:language "ja,en". } }`;
  const response = await fetch('https://query.wikidata.org/sparql?'+new URLSearchParams({query,format:'json'}), {headers:{'User-Agent':'K-recipe catalog importer/1.0 (https://github.com/Nkthat/k-recipe)','Accept':'application/sparql-results+json'},signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw Error(`Wikidata HTTP ${response.status}`);
  const rows = normalizeBindings((await response.json()).results.bindings);
  if (!rows.length) throw Error('No valid records');
  await writeFile('world-food-preview.json', JSON.stringify(rows,null,2));
  console.log(`Preview: ${rows.length} pending records`);
  if (!args.includes('--apply')) return;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for your own Supabase project');
  for (let i=0;i<rows.length;i+=100) {
    const result = await fetch(`${new URL(url).origin}/rest/v1/world_food_candidates?on_conflict=source_id`, {method:'POST',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify(rows.slice(i,i+100)),signal:AbortSignal.timeout(30000)});
    if (!result.ok) throw Error(`Database HTTP ${result.status}; earlier batches may have succeeded`);
  }
  console.log('Import completed; existing candidates preserved');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
