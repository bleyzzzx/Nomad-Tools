// Only reorder the already approved pool. Failure memory belongs to one team run.
export function route(models,role,task,failures,explicit=false,profiles=new Map(),size=0) {
  const complex=role==='lead'||role==='reviewer'||/architect|refactor|migration|архитект|рефактор|миграц/i.test(task);
  const rank=id=>{
    const p=profiles.get(id)||{};
    const fallback=/flash|mini|lite|small|fast/i.test(id)?(complex?29:31):30;
    const quality=p.quality??fallback;
    const ability=complex?(quality+(p.coding??quality))/2:quality;
    return (failures.get(id)||0)*100+(explicit?0:
      -ability-(p.benchmark||0)-4*(p.reliability??0.5)+Math.log1p(p.cost||0)
      -Math.log1p(p.speed||0)*(complex?0.1:0.5));
  };
  return [...new Set(models)].filter(id=>{
    const p=profiles.get(id)||{};
    return (p.remaining??1)>0 && (p.context??Infinity)>=size && !(p.cooldown>Date.now()) && (failures.get(id)||0)<2;
  }).sort((a,b)=>rank(a)-rank(b));
}

export const outputLimit = {analyst:2200,designer:1800,lead:3000,reviewer:1800};

const concepts=[
  [/вход|авториз|логин|сесси|auth|login|signin/, 'auth login signin session account'],
  [/маршрут|обход|препятств|навигац|pathfind|obstacle/, 'navigation pathfinding obstacle collision navmesh'],
  [/противник|враг|enemy/, 'enemy enemies npc'],
  [/оплат|платеж|платёж|payment/, 'payment billing checkout invoice'],
  [/сохран|хранилищ|storage/, 'save storage persist'],
  [/поиск|search/, 'search query index'],
  [/тест|провер|test/, 'test spec assert'],
  [/ошиб|error/, 'error exception failure']
];
export function words(text) {
  return text.normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().match(/[\p{L}\d]+/gu)||[];
}
export function keywords(task) {
  const terms=words(task).filter(w=>w.length>=3).slice(0,24);
  for(const [re,s] of concepts) if(re.test(task.toLowerCase())) terms.push(...s.split(' '));
  return [...new Set(terms)];
}
export function score(text, terms) {
  const lower=text.toLowerCase();
  return terms.reduce((n,t)=>n+Number(lower.includes(t)),0);
}

export function excerpt(text, terms, budget) {
  if(text.length<=budget) return text;
  const rows=text.split(/\r?\n/);
  const hits=[];
  if(terms.length) rows.forEach((line,i)=>{
    const weight=score(line,terms);
    if(weight) hits.push({i,weight});
  });
  if(!hits.length) return text.slice(0,budget);
  const chosen=new Map();
  let left=budget;
  hits.sort((a,b)=>b.weight-a.weight);
  for(const d of [0,-1,1,-2,2]) {
    for(const {i} of hits) {
      const j=i+d;
      if(j<0 || j>=rows.length || chosen.has(j)) continue;
      const line=(j+1)+': '+rows[j];
      const cost=line.length+Number(chosen.size>0);
      if(cost>left) continue;
      chosen.set(j,line);
      left-=cost;
      if(left<4) break;
    }
  }
  return [...chosen].sort(([a],[b])=>a-b).map(([,s])=>s).join('\n') || text.slice(0,budget);
}
