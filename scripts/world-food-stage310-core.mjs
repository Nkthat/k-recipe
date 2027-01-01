import {benchmark as baseline} from './world-food-stage399-core.mjs';
import {identify} from './world-food-stage398-core.mjs';
import {performance} from 'node:perf_hooks';
// AI selects only independently grounded candidates; it cannot write ledger state.
export function candidates(r,s){
 const m=s.text.match(/^(Halve and pit|Cut|Slice|Chop|Dice|Halve|Pit|Beat|Whisk|Crush|Rinse|Wash) (?:the )?(.+?)(?: into .+| in (?:a|an|the) .+)?\.$/i);
 if(!m||/\b(?:or|if|some|half of|remaining|rest|except|with|until|without)\b/i.test(m[2]))return [];
 const ids=[];for(const part of m[2].split(/,\s*|\s+and\s+/i)){const names=identify(part);if(names.length!==1)return [];const rows=r.ingredients.filter(x=>x.ids.includes(names[0])&&x.relation.type==='ingredient'&&x.role!=='optional');if(rows.length!==1)return [];ids.push(rows[0].instance_id);}
 if(!ids.length||new Set(ids).size!==ids.length)return [];
 return [{id:'C1',operation:m[1].toLowerCase(),instances:ids,quote:s.text,line:s.line,step_id:s.step_id,source:r.source,scope:'preparation_observation'}];
}
export function validateSelection(value,options){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||!Object.hasOwn(value,'candidate_id'))return null;return options.find(c=>c.id===value.candidate_id)??null;}
export async function run(snapshot,{select=null}={}){const start=performance.now(),b=baseline(snapshot),baselineMs=performance.now()-start;let calls=0,accepted=0,rejected=0,errors=0,eligible=0;const t=performance.now();const after=[];for(const c of b.after){const recipes=[];for(const r of c.recipes){const observations=[];for(const s of r.steps){const options=candidates(r,s);if(!options.length)continue;eligible++;if(!select)continue;calls++;try{const chosen=validateSelection(await select({text:s.text,options}),options);if(chosen){accepted++;observations.push(chosen);}else rejected++;}catch{errors++;}}recipes.push({...r,stage310_observations:observations,structural_pass:false,meal_eligible:false});}after.push({...c,recipes});}return {baseline:b.metrics,metrics:{...b.metrics,eligible_steps:eligible,ai_calls:calls,accepted_observations:accepted,rejected_selections:rejected,ai_errors:errors},timing:{baseline_ms:baselineMs,additional_ms:performance.now()-t},after};}
