import {createServer} from 'node:http';
import fs from 'node:fs';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {openProject,branch} from './git.mjs';
import {check,map} from './engine.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const port=47831;
const host='127.0.0.1';
// Figma validates a hostname in the manifest. Keep the listener on loopback.
const studioHosts=new Set(['localhost:'+port,host+':'+port]);
const preview='http://127.0.0.1:4040';
export function server(project,key,show) {
  let busy=false;
  return createServer(async(req,res)=>{
    const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
    const origin=req.headers.origin;
    if(!studioHosts.has(req.headers.host) || (origin && !['null','https://www.figma.com','https://figma.com'].includes(origin)))return send(403,{error:'Origin'});
    if(origin)res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Access-Control-Allow-Headers','Content-Type, X-Studio-Key');
    res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
    const supplied=Buffer.from(req.headers['x-studio-key']||'');
    if(req.method!=='POST'||req.url!=='/studio'||req.headers['content-type']!=='application/json'||
       supplied.length!==key.length||!timingSafeEqual(supplied,key))return send(403,{error:'Вставь код подключения из Терминала.'});
    if(busy)return send(409,{error:'Подожди завершения предыдущей отправки.'});
    busy=true;
    try{
      const data=[];let length=0;
      for await(const part of req){length+=part.length;check(length<=32*1024*1024,'Пакет больше 32 МБ');data.push(part)}
      const input=JSON.parse(Buffer.concat(data).toString('utf8'));
      if(input.action==='status')return send(200,{...project.status(),map});
      if(input.action==='baseline')return send(200,project.baseline(input.snapshot,input.expected));
      if(input.action==='extend')return send(200,project.extend(input));
      check(input.action==='push','Неизвестная команда');
      const result=project.publish(input);
      if(result.pending)return send(200,result);
      show(preview+'/?revision='+result.sha.slice(0,10));
      const pr=project.review();
      return send(200,{...result,pr,preview});
    }catch(err){
      const error=err.status!==undefined||err.code?'Ошибка Git или доступа к файлу. Проверь Терминал.':err.message;
      console.error(err.status!==undefined?'Git: '+String(err.stderr||'').slice(0,350):error);
      send(400,{error});
    }finally{busy=false}
  });
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const project=openProject(root);
  const local=path.join(project.folder,'pair');
  if(!fs.existsSync(local))fs.writeFileSync(local,randomBytes(18).toString('hex'),{mode:0o600,flag:'wx'});
  const key=fs.readFileSync(local);
  check(key.length===36,'Неверный локальный ключ');
  const app=server(project,key,url=>{
    if(process.platform==='darwin')spawn('open',[url],{stdio:'ignore'}).on('error',()=>console.log(url));
    else console.log(url);
  });
  const web=path.join(root,'apps/web');
  const env={PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR,
    BETTER_AUTH_URL:preview,BETTER_AUTH_SECRET:randomBytes(32).toString('hex'),NEXT_TELEMETRY_DISABLED:'1'};
  const child=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname',host,'--port','4040'],{cwd:web,env,stdio:'inherit'});
  const stop=()=>{app.close();child.kill()};
  for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.once(signal,stop);
  child.on('exit',code=>{app.close();process.exitCode=code||0});
  app.on('error',err=>{console.error(err.message);stop()});
  app.listen(port,host,()=>{
    console.log('\nPortfolio Studio · '+branch+'\nFigma → Plugins → Development → Import plugin from manifest…\n'+path.join(root,'design/plugin/manifest.json'));
    console.log('\nКод связи с Mac (не публикуй): '+key.toString()+'\nОставь окно открытым. Остановка: Ctrl+C.\n');
  });
}
