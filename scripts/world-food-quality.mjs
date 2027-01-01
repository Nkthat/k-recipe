export const VERSION='stage3-v1';
const text=(x,n=300)=>typeof x==='string'&&x.trim().length>0&&x.length<=n;
const list=(x,n=30)=>Array.isArray(x)&&x.length<=n&&x.every(v=>text(v));
export function validateDraft(d){
 if(!d||!['dish','not_dish','uncertain'].includes(d.kind)||!text(d.reason)||!text(d.title_ja,200)||!list(d.regions)||!['main','side','soup','staple','other','unknown'].includes(d.meal_role)) throw Error('Invalid classification');
 if(d.kind!=='dish'){if(d.recipe!==null) throw Error('Non-dish must have null recipe');return 'needs_review';}
 const r=d.recipe;
 if(!r||!['traditional_style','japanese_adaptation'].includes(r.style)||!Number.isInteger(r.servings)||r.servings<1||r.servings>8||!Number.isInteger(r.minutes)||r.minutes<1||r.minutes>1440||!list(r.methods)||!list(r.flavors)||!Array.isArray(r.ingredients)||!r.ingredients.length||r.ingredients.length>40||!list(r.steps,30)||!r.steps.length||!list(r.uncertainties)) throw Error('Invalid recipe');
 const seen=new Set();for(const i of r.ingredients){if(!i||!text(i.name,100)||!Number.isFinite(i.amount)||i.amount<=0||i.amount>10000||!['g','ml','個','小さじ','大さじ'].includes(i.unit)) throw Error('Invalid ingredient');const k=i.name.normalize('NFKC').trim().toLowerCase();if(seen.has(k))throw Error('Duplicate ingredient');seen.add(k);}
 return 'needs_review';
}
export function parseDraft(s){if(typeof s!=='string'||s.length>50000)throw Error('Invalid model output');const d=JSON.parse(s);validateDraft(d);return d;}
