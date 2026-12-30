import path from 'node:path';
import {parseArgs} from 'node:util';
import {resolveRoot} from './cli.mjs';
import {providerName,pickModels,catalog,chat,assertModelAllowed} from './llm.mjs';
import {modelState,readJson,atomicJson} from './portable.mjs';
import {standard,grade,suiteId,metrics} from './metrics.mjs';
import {createBudget,promptSize} from './budget.mjs';

export async function runBench(cmd,args){
  const {values:v}=parseArgs({args,options:{
    game:{type:'string',short:'g'},model:{type:'string',short:'m'},
    suite:{type:'string'},repeat:{type:'string'},tokens:{type:'string'},
    help:{type:'boolean',short:'h'}
  }});
  if(v.help){
    console.log('node run.mjs models | stats [--suite FILE] | bench --model ID,ID [--repeat 1..5] [--tokens N] [--suite FILE] [--game DIR]');
    return;
  }
  const root=resolveRoot(v.game), provider=providerName();
  const file=path.join(root,'team','benchmarks.json');
  const rows=await readJson(file,[]);
  const suite=v.suite?await readJson(v.suite,null):standard;
  const id=suiteId(suite);
  const summary=()=>[...metrics(rows,provider,id)].map(([model,s])=>({
    model,runs:s.runs,correct:s.passed+'/'+s.total,errors:s.errors,meanMs:s.meanMs,
    tokens:s.measured===s.runs?s.tokens:'?',bonus:+s.bonus.toFixed(2)
  }));
  console.log(provider,root);
  if(cmd==='stats'){
    console.log('Benchmark: last 30 days',id);
    console.table(summary());
    const history=await readJson(path.join(root,'team','history.json'),[]);
    const stats=[];
    for(const [key,h] of history){
      const [p,model]=JSON.parse(key);
      if(p===provider) stats.push({model,calls:h.count,success:h.ok,last:h.status});
    }
    console.log('Request history');
    console.table(stats);
    return;
  }
  const ids=[...new Set((v.model||'').split(',').map(x=>x.trim()).filter(Boolean))];
  const repeat=Number(v.repeat??1);
  if(!Number.isInteger(repeat)||repeat<1||repeat>5) throw Error('--repeat: 1..5');
  if(cmd==='bench'&&(!ids.length||ids.length>12)) throw Error('Specify --model with 1..12 model IDs');
  const budget=createBudget(Number(v.tokens??50000));
  const pool=await pickModels(ids.length||Number.MAX_SAFE_INTEGER,ids);
  const data=new Map((await catalog().catch(()=>[])).map(m=>[m.id,m]));
  const state=await modelState(root,provider,pool.map(x=>data.get(x)||{id:x}),true,id);
  if(cmd==='models'){
    console.table(pool.map(model=>{
      const p=state.profiles.get(model);
      return {model,quality:p.quality??'?',context:Number.isFinite(p.context)?p.context:'?',
        cost:data.get(model)?.pricing?.prompt===undefined && !p.cost?"?":p.cost,remaining:p.remaining??'?',bonus:+p.benchmark.toFixed(2),
        cooldown:p.cooldown>Date.now()};
    }));
    return;
  }
  for(const model of ids) await assertModelAllowed(model);
  const messages=[{role:'user',content:suite.prompt}];
  const maxTokens=512, size=promptSize(messages)+maxTokens;
  if(size*repeat*ids.length>budget.ledger.limit) throw Error('Increase --tokens or reduce --repeat');
  for(const model of ids){
    const p=state.profiles.get(model);
    if(p.context<size||p.remaining<repeat||p.cooldown>Date.now()) throw Error('Context, quota or cooldown: '+model);
  }
  let failed=false;
  for(let i=0;i<repeat;i++) for(const model of ids){
    const row={at:Date.now(),provider,model,suite:id,total:suite.answers.length};
    const start=performance.now();
    try {
      const res=await chat({models:[model],messages,temperature:0,maxTokens,rounds:1,
        role:'benchmark',budget,profiles:state.profiles,record:state.record});
      row.passed=grade(res.text,suite.answers);
      row.tokens=res.usage?.total_tokens??null;
    } catch {
      failed=true;
      row.error=true;
      console.error('Failed or skipped:',model);
    }
    row.ms=Math.round(performance.now()-start);
    rows.push(row);
    await atomicJson(file,rows.slice(-1000));
    await state.save();
  }
  console.table(summary());
  if(failed) process.exitCode=1;
}
