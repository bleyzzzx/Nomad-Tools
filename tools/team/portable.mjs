import fs from 'node:fs/promises';
import path from 'node:path';
import {metrics} from './metrics.mjs';
import { randomUUID } from 'node:crypto';

export async function readJson(file,fallback) {
  try { return JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,'')); }
  catch(e) { if(e.code==='ENOENT') return fallback; throw e; }
}
export async function atomicJson(file,data) {
  await fs.mkdir(path.dirname(file),{recursive:true});
  const tmp=file+'.'+randomUUID()+'.tmp';
  try {
    await fs.writeFile(tmp,JSON.stringify(data)+'\n',{mode:0o600,flag:'wx'});
    await fs.rename(tmp,file);
  } finally { await fs.rm(tmp,{force:true}); }
}

// Scores supplied by the user. Unqualified Flash is not necessarily max.
const ratings={'deepseek-v4.1-flash#max':40,'qwen4-max':39,'kimi-k3.2-flash#high':39,
  'glm-5.4#max':37,'mimo-v2.6-pro':27,'glm-5.3-flash#max':26};
export async function modelState(root,provider,catalog=[],persist=true,suite) {
  const dir=path.join(root,'team');
  const config=await readJson(path.join(dir,'models.json'),{});
  const file=path.join(dir,'history.json');
  const history=new Map(persist?await readJson(file,[]):[]);
  const profiles=new Map();
  const bench=metrics(persist?await readJson(path.join(dir,'benchmarks.json'),[]):[],provider,suite);
  const key=id=>JSON.stringify([provider,id]);
  for(const m of catalog) {
    const p=Object.hasOwn(config,m.id)?config[m.id]:{};
    for(const k of ['quality','coding','cost','speed','remaining','context'])
      if(k in p && (!Number.isFinite(p[k]) || p[k]<0 || (k==='remaining'&&!Number.isInteger(p[k]))))
        throw Error('Invalid team/models.json: '+k);
    const h=history.get(key(m.id))||{};
    profiles.set(m.id,{
      quality:ratings[m.id.split('/').pop()], context:Number(m.context_length)||Infinity,
      cost:1e6*Number(m.pricing?.prompt || 0),...p,
      benchmark:bench.get(m.id)?.bonus||0,cooldown:h.until||0,reliability:((h.ok||0)+1)/((h.count||0)+2)
    });
  }
  function record(id,ok,status) {
    const k=key(id), h=history.get(k)||{count:0,ok:0};
    h.count++; h.ok+=Number(ok);
    h.streak=ok?0:(h.streak||0)+1;
    h.until=ok?0:Date.now()+(status==='HTTP 429'?60000:h.streak>=2?30000:0);
    h.status=ok?'ok':status;
    history.set(k,h);
  }
  return {profiles,record,save:async()=>{if(persist) await atomicJson(file,[...history].slice(-500));}};
}

export function handoff(results) {
  return ['lead','reviewer','analyst','designer'].filter(k=>results[k]?.text).map(k=>{
    const rows=results[k].text.split('\n').map(x=>x.trim()).filter(Boolean);
    const important=/risk|test|todo|next|block|ошиб|риск|провер|важно|далее|нужно|тест|блокер/i;
    const picks=new Set([0,rows.length-1]);
    rows.forEach((s,i)=>{ if(important.test(s)&&picks.size<7) picks.add(i); });
    for(let i=1;i<rows.length && picks.size<8;i++) picks.add(i);
    return '## '+k+'\n'+[...picks].sort((a,b)=>a-b).map(i=>{
      const x=rows[i]||'';
      return x.length>220?x.slice(0,140)+' … '+x.slice(-72):x;
    }).join('\n');
  }).join('\n\n');
}
