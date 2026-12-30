import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';

export const standard={
  prompt:"Return only a JSON array of five answers. 1. JS [10,2,1].sort().join(\"-\"). 2. Number of unique strings in [\"a\",\"a\",\"A\"]. 3. JS typeof null. 4. Output sequence of console.log(1);Promise.resolve().then(()=>console.log(2));console.log(3) as a string without spaces. 5. HTTP status for Too Many Requests as integer.",
  answers:['1-10-2',2,'object','132',429]
};
export function suiteId(suite){
  if(typeof suite?.prompt!=='string'||!suite.prompt.trim()||!Array.isArray(suite.answers)||!suite.answers.length)
    throw Error('Expected a prompt and a non-empty answers array');
  return createHash('sha256').update(JSON.stringify([suite.prompt,suite.answers])).digest('hex').slice(0,16);
}

export function grade(text,answers){
  let out;
  try {out=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}
  catch {return 0;}
  if(!Array.isArray(out)||out.length!==answers.length) return 0;
  return answers.filter((v,i)=>isDeepStrictEqual(v,out[i])).length;
}

// Compare the same suite only. Limit the influence of small or stale samples.
export function metrics(rows,provider,suite=suiteId(standard),now=Date.now()){
  const map=new Map();
  for(const r of rows){
    if(r.provider!==provider||r.suite!==suite||!(r.at>=now-30*86400000 && r.at<=now)) continue;
    const s=map.get(r.model)||{runs:0,passed:0,total:0,errors:0,ms:0,tokens:0,measured:0};
    s.runs++; s.ms+=r.ms;
    if(r.error) s.errors++;
    else {s.passed+=r.passed;s.total+=r.total;}
    if(Number.isFinite(r.tokens)){s.tokens+=r.tokens;s.measured++;}
    map.set(r.model,s);
  }
  for(const s of map.values()){
    s.accuracy=s.total?s.passed/s.total:null;
    s.meanMs=Math.round(s.ms/s.runs);
    s.bonus=s.total?Math.min(1,(s.runs-s.errors)/3)*(s.accuracy-0.5)*6:0;
  }
  return map;
}
