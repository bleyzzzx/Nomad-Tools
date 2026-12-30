// Only reorder the already approved pool. Failure memory belongs to one team run.
export function route(models, role, task, failures, explicit=false) {
  const complex = role==='lead' || role==='reviewer' || /architect|refactor|migration|архитект|рефактор|миграц/i.test(task);
  const rank = m => {
    const light = /flash|mini|lite|small|fast/i.test(m);
    return 2*Math.min(2,failures.get(m)||0) + (explicit ? 0 : Number(light===complex));
  };
  return [...new Set(models)].sort((a,b)=>rank(a)-rank(b));
}

export const outputLimit = {analyst:2200,designer:1800,lead:3000,reviewer:1800};

export function keywords(task) {
  return [...new Set(task.toLowerCase().match(/[\p{L}\d_]{3,}/gu)||[])].slice(0,24);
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
