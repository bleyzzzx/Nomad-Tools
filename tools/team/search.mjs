import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {words,score,excerpt} from './routing.mjs';
import {atomicJson,readJson} from './portable.mjs';

const hash=s=>createHash('sha256').update(s).digest('hex');
function vector(text,model) {
  const v=new Float64Array(model.dim);
  for(const token of words(text)) {
    const row=model.words[token];
    if(!Array.isArray(row)||row.length!==v.length) continue;
    for(let i=0;i<v.length;i++) if(Number.isFinite(row[i])) v[i]+=row[i];
  }
  const norm=Math.hypot(...v)||1;
  return Array.from(v,x=>x/norm);
}

export async function searchFiles(root,candidates,terms,task,redact,options) {
  const stats={scanned:0,scoreHits:0,hits:0,skipped:0,redacted:0};
  const model=options.vectors?await readJson(options.vectors,null):null;
  if(options.vectors && (!model?.words||!Number.isInteger(model.dim)||model.dim<1||model.dim>2048))
    throw Error('Invalid --vectors file');
  const signature=model?hash(JSON.stringify(model)):'';
  const q=model?vector(task,model):[];
  const file=path.join(root,'team','context-cache.json');
  const cache=options.cache?await readJson(file,{}).catch(()=>({})): {};
  const next={};
  const queryKey=hash(JSON.stringify(terms));
  let saved=0;
  const ranked=[];
  let bytes=0,blocks=0;
  for(const f of candidates) {
    if(options.vectors && path.resolve(root,f.rel)===path.resolve(options.vectors)) continue;
    if(f.size>2*1024*1024 || bytes+f.size>16*1024*1024 || stats.scanned>=1500) {
      stats.skipped++; continue;
    }
    let raw;
    try {raw=await fs.readFile(path.join(root,f.rel),'utf8');} catch {continue;}
    bytes+=f.size;
    stats.scanned++;
    const clean=redact(raw);
    stats.redacted+=clean.hits;
    const rows=clean.text.split('\n');
    const chunks=[];
    const id=options.cache?hash('v1:'+queryKey+':'+clean.text):'';
    const prior=cache?.[id];
    const reuse=Array.isArray(prior)&&prior.length===Math.ceil(rows.length/32)&&prior.every(Number.isFinite);
    if(reuse) stats.scoreHits++;
    const weights=[];
    for(let i=0;i<rows.length;i+=32) {
      const text=rows.slice(i,i+32).join('\n');
      let weight=reuse?prior[i/32]:score(text,terms);
      weights.push(weight);
      if(model && blocks++<2048) {
        const key=hash(signature+'\n'+text);
        let v=cache?.[key];
        if(Array.isArray(v)&&v.length===q.length&&v.every(Number.isFinite)) stats.hits++;
        else v=vector(text,model);
        if((saved+=v.length*24)<4000000) next[key]=v;
        weight+=4*Math.max(0,q.reduce((n,x,j)=>n+x*v[j],0));
      }
      chunks.push({i,weight,text});
    }
    if(options.cache) next[id]=weights;
    chunks.sort((a,b)=>b.weight-a.weight);
    ranked.push({...f,chunks,weight:score(f.rel,terms)*2+(chunks[0]?.weight||0)});
  }
  if(options.cache) await atomicJson(file,next).catch(()=>{stats.cacheWriteFailed=true;});
  return {ranked:ranked.sort((a,b)=>b.weight-a.weight),stats};
}

export function selectChunks(chunks,limit,terms) {
  let out='';
  for(const c of chunks) {
    const prefix='L'+(c.i+1)+'\n';
    if(limit-out.length<=prefix.length) break;
    const body=c.text.length>limit && terms.length ? excerpt(c.text,terms,limit-prefix.length) : c.text;
    out+=(prefix+body+'\n').slice(0,limit-out.length);
  }
  return out;
}
