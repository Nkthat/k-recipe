import {run as previous} from './world-food-stage3105-core.mjs';
// Conservative shadow ledger: only explicitly established vessel identities are mutated.
export function transition(text,state,step){
 const next=structuredClone(state), events=[];
 if(/\b(if|or|optionally|depending|when)\b/i.test(text))return {state:next,events};
 const emit=(operation,m,value)=>{events.push({operation,target:next.active,quote:m[0],offset:m.index,step,value});};
 const open=/^Put a (?:large |small )?(casserole|pot|pan|frying pan) on the stove\b/i.exec(text);
 if(open){next.active=`${step}:${open[1].toLowerCase()}`;next.vessels[next.active]={kind:open[1].toLowerCase(),heat:null,lid:null};emit('place',open,'stove');}
 if(!next.active)return {state:next,events};
 const v=next.vessels[next.active];
 // Any intervening mention of another vessel invalidates the active context.
 const mentions=[...text.matchAll(/\b(casserole|frying pan|saucepan|bowl|skillet|pot|pan|oven|blender|processor)\b/gi)];
 if(mentions.some(m=>m[1].toLowerCase()!==v.kind)){next.active=null;return {state:next,events:[]};}
 const rules=[['heat_set',/\b(?:on|over) (?:the stove on )?(low-medium|medium-high|medium|low|high) heat\b/gi],['heat_lower',/\blower the heat\b/gi],['heat_raise',/\braise the heat(?: a little)?\b/gi],['lid_close',/^(?:Cover the (?:casserole|pot|pan)|Cover(?= and lower the heat))/gi],['lid_open',/^Remove the lid\b/gi]];
 const matches=rules.flatMap(([op,re])=>[...text.matchAll(re)].map(m=>({op,m}))).sort((a,b)=>a.m.index-b.m.index);
 for(const {op,m} of matches){let value;if(op==='heat_set')value=v.heat=m[1].toLowerCase();else if(op==='heat_lower'||op==='heat_raise')value=v.heat=op==='heat_lower'?'lowered_unspecified':'raised_unspecified';else value=v.lid=op==='lid_close'?'closed':'open';emit(op,m,value);}
 return {state:next,events};
}
export function checkCandidate(c,text,ingredients){if(!c||!Array.isArray(c.instances)||!c.instances.length)return 'missing_targets';if(new Set(c.instances).size!==c.instances.length)return 'duplicate_targets';if(!c.instances.every(id=>ingredients.some(i=>i.instance_id===id)))return 'unknown_target';if(typeof c.quote!=='string'||!c.quote.trim()||!text.includes(c.quote))return 'missing_evidence';return 'semantic_proof_required';}
export async function run(snapshot,{generate}={}){const start=performance.now(),b=await previous(snapshot);let applied=0,operations=0,calls=0,errors=0;const diagnostics=[];for(const c of b.after)for(const r of c.recipes){let state={active:null,vessels:{}};const ledger=[];for(const s of r.steps){const t=transition(s.text,state,s.step_id);state=t.state;ledger.push(...t.events);const unresolved=r.integrated_events.filter(e=>e.evidence.step_id===s.step_id&&!e.instances.length);if(t.events.length&&unresolved.length)applied+=unresolved.length;operations+=t.events.length;for(const e of unresolved){if(!generate)continue;calls++;try{const candidate=await generate({text:e.evidence.text,ingredients:r.ingredients.map(({instance_id,ids,role})=>({instance_id,ids,role}))});diagnostics.push({recipe:c.id,step:s.step_id,code:checkCandidate(candidate,e.evidence.text,r.ingredients)});}catch(err){errors++;diagnostics.push({recipe:c.id,step:s.step_id,code:'generation_error'});if([401,403].includes(err.status))generate=undefined;}}}r.stage3106_vessel_ledger=ledger;r.stage3106_vessel_state=state;}return {...b,metrics:{...b.metrics,stage3106_shadow_events:applied,stage3106_transitions:operations,stage3106_calls:calls,stage3106_errors:errors,stage3106_ai_gain:0},stage3106_diagnostics:diagnostics,timing:{total_ms:performance.now()-start}};}
