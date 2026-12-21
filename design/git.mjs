import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {check,plan,validate,asset,cssFile,valuesFile,emptyCSS} from './engine.mjs';

export const repo='zorkertorker/My_Website';
export const branch='codex/figma-studio';
export const compare='https://github.com/'+repo+'/pulls?q=is%3Apr+head%3A'+branch;
export function openProject(root,{testRemote=false}={}) {
  const cmd=(name,args,options={})=>execFileSync(name,args,{
    cwd:root,encoding:'utf8',timeout:60000,stdio:['pipe','pipe','pipe'],
    env:{...process.env,GIT_TERMINAL_PROMPT:'0'},...options
  }).trim();
  const git=(...args)=>cmd('git',args);
  const remote=git('remote','get-url','--push','origin');
  if(testRemote) check(path.isAbsolute(remote),'Test needs a local bare remote');
  else {
    check(['https://github.com/'+repo,'https://github.com/'+repo+'.git','git@github.com:'+repo+'.git'].includes(remote),'Нужен отдельный клон '+repo);
    check(git('remote','get-url','origin')===remote,'Адреса Git не совпадают');
  }
  const folder=path.join(git('rev-parse','--absolute-git-dir'),'site-history');
  fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const file=path.join(folder,'studio.json');
  function save(s){
    fs.writeFileSync(file+'.new',JSON.stringify(s),{mode:0o600});
    fs.renameSync(file+'.new',file);
  }
  const head=()=>git('rev-parse','HEAD');
  const read=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
  const remoteGit=(...args)=>git('-c','credential.helper=','-c','credential.helper=!gh auth git-credential',...args);
  // Next dev generates untracked agent instructions on first start. Never stage them.
  const dirty=()=>git('status','--porcelain','--untracked-files=all').split('\n')
    .some(line=>line && !/^\?\? apps\/web\/(AGENTS|CLAUDE)\.md$/.test(line));
  const synced=()=>{
    check(git('branch','--show-current')===branch,'Открой ветку '+branch);
    check(!dirty(),'В клоне есть ручные изменения. Сохрани их отдельно.');
    const refs=remoteGit('ls-remote','--heads','origin','refs/heads/'+branch,'refs/heads/main');
    const sha=name=>refs.split('\n').find(l=>l.endsWith('refs/heads/'+name))?.split(/\s/)[0];
    check(sha(branch)===head(),'Ветка изменилась или недоступна. Сверь GitHub и локальную копию.');
    check(sha('main'),'Проверь состояние main');
    return sha('main');
  };
  function nextParent(main,previous){
    if(main===head())return head();
    if(previous===main)return git('merge-base',main,head())===head()?main:head();
    remoteGit('fetch','--no-tags','origin','refs/heads/main');
    check(git('rev-parse','FETCH_HEAD')===main,'main изменилась во время проверки.');
    if(!previous && git('merge-base',main,head())===main)return head();
    // A normal merge may advance main to a new commit with identical contents.
    check(git('rev-parse',main+'^{tree}')===git('rev-parse','HEAD^{tree}') &&
      git('merge-base',main,head())===head(),'main обновилась. Сверь изменения с веткой Studio.');
    return main;
  }
  function status(){
    const state=read();
    return {base:state?.base||null, moves:state?.moves||[],sha:head()};
  }
  function baseline(snapshot,expected){
    validate(snapshot);
    check(!read()&&head()===expected,'База уже сохранена или HEAD изменён');
    const main=synced();
    nextParent(main,null);
    check(fs.readFileSync(path.join(root,valuesFile),'utf8')==='{}\n'&&fs.readFileSync(path.join(root,cssFile),'utf8')===emptyCSS,'Есть существующие изменения. Используй исходный клон и его базу.');
    save({main,sha:head(),base:snapshot,last:snapshot,images:{},moves:[]});
    return status();
  }
  function extend({ref,value,expected}){
    const s=read();
    check(s && expected===head() && expected===s.sha && !Object.hasOwn(s.base,ref) && typeof ref==="string" && ref.includes("/"),"Недоступная привязка");
    s.base[ref]=value; s.last[ref]=value; validate(s.base); save(s); return status();
  }
  function publish({snapshot,expected,uploads={},moves=[]}){
    const state=read();
    check(state && expected===state.sha && head()===state.sha,'Сначала обнови подключение. HEAD не совпадает с базой.');
    const current=plan(state.base,snapshot,state.images,moves);
    for(const hash of current.pending){
      if(!Object.hasOwn(uploads,hash))return {pending:current.pending};
      state.images[hash]=asset(uploads[hash]);
    }
    const result=plan(state.base,snapshot,state.images,moves);
    const changed=[...result.files].filter(([p,data])=>{
      const dest=path.join(root,p);
      if(!fs.existsSync(dest))return true;
      return !fs.readFileSync(dest).equals(Buffer.from(data));
    });
    const edits=Object.keys(snapshot).filter(ref=>JSON.stringify(state.last[ref])!==JSON.stringify(snapshot[ref]) ||
      state.moves.includes(ref)!==moves.includes(ref));
    const main=synced(), parent=nextParent(main,state.main);
    if(!changed.length)return {sha:state.sha,files:[],edits:[],branch};
    const before=state.sha,point='T'+Date.now();
    // Build an isolated Git tree. A refused push leaves the working directory and index intact.
    const index=path.join(folder,'index-'+process.pid);
    const indexed=(...args)=>cmd('git',args,{env:{...process.env,GIT_INDEX_FILE:index}});
    let next;
    try{
      indexed('read-tree',before);
      for(const [p,data] of changed){
        const blob=cmd('git',['hash-object','-w','--stdin'],{input:data});
        indexed('update-index','--add','--cacheinfo','100644',blob,p);
      }
      const tree=indexed('write-tree');
      next=git('commit-tree',tree,'-p',parent,'-m',point+'-01 Figma: '+edits.length+' edits · '+edits.slice(0,4).join(', '));
    }finally{fs.rmSync(index,{force:true})}
    check(head()===before&&!dirty(),'Изменения во время отправки. Повтори проверку.');
    git('update-ref','refs/site-history/'+point+'-START',before);
    for(const item of Object.values(state.images))delete item.bytes;
    const updated={...state,main,sha:next,last:snapshot,moves};
    fs.writeFileSync(file+'.pending',JSON.stringify(updated),{mode:0o600});
    check(synced()===main,'Ветка изменилась при проверке.');
    remoteGit('push','origin',next+':refs/heads/'+branch);
    check(head()===before&&git('branch','--show-current')===branch,'Push выполнен. Проверь локальную ветку.');
    git('merge','--ff-only',next);
    fs.renameSync(file+'.pending',file);
    git('update-ref','refs/site-history/'+point+'-01',next);
    const record={time:new Date().toISOString(),point,before,after:next,files:changed.map(([p])=>p),edits,undo:'git revert '+next};
    fs.appendFileSync(path.join(folder,'points.jsonl'),JSON.stringify(record)+'\n');
    return {sha:next,files:record.files,edits,branch};
  }
  function review(){
    if(testRemote)return compare;
    try{
      const prs=cmd('gh',['pr','list','--repo',repo,'--head',branch,'--base','main','--state','open','--json','url','--jq','.[0].url // empty']);
      if(prs)return prs;
      return cmd('gh',['pr','create','--repo',repo,'--draft','--base','main','--head',branch,
        '--title','Figma · Website preview','--body','Изменения макетов. Проверь предпросмотр перед слиянием.']);
    }catch{return compare}
  }
  return {folder,status,baseline,extend,publish,review};
}
