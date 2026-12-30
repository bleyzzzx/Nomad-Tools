import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {resolveRoot} from '../team/cli.mjs';
import {providerName,modelPolicy} from '../team/llm.mjs';
import {metrics} from '../team/metrics.mjs';

const kit=fileURLToPath(new URL('../../run.mjs',import.meta.url));
const assets=new Map([['/',['index.html','text/html']],['/app.js',['app.js','text/javascript']],['/style.css',['style.css','text/css']]]);
async function read(file,limit=1048576){
  try{
    const info=await fs.lstat(file);
    if(info.isFile()&&info.size<=limit) return await fs.readFile(file,'utf8');
  }catch(e){if(e.code!=='ENOENT') throw e;}
}
async function json(file,fallback){
  const raw=await read(file);
  return raw?JSON.parse(raw):fallback;
}
async function dirs(dir){
  try{return (await fs.readdir(dir,{withFileTypes:true})).filter(f=>f.isDirectory()).map(f=>f.name).sort().reverse().slice(0,20);}
  catch(e){if(e.code==='ENOENT')return [];throw e;}
}
async function idleStatus(dir){
  if(!dir)return null;
  const rt=path.join(dir,'.runtime');
  const pulse=await json(path.join(rt,'status.json'),{});
  const state=await json(path.join(rt,'state.json'),{});
  const paused=await read(path.join(dir,'PAUSED'))!==undefined;
  return {paused,reason:pulse.reason,at:pulse.at,meters:state.meters||{},done:state.done?.length||0,
    last:state.last?.model||state.last?.agent};
}
export function dashboard(root,idle,launch=spawn){
  const team=path.join(root,'team');
  const reports=path.join(path.resolve(root)===path.dirname(kit)?root:team,'reports');
  const provider=providerName();
  let child,job=null;
  async function snapshot(){
    const history=await json(path.join(team,'history.json'),[]);
    const scores=metrics(await json(path.join(team,'benchmarks.json'),[]),provider);
    const models=new Map([...scores].map(([id,s])=>[id,{id,score:s}]));
    for(const [key,h] of history){
      const [p,id]=JSON.parse(key);
      if(p===provider)models.set(id,{...models.get(id),id,ok:h.ok,count:h.count,status:h.status});
    }
    const recent=[];
    for(const name of await dirs(reports)){
      const meta=await json(path.join(reports,name,'meta.json'),null);
      if(meta) recent.push({name,at:meta.at,task:meta.task,budget:meta.budget&&{
        charged:meta.budget.charged,reported:meta.budget.reported,limit:meta.budget.limit},models:meta.runs?.map(x=>x.model)});
    }
    return {project:path.basename(root),provider,policy:modelPolicy(),job,recent,models:[...models.values()],
      facts:(await json(path.join(team,'world.json'),{})).facts||[],idle:await idleStatus(idle),at:Date.now()};
  }
  async function action(body){
    if(body.action==='pause'||body.action==='resume'){
      if(!idle||typeof body.expected!=='boolean')return 400;
      const current=await idleStatus(idle);
      if(current.paused!==body.expected)return 409;
      const flag=path.join(idle,'PAUSED');
      if(body.action==='pause'&&!current.paused)await fs.writeFile(flag,'paused\n',{flag:'wx'});
      if(body.action==='resume'&&current.paused)await fs.unlink(flag);
      return 200;
    }
    if(body.action==='stop'){
      if(!child||job.id!==body.id)return 409;
      child.kill();
      job.status='stopping';
      return 200;
    }
    if(body.action!=='run'||typeof body.task!=='string'||!body.task.trim()||body.task.length>4000||
       body.task.includes('\0')||!['all','analyst','designer','lead','reviewer'].includes(body.role)||
       !Number.isSafeInteger(body.tokens)||body.tokens<1000||body.tokens>1000000)return 400;
    if(child)return 409;
    const id=randomUUID();
    const out=path.join(reports,new Date().toISOString().replace(/[-:]/g,'').replace('T','-').slice(0,15)+'-'+id.slice(0,6));
    const args=[kit,'team','--game',root,'--out',out,'--tokens',String(body.tokens)];
    if(body.role!=='all')args.push('--roles',body.role);
    // A single argument with a leading space cannot become a CLI option.
    args.push(' '+body.task.trim());
    child=launch(process.execPath,args,{cwd:root,stdio:'ignore',windowsHide:true,shell:false});
    job={id,status:'running',at:Date.now(),role:body.role};
    function finish(code){
      if(job.id!==id||!child)return;
      job.status=job.status==='stopping'?'stopped':code===0?'finished':'failed';
      child=null;
    }
    child.once('error',()=>finish(1));
    child.once('close',finish);
    return 200;
  }
  const server=http.createServer(async(req,res)=>{
    function send(status,data,type='application/json'){
      res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
        'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"});
      res.end(typeof data==='string'?data:JSON.stringify(data));
    }
    try{
      const host=req.headers.host;
      if(!['127.0.0.1','localhost'].some(h=>host===h+':'+server.address().port)||
        (req.headers.origin&&req.headers.origin!=='http://'+host)||
        req.headers['sec-fetch-site']==='cross-site')return send(403,{});
      if(req.method==='GET'&&assets.has(req.url)){
        const [name,type]=assets.get(req.url);
        return send(200,await fs.readFile(new URL(name,import.meta.url),'utf8'),type);
      }
      if(req.headers['x-nomad']!=='dashboard')return send(403,{});
      if(req.method==='GET'&&req.url==='/state')return send(200,await snapshot());
      if(req.method==='GET'&&req.url.startsWith('/report/')){
        const name=req.url.slice(8);
        if(!/^[\w.-]+$/.test(name)||!(await dirs(reports)).includes(name))return send(404,{});
        const text=await read(path.join(reports,name,'handoff.md'));
        return send(text?200:404,{text});
      }
      if(req.method!=='POST'||req.url!=='/action')return send(404,{});
      if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return send(403,{});
      let text='';
      req.setEncoding('utf8');
      for await(const s of req){text+=s;if(text.length>16384)return send(413,{});}
      let body;
      try{body=JSON.parse(text);}catch{return send(400,{});}
      return send(await action(body||{}),{});
    }catch{return send(500,{});}
  });
  server.on('close',()=>child?.kill());
  return server;
}
export async function runDashboard(args){
  const {values:v}=parseArgs({args,options:{game:{type:'string',short:'g'},idle:{type:'string'},port:{type:'string'},help:{type:'boolean',short:'h'}}});
  if(v.help)return console.log('node run.mjs dashboard [--game DIR] [--idle DIR] [--port 4317]');
  const root=resolveRoot(v.game), port=Number(v.port??4317);
  if(!Number.isInteger(port)||port<1||port>65535||!(await fs.stat(root)).isDirectory())throw Error('Invalid project or port');
  const idle=v.idle?path.resolve(v.idle):null;
  if(idle)await fs.access(path.join(idle,'idle.mjs'));
  const server=dashboard(root,idle);
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
  console.log('Nomad http://127.0.0.1:'+port+' | '+root);
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close());
}
