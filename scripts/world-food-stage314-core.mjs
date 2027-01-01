// Independent sequential instruction-state engine. No legacy state or gold input.
const clone=structuredClone;
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const aliases={oil:['olive oil','vegetable oil'],stock:['broth','chicken broth'],bulgur:['wheat'],bell_pepper:['bell peppers','green pepper','green peppers','red pepper','red peppers','peppers'],chickpea:['chickpeas'],potato:['potatoes'],tomato:['tomatoes'],egg:['eggs'],olive:['olives'],bean_sprout:['bean sprouts'],pine_nut:['pine nuts'],herbs:['herbes de provence'],coriander:['cilantro'],chili:['chiles','chillies'],lemon:['lemon juice'],lime:['lime juice'],parmesan:['cheese'],pecorino:['cheese'],aromatics:['onions','onion','shallot','scallion','garlic'],meat:['meats','meat(s)']};
const vegetables=new Set(['vegetables','onion','bell_pepper','eggplant','zucchini','tomato','cucumber','pea','bean_sprout','bok_choy','kidney_bean','mushroom','carrot','corn','parsley','aromatics','cabbage']);
const dry=new Set(['flour','baking_powder','salt','sugar','baking_soda']);
const liquids=new Set(['water','oil','stock','wine','milk','buttermilk','vinegar','lemon','lime']);
const rules=[
 ['lid_open',/\bremove (?:the )?lid\b/gi],['lid_close',/\bcover\b(?!\s+(?:with|the wheat|the rice|the bottom))/gi],
 ['heat_lower',/\blower (?:the )?heat\b/gi],['heat_raise',/\braise (?:the )?heat\b/gi],['heat_set',/\b(?:low-medium|medium-high|medium-low|low|medium|high) heat\b|\bheat to about \d+[^,;.]*|\bpreheat[^,;.]+/gi],
 ['place',/\b(?:put|place)\s+(?:a|an|the)\s+(?:large |small |medium )?(?:casserole|pan|pot|skillet|saucepan)\s+on\b/gi],
 ['add',/\b(?:add(?:ing)?|stir in|fold into|drop)\b/gi],['transfer',/\b(?:pour|scoop|place|put)\b/gi],
 ['drain',/\b(?:drain|pour out|squeeze (?:it )?dry)\b/gi],['strain',/\bstrain\b/gi],['reserve',/\b(?:reserve|be reserved|set aside)\b/gi],
 ['rinse',/\b(?:rinse|wash)\b/gi],['dry',/\bdry\b/gi],['chop',/\b(?:chop|cut|slice|cube|shred|quarter|tear)\b/gi],['dice',/\bdice\b/gi],
 ['remove',/\b(?:remove|discard|peel|seed|pit|core)\b/gi],['mix',/\b(?:mix|combine|blend|fold|toss)\b/gi],['stir',/\bstir(?:ring)?\b/gi],
 ['heat',/\bheat\b/gi],['cook',/\b(?:cook|cooking|blanch|boil|bring to a boil)\b/gi],['simmer',/\bsimmer\b/gi],['fry',/\b(?:fry|sauté|saut[eé])(?=\W|$)/gi],
 ['baste',/\bbast(?:e|ing)\b/gi],['lift',/\blift(?:ing)?\b/gi],['rest',/\b(?:cover(?= the wheat in)|allow to sit|let stand|leave to soak|soak|rest(?! of))\b/gi],
 ['brown',/\bbrown\b/gi],['dissolve',/\bdissolve\b/gi],['season',/\bseason\b/gi],['beat',/\b(?:beat|whip)\b/gi],['shape',/\bshape\b/gi],['mash',/\b(?:mash|purée|puree|crush)\b/gi],['cool',/\b(?:cool|refrigerate|chill)\b/gi],['flip',/\bflip\b/gi],['separate',/\bseparate\b/gi],['serve',/\bserve\b/gi]
];
const vesselRe=/\b(?:frying pan|non-stick pan|saucepan|casserole|skillet|mixing bowl|bowl|pot|pan|blender|food processor|mortar and pestle|oven)\b/gi;
const kind=s=>s==='saucepan'?'saucepan':s.includes('pan')||s==='skillet'?'pan':s.includes('bowl')?'bowl':s;
const unique=a=>[...new Set(a)];
const norm=s=>s.toLowerCase().replaceAll('_',' ');
function init(recipe){const stock={};for(const i of recipe.ingredients){for(const id of unique(i.ids)){const key=i.instance_id+':'+id;stock[key]={id,source:i.instance_id,raw:i.text,group:i.group??'',quantity:clone(i.leaves?.find(l=>l.id===id)?.quantity??(i.ids.length===1?i.quantity:null)??null),alternative:i.relation?.type==='one_of',optional:/optional/i.test(i.group??'')||i.leaves?.some(l=>l.id===id&&l.optional)===true,location:null,processing:[],allocations:[]};}}return {stock,vessels:{},active:null,focus:[],ledger:[],pending:[],branches:[],mixtures:{}};}
function makeVessel(s,k,force=false){if(!force){const a=Object.keys(s.vessels).filter(id=>s.vessels[id].kind===k);if(a.length===1)return a[0];if(a.includes(s.active))return s.active;}const id='V'+(Object.keys(s.vessels).length+1);s.vessels[id]={kind:k,contents:[],heat:null,lid:null,history:[]};return id;}
function contents(s,v=s.active){return s.vessels[v]?.contents??[];}
function move(s,ids,v){for(const id of ids){const i=s.stock[id];if(i.location&&s.vessels[i.location])s.vessels[i.location].contents=s.vessels[i.location].contents.filter(x=>x!==id);i.location=v;if(v&&!s.vessels[v].contents.includes(id))s.vessels[v].contents.push(id);}}
function references(text,s){const hits=[];for(const [key,i] of Object.entries(s.stock)){const n=norm(i.id);for(const alias of unique([n,n+'s',...(aliases[i.id]??[])])){for(const m of text.matchAll(new RegExp('(?<![a-z])'+esc(alias)+'(?![a-z])','gi')))hits.push({key,start:m.index,end:m.index+m[0].length});}}
 const selected=hits.filter(h=>!hits.some(x=>x.start<=h.start&&x.end>=h.end&&x.end-x.start>h.end-h.start));const ambiguous=[];const ids=[];for(const h of selected){const same=unique(selected.filter(x=>x.start===h.start&&x.end===h.end).map(x=>x.key));if(same.length>1){const focused=same.filter(x=>s.focus.includes(x));const mention=text.slice(h.start,h.end).toLowerCase();const exactRaw=same.filter(x=>s.stock[x].raw.trim().toLowerCase()===mention);const single=same.filter(x=>!/\b(?:and|or)\b/i.test(s.stock[x].raw));const available=same.filter(x=>!s.stock[x].location);const exact=focused.length===1?focused:exactRaw.length===1?exactRaw:single.length===1?single:available.length===1?available:[];if(exact.length)ids.push(...exact);else ambiguous.push(...same);}else ids.push(h.key);}
 let result=unique(ids);if(/\b(?:all |other |rest of the )?vegetables\b/i.test(text))result=unique([...result,...Object.keys(s.stock).filter(k=>vegetables.has(s.stock[k].id))]);if(/\bdry ingredients\b/i.test(text))result=unique([...result,...Object.keys(s.stock).filter(k=>dry.has(s.stock[k].id))]);if(/\bother ingredients\b/i.test(text))result=unique([...result,...Object.keys(s.stock).filter(k=>!s.stock[k].location&&!s.focus.includes(k))]);
 const excluded=text.match(/\bexcept\s+(.+)/i);if(excluded){const ex=references(excluded[1],s).ids;result=result.filter(x=>!ex.includes(x)&&!(/onions?/i.test(excluded[1])&&s.stock[x].id==='aromatics'));}
 return {ids:result,ambiguous:unique(ambiguous).filter(x=>!result.includes(x))};}
