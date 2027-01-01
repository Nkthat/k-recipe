import {run as previous,propose as portion,apply as applyPortion,audit} from './world-food-stage3111-core.mjs';
import {initial} from './world-food-stage31081-core.mjs';
import {advance311} from './world-food-stage311-core.mjs';
export {audit};
const unique=a=>a.length===1?a[0]:null;
const name=x=>x.toLowerCase().replaceAll(' ','_');
export function candidates(text,s){
 if(/\b(if|unless|optionally|or|skip)\b/i.test(text))return [];
 const m=/^Crush the ([a-z ]+) and saut(?:é|e) in the ([a-z ]+) until ([a-z ]+)(?:, about [\d–-]+ minutes)?\.$/i.exec(text);
 if(!m)return [];
 const target=unique(Object.keys(s.stock).filter(k=>{const i=s.stock[k];return !i.optional&&!i.location&&!i.parts&&!i.portions&&i.ids.length===1&&i.ids[0]===name(m[1]);}));
 if(!target)return [];
 return Object.entries(s.vessels).filter(([id,v])=>v.kind==='pan'&&v.contents.some(k=>s.stock[k]?.ids.includes(name(m[2])))).map(([destination])=>({operation:'crush_saute',target,destination,quote:text,offset:0,condition:m[3]}));
}
export function applyCandidate(text,state,step,c){const options=candidates(text,state);if(!c||options.length!==1||!options.some(p=>Object.keys(p).every(k=>p[k]===c[k])))return {state,ops:[],reason:'semantic_proof_required'};
 const s=structuredClone(state),p=options[0],i=s.stock[p.target];i.location=p.destination;i.processing='saute_instruction';s.active=p.destination;s.vessels[p.destination].contents.push(p.target);if(s.mixtures[p.destination])s.mixtures[p.destination].members.push(p.target);
 const ops=[{operation:'crush',target:p.target,step,quote:text.slice(0,text.indexOf(' and ')),offset:0,value:{condition_status:'instruction_only'}},{...p,operation:'saute',step,value:{destination:p.destination,condition:p.condition,condition_status:'instruction_only'}}];s.ledger.push(...structuredClone(ops));return audit(s).length?{state,ops:[],reason:'state_integrity'}:{state:s,ops};}
export async function replay(ingredients,steps,{generateOperation}={}){let s=initial(ingredients),calls=0,accepted=0,errors=0;const diagnostics=[];for(const i of ingredients)s.stock[i.instance_id].approximate=!!i.quantity?.approximate;
 for(const step of steps){const text=step.text,id=step.step_id,p=portion(text,s),options=candidates(text,s);let t;
 if(p)t=applyPortion(text,s,id,p);
 else if(options.length===1){const expected=options[0]; // Deterministic proof is sufficient; AI cannot override it.
 t=applyCandidate(text,s,id,expected);
 if(generateOperation){calls++;try{const c=await generateOperation({text,step:id,previous:steps.slice(Math.max(0,steps.indexOf(step)-3),steps.indexOf(step)).map(x=>x.text),state:structuredClone(s)});const a=applyCandidate(text,s,id,c);accepted+=Number(a.ops.length>0);diagnostics.push({step:id,status:a.ops.length?'corroborated':'rejected',reason:a.reason??null});}catch(e){errors++;diagnostics.push({step:id,status:'error',reason:e.code??'generation_error'});}}
 }else t=advance311(text,s,id);
 if(!t.ops.length&&t.state===s||audit(t.state).length){t={state:structuredClone(s),ops:[]};t.state.pending.push({step:id,text,reason:'unverified_or_rollback'});}s=t.state;
 }return {state:s,calls,accepted,errors,diagnostics};}
export async function run(snapshot,{generate,generateOperation}={}){const b=await previous(snapshot,{generate});let operations=0,steps=0,integrity=0,calls=0,accepted=0,errors=0;for(const r of b.after.flatMap(g=>g.recipes)){const t=await replay(r.ingredients,r.steps,{generateOperation});r.stage3112_state=t.state;r.stage3112_diagnostics=t.diagnostics;operations+=t.state.ledger.length;steps+=new Set(t.state.ledger.map(e=>e.step)).size;integrity+=audit(t.state).length;calls+=t.calls;accepted+=t.accepted;errors+=t.errors;}return {...b,metrics:{...b.metrics,stage3112_operations:operations,stage3112_partial_steps:steps,stage3112_integrity_errors:integrity,stage3112_operation_calls:calls,stage3112_corroborated:accepted,stage3112_errors:errors,stage3112_ai_state_updates:0}};}
export {mock} from './world-food-stage3111-core.mjs';
