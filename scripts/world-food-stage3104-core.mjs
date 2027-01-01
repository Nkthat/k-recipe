import {run as previous,proof,validate} from './world-food-stage3103-core.mjs';
export async function run(snapshot,{generate}={}) {
 const start=performance.now(), b=await previous(snapshot); let calls=0,errors=0,accepted=0,stopped=false,aiMs=0; const diagnostics=[];
 for(const c of b.after) for(const r of c.recipes) for(const e of r.integrated_events){
  if(e.instances.length) continue;
  const text=e.evidence.text, context={text,ingredients:r.ingredients.map(({instance_id,ids,role})=>({instance_id,ids,role}))};
  const entry={recipe:c.id,step:e.evidence.step_id,text};
  if(!generate||stopped){diagnostics.push({...entry,code:stopped?'auth_stopped':'unresolved'});continue;}
  calls++;const t=performance.now();try{
   const candidate=await generate(context);const valid=validate(candidate,text,r.ingredients);
   if(valid){e.instances=valid.instances;e.stage3104={...valid,scope:'explicit_target_only'};accepted++;}
   else diagnostics.push({...entry,code:candidate===null?'abstained':'proof_unsupported'});
  }catch(err){errors++;diagnostics.push({...entry,code:err.code??'generation_error',status:err.status??null});if([401,403].includes(err.status))stopped=true;}finally{aiMs+=performance.now()-t;}
 }
 return {...b,metrics:{...b.metrics,integrated_targeted:b.metrics.integrated_targeted+accepted,stage3104_calls:calls,stage3104_errors:errors,stage3104_accepted:accepted,stage3104_preserved:b.metrics.integrated_targeted,ai_unique_gain:accepted},stage3104_diagnostics:diagnostics,timing:{total_ms:performance.now()-start,ai_ms:aiMs}};
}