function locate(text,s){const matches=[...text.matchAll(vesselRe)];if(!matches.length)return null;const m=matches.at(-1);const k=kind(m[0].toLowerCase());const existing=Object.keys(s.vessels).filter(v=>s.vessels[v].kind===k);if(/\b(?:first|original)\b/i.test(text)&&existing.length)return existing[0];return makeVessel(s,k,/\b(?:separate|another|second)\b/i.test(text));}
function candidates(text){const all=[];for(const [operation,re] of rules)for(const m of text.matchAll(re)){const start=m.index,end=start+m[0].length,before=text.slice(0,start),after=text.slice(end);if(/\b(?:until|do not|don't|to prevent|to avoid|not to|be careful not to|without)\b[^,;]*$/i.test(before)&&!['baste','lift'].includes(operation))continue;if(operation==='brown'&&/\b(?:until|not|light)\s*$/i.test(before))continue;if(operation==='transfer'&&/^(?:put|place)$/i.test(m[0])&&/^\s+over\s+(?:low-medium|medium-high|medium-low|low|medium|high) heat\b/i.test(after))continue;if(operation==='separate'&&/^\s+(?:bowl|pan|pot|container)\b/i.test(after))continue;if(operation==='dry'&&/^(?: ingredients| and crunchy)/i.test(after))continue;if(operation==='cover'&&/\bto\s*$/i.test(before))continue;if(operation==='lid_close'&&(/\b(?:to|enough to|just)\s*$/i.test(before)||/^(?:\s+the (?:rice|vegetables|bottom)|\s+with water)/i.test(after)))continue;if(operation==='heat'&&(/\b(?:on|over|low|medium|high|lower the|raise the)\s*$/i.test(before)||/^\s+(?:a little|until)/i.test(after)&&start>0))continue;if(operation==='reserve'&&/^reserved$/i.test(m[0]))continue;if(operation==='add'&&/^ing$/i.test(m[0].slice(3))&&/\bif\s*$/i.test(before))continue;
if(operation==='add'&&/\bto\s*$/i.test(before)&&/^\s+later\b/i.test(after))continue;
if(operation==='heat_set'&&/\bheat\s+\d+(?:\.\d+)?\s*(?:tbsp|tablespoons?|tsp|teaspoons?|cups?|g|ml)\b[^,;]*\b(?:on|over)\s*$/i.test(before))continue;
if(operation==='chop'&&/\bor use\b[^,;]*\band\s*$/i.test(before)&&/\b(?:mix|combine|blend|fold|toss)\b/i.test(before))continue;
 all.push({operation,start,end,verb:m[0]});}
 const filtered=all.filter(a=>!all.some(b=>b!==a&&b.start<=a.start&&b.end>=a.end&&(b.end-b.start>a.end-a.start||b.end===a.end&&b.start===a.start&&all.indexOf(b)<all.indexOf(a))));return filtered.sort((a,b)=>a.start-b.start||a.end-b.end).map((a,i,arr)=>({...a,quote:text.slice(a.start,arr[i+1]?.start??text.length).trimEnd(),clause:text.slice(a.end,arr[i+1]?.start??text.length)}));}
function audit(s){const errors=[];for(const [k,v] of Object.entries(s.vessels)){if(new Set(v.contents).size!==v.contents.length)errors.push('duplicate:'+k);for(const id of v.contents)if(s.stock[id]?.location!==k)errors.push('membership:'+id);}for(const [id,i] of Object.entries(s.stock)){if(i.location&&!s.vessels[i.location]?.contents.includes(id))errors.push('location:'+id);for(const p of i.allocations)if(!s.vessels[p.destination]||!p.evidence||p.amount!==null&&!(p.amount>0))errors.push('allocation:'+id);}for(const [v,m] of Object.entries(s.mixtures))if(!s.vessels[v]||m.members.some(id=>!contents(s,v).includes(id)))errors.push('mixture:'+v);return errors;}
export {audit, candidates, references};
function refresh(s){for(const v of Object.keys(s.mixtures)){s.mixtures[v].members=[...contents(s,v)];if(!s.mixtures[v].members.length)delete s.mixtures[v];}}
function execute(s,c,text,step,override=null){let op=c.operation;const local=c.clause;const refText=op==='remove'?local.replace(/\bfrom\b[\s\S]*$/i,''):local;const ref=references(refText,s);let ids=override??ref.ids;
 if(op==='add'&&!ids.length&&/\bwater\b/i.test(local)&&!Object.values(s.stock).some(i=>i.id==='water')){const key='implicit:water';s.stock[key]={id:'water',source:'implicit',raw:'water (implicit, from instruction)',group:'',quantity:null,alternative:false,optional:false,location:null,processing:[],allocations:[]};ids=[key];}const prev=[...s.focus];const activeBefore=s.active;const named=locate(c.verb+' '+local,s);const prefix=text.slice(0,c.start);const preV=c.start>0&&/^(?:In|Using)\b/i.test(text)&&!candidates(prefix).length?locate(prefix,s):null;let dest=named??preV??s.active;
 const condition=/\b(?:if|optionally|as needed|if needed|if desired)\b/i.test(c.quote)||/^\s*if\b/i.test(text);
 const contextual=/\b(?:mixture|batter|soup|balls|them|it|these|slices|whites|yolks|edges|skins|stems)\b/i.test(local)||!local.trim().replace(/^[,;.]|\b(?:well|thoroughly|finely|gently|slowly|until|and|before|for|over|on)\b.*/gi,'').trim();
 if(/^(heat_set|lid_close|lid_open|heat_lower|heat_raise|place)$/.test(op)){if(!dest){if(op==='heat_set'&&/preheat/i.test(c.verb))dest=makeVessel(s,'oven');else return null;}s.active=dest;const v=s.vessels[dest];if(op==='lid_close'||op==='lid_open')v.lid=op==='lid_close'?'closed':'open';else if(op==='heat_set'||op==='heat_lower'||op==='heat_raise')v.heat=op==='heat_set'?c.verb:op==='heat_lower'?'lower than previous':'higher than previous';v.history.push({operation:op,step,evidence:c.quote});ids=contents(s,dest);}
 else{
 // Resolve destination and source operands separately for transfers/additions.
 if(op==='add'||op==='transfer'||op==='mix'||op==='dissolve'){
 const split=local.match(/^(.*?)\s+(?:to|into|with|in)\s+(.+)$/i);
 if(split){const src=references(split[1],s).ids, dst=references(split[2],s).ids;if(src.length)ids=src;if(dst.length){const locations=unique(dst.map(k=>s.stock[k].location).filter(Boolean));if(locations.length===1)dest=locations[0];if(!dest)dest=makeVessel(s,'work area');if(op!=='transfer'){move(s,dst.filter(k=>!s.stock[k].location),dest);ids=unique([...ids,...dst]);}}}
 if(op==='transfer'&&/^\s*out\b/i.test(local))op='drain';
 if(op==='add'&&/\bmixture\b/i.test(local)&&named){
  // Explicitly named mixture members take precedence over the currently active vessel.
  const explicit=split?references(split[1],s).ids:ref.ids;
  const locations=unique(explicit.map(k=>s.stock[k].location));
  if(explicit.length&&locations.length===1&&locations[0]&&locations[0]!==named){op='transfer';ids=explicit;}
  else if(!explicit.length&&!ref.ambiguous.length&&activeBefore&&named!==activeBefore&&contents(s,activeBefore).length){op='transfer';ids=contents(s,activeBefore);}
 }
 if(op==='transfer'&&/\b(?:reserved|oil)\b/i.test(local)&&ids.length&&named)op='add';
 if((!ids.length&&(contextual||named)||op==='add'&&/^\s*to\b/i.test(local))&&!ref.ambiguous.length)ids=prev.length?prev:contents(s,activeBefore);
 if(/\b(?:mixture|batter|soup|balls)\b/i.test(local)&&contents(s,activeBefore).length&&op==='transfer'&&!ref.ids.length&&!override)ids=contents(s,activeBefore);
 }
 if(!ids.length&&ref.ambiguous.length&&!override)return null;
 if(!ids.length&&(contextual||/^(?:cook|fry|simmer|mix|stir|baste|lift|rest|drain|strain|reserve|brown|cool|flip|serve|season)$/.test(op)))ids=/^(?:chop|dice|remove|rinse|dry|beat|shape|mash|separate|reserve|strain|drain|rest)$/.test(op)&&prev.length?prev:contents(s,activeBefore).length?contents(s,activeBefore):prev;
 if(!ids.length)return null;
 if(op==='lid_close'&&/\bwheat\b/i.test(local))return null;
 if(op==='fry'&&/^\s*in\b/i.test(local)&&prev.length)ids=unique([...prev,...ids]);
 if(op==='add'&&/\bballs\b/i.test(local)){const shaped=Object.keys(s.stock).filter(k=>s.stock[k].processing.some(p=>p.operation==='shape'));if(shaped.length)ids=shaped;}
 if(op==='mix'&&/\b(?:mixture|batter|soup)\b/i.test(local)&&contents(s,activeBefore).length)ids=contents(s,activeBefore);
 if(op==='heat'&&/\b\d+(?:\.\d+)?\s*(?:tbsp|tablespoons?|tsp|teaspoons?|cups?|g|ml)\b/i.test(local)){op='heat_measured_portion';}
 const spatial=['add','transfer','mix','dissolve','heat','heat_measured_portion','fry','simmer','cook','brown','season'].includes(op);
 if(spatial&&!dest)dest=makeVessel(s,['heat','fry','simmer','cook','brown','heat_measured_portion'].includes(op)?'implicit heating area':'work area');
 if(op==='beat'&&dest){move(s,ids,dest);s.active=dest;}
 if(op==='remove'&&/\b(?:from (?:the )?(?:pan|pot|bowl|casserole)|set aside)\b/i.test(local)){move(s,ids,null);}
 if(spatial&&dest){
 const partial=/\b(?:some|enough|little|amount|ladles?|portion|rest of|reserved|\d+\s*(?:tbsp|tsp|cups?|tablespoons?))\b/i.test(local)||op==='heat_measured_portion';
 for(const id of ids){const i=s.stock[id];if(partial&&(liquids.has(i.id)||op==='transfer'||op==='heat_measured_portion')){const m=local.match(/\b(\d+(?:\.\d+)?)\s*(tbsp|tsp|cups?|tablespoons?|g|ml)\s+(?:of\s+)?(?:the\s+)?/i);i.allocations.push({destination:dest,amount:op==='heat_measured_portion'&&m?Number(m[1]):null,unit:op==='heat_measured_portion'&&m?m[2]:null,evidence:c.quote,step});}else move(s,[id],dest);}
 if(op==='mix'||op==='dissolve')s.mixtures[dest]={members:[...contents(s,dest)],operation:op,step};
 s.active=dest;
 }
 if(op==='drain'||op==='strain'){for(const id of contents(s,dest).filter(k=>s.stock[k].id==='water'||s.stock[k].id==='stock'))move(s,[id],null);}
 if(op==='reserve'){const loc=makeVessel(s,'reserved area');for(const id of ids)s.stock[id].allocations.push({destination:loc,amount:null,unit:null,evidence:c.quote,step});dest=loc;}
 for(const id of ids)s.stock[id].processing.push({operation:op,step,evidence:c.quote,condition:condition?'guarded':null});
 s.focus=ids;
 }
 if(!ids.length&&!['place','heat_set','lid_close','lid_open','heat_lower','heat_raise'].includes(op))return null;
 refresh(s);
 return {operation:op,target:ids.length===1?ids[0]:null,step,quote:c.quote,offset:c.start,value:{targets:ids,destination:dest??null,condition_status:condition?'guarded_instruction':'instruction_only',ambiguous:ref.ambiguous}};
}
export async function analyzeRecipe(recipe,{generate}={}){
 if(!Array.isArray(recipe.ingredients)||!Array.isArray(recipe.steps)||new Set(recipe.ingredients.map(i=>i.instance_id)).size!==recipe.ingredients.length||new Set(recipe.steps.map(i=>i.step_id)).size!==recipe.steps.length)throw Error('invalid recipe input');let s=init(recipe);const steps=[];const stats={ai_calls:0,ai_accepted:0,ai_rejected:0,ai_errors:0,rollbacks:0,integrity_errors:0};for(const st of recipe.steps){const before=clone(s);const cs=candidates(st.text);const applied=[],pending=[];const seen=new Set();for(const c of cs){const draft=clone(s);const e=execute(draft,c,st.text,st.step_id);if(!e){pending.push({operation:c.operation,quote:c.quote,reason:'unresolved target or vessel'});continue;}const err=audit(draft);if(st.text.slice(e.offset,e.offset+e.quote.length)!==e.quote)err.push('evidence mismatch');if(err.length){stats.rollbacks++;pending.push({operation:c.operation,quote:c.quote,reason:err.join(',')});continue;}if(e.value.condition_status==='guarded_instruction'){s.branches.push({event:e,effects:{stock:draft.stock,vessels:draft.vessels,mixtures:draft.mixtures},status:'condition_unresolved'});s.ledger.push(e);s.focus=e.value.targets;seen.add(c.start);pending.push({operation:e.operation,quote:e.quote,reason:'conditional branch, recorded in ledger, state not committed'});continue;}draft.ledger.push(e);s=draft;applied.push(e);seen.add(c.start);}
 // AI proposals are constrained to source verb spans and known current targets; no direct state writes.
 if(generate&&pending.length){stats.ai_calls++;try{const available=Object.keys(s.stock);const response=await generate({text:st.text,stock:available.map(id=>({id,ingredient:s.stock[id].raw,location:s.stock[id].location})),focus:s.focus,candidates:cs.filter(c=>!seen.has(c.start)).map(({operation,start,quote})=>({operation,start,quote}))});if(!Array.isArray(response)||response.length>10)throw Error('invalid response');for(const p of response){const c=cs.find(x=>x.start===p?.start&&x.operation===p.operation&&x.quote===p.quote&&!seen.has(x.start));if(!c||!Array.isArray(p.targets)||!p.targets.length||p.targets.some(x=>!available.includes(x))){stats.ai_rejected++;continue;}const allowed=references(c.clause,s).ids;const proof=typeof p.targetEvidence==='string'&&p.targetEvidence.length>=3&&c.quote.toLowerCase().includes(p.targetEvidence.toLowerCase())?Object.keys(s.stock).filter(k=>s.stock[k].raw.toLowerCase().includes(p.targetEvidence.toLowerCase())):[];if(!p.targets.every(x=>allowed.includes(x)||proof.length===1&&proof[0]===x||s.focus.includes(x)&&/\b(?:it|them|these|mixture|batter)\b/i.test(c.clause))){stats.ai_rejected++;continue;}const draft=clone(s);const e=execute(draft,c,st.text,st.step_id,unique(p.targets));if(!e||e.value.condition_status!=='instruction_only'||audit(draft).length||!p.targets.every(x=>e.value.targets.includes(x))){stats.ai_rejected++;continue;}e.value.origin='validated_ai';draft.ledger.push(e);s=draft;applied.push(e);seen.add(c.start);stats.ai_accepted++;}}catch{stats.ai_errors++;}}
 const unresolved=pending.filter(p=>!applied.some(e=>e.operation===p.operation&&e.quote===p.quote));s.pending.push(...unresolved.map(p=>({...p,step:st.step_id})));stats.integrity_errors+=audit(s).length;steps.push({step:st.step_id,text:st.text,before:{stock:before.stock,vessels:before.vessels,active:before.active},after:{stock:clone(s.stock),vessels:clone(s.vessels),active:s.active},applied,pending:unresolved});}
 return {state:s,steps,stats};}
export async function run(input,options){const after=[];for(const group of input){const recipes=[];for(const r of group.recipes){const result=await analyzeRecipe(r,options);recipes.push({...r,stage314:result,stage3122_state:result.state});}after.push({id:group.id,recipes});}return after;}
export async function mock({candidates,focus}){return candidates.filter(c=>focus.length).map(c=>({...c,targets:focus}));}
