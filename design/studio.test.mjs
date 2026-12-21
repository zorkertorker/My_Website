import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {map,views,plan,asset,validate,cssFile,valuesFile,emptyCSS} from './engine.mjs';
import {openProject,branch} from './git.mjs';
import {server} from './start.mjs';

const title='desktop/hero.title', button='mobile/hero.nav.music';
const base=Object.fromEntries(views.map((v,i)=>[v+'/hero.title',{id:'1:'+i,text:'ALEKSEI BAGMUT',size:64,x:0,y:0}]));
base[button]={id:'2:1',text:'[ MUSIC ]',color:'#abcdefab',background:'#00000000',width:165,height:48};
base['desktop/about.portrait']={id:'2:2',image:'a'.repeat(40)};
const change=(key,props)=>({...base,[key]:{...base[key],...props}});
test('No change generates the exact seed files',()=>{
  const {files,diff}=plan(base,base);
  assert.deepEqual(diff,[]);assert.equal(files.get(valuesFile),'{}\n');assert.equal(files.get(cssFile),emptyCSS);
});
test('Only selected breakpoint, keep responsive hero and hover, ignore incidental positions',()=>{
  let now=change(title,{size:80,x:42});
  now[button]={...base[button],color:'#bbbbbbbb',height:54};
  const css=plan(base,now).files.get(cssFile);
  assert.match(css,/--studio-title-scale: 1.25/);
  assert.match(css,/music"\] \{ min-height: 54px/);
  assert.match(css,/width < 768px/);assert.match(css,/music"\]:not\(:hover\)/);
  assert.doesNotMatch(css,/margin|videos|768px <= width/);
  assert.match(plan(base,now,{},[title]).files.get(cssFile),/margin-left: 42px/);
});
test('Decline divergent shared edits, malformed colors, missing and protected nodes',()=>{
  const now=change(title,{text:'New'});
  now['mobile/hero.title']={...base['mobile/hero.title'],text:'Other'};
  assert.throws(()=>plan(base,now),/Разные/);
  for(const a of [{color:'red'},{id:'3:5'},{href:'change'},{opacity:2},{size:null}])assert.throws(()=>plan(base,change(title,a)));
  assert.throws(()=>plan(base,{...base,[button]:undefined}));
  assert.throws(()=>validate({...base,'mobile/other':{id:'12:123'}}));
});
test('Only changed images are requested, never vector markup or paths',()=>{
  const hash='b'.repeat(40);
  const now=change('desktop/about.portrait',{image:hash});
  assert.deepEqual(plan(base,now).pending,[hash]);
  assert.throws(()=>asset(Buffer.from('<svg></svg>').toString('base64')));
  const pic=asset(fs.readFileSync(new URL('../apps/web/public/images/catagama.jpg',import.meta.url),'base64'));
  const r=plan(base,now,{[hash]:pic});assert.match(r.values['about.portrait'],/^\/images\/studio\/[a-f0-9]{24}\.jpg$/);
  assert.ok(r.files.has('apps/web/public'+pic.url));assert.equal(r.files.size,3);
});
test('Map, asset manifest and component paths agree',()=>{
  const assets=JSON.parse(fs.readFileSync(new URL('./assets-manifest.json',import.meta.url)));
  for(const [k,e] of Object.entries(map.elements)){
    const src=fs.readFileSync(new URL('../apps/web/src/components/'+e.component,import.meta.url),'utf8');
    assert.ok(src.includes(k.replace(/\.\d+\./,'.'+'$'+'{index}.'))||src.includes(k),k);
    if(e.kind==='image')assert.ok(fs.existsSync(new URL('../apps/web/public'+assets[k],import.meta.url)));
  }
});
test('Figma development manifest and local bridge agree on localhost and enforce the origin and pairing code',async t=>{
  const manifest=JSON.parse(fs.readFileSync(new URL('./plugin/manifest.json',import.meta.url),'utf8'));
  assert.deepEqual(manifest.networkAccess.allowedDomains,['none']);
  assert.deepEqual(manifest.networkAccess.devAllowedDomains,['http://localhost:47831']);
  const {host}=new URL(manifest.networkAccess.devAllowedDomains[0]);
  const app=server({status:()=>({base:null})},Buffer.from('test-only'),()=>{});
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
  t.after(()=>app.close());
  const http=await import('node:http');
  const request=(method,headers={})=>new Promise((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',port:app.address().port,path:'/studio',method,
      headers:{Host:host,Origin:'null','Content-Type':'application/json',...headers}},res=>{
      let raw='';res.on('data',x=>raw+=x);
      res.on('end',()=>resolve({code:res.statusCode,headers:res.headers,body:raw}));
    });
    req.on('error',reject);req.end(method==='OPTIONS'?'':JSON.stringify({action:'status'}));
  });
  const preflight=await request('OPTIONS',{'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,x-studio-key'});
  assert.equal(preflight.code,204);
  assert.equal(preflight.headers['access-control-allow-origin'],'null');
  assert.match(preflight.headers['access-control-allow-headers'],/X-Studio-Key/i);
  const paired={'X-Studio-Key':'test-only'};
  const status=await request('POST',paired);
  assert.equal(status.code,200);
  assert.deepEqual(JSON.parse(status.body).map.frames,map.frames);
  assert.equal((await request('POST')).code,403);
  assert.equal((await request('POST',{...paired,Host:'other.invalid:47831'})).code,403);
  assert.equal((await request('POST',{...paired,Origin:'https://other.invalid'})).code,403);
});
test('Local bridge + isolated Git push. No-op, conflict, failed push, recovery, undo',async t=>{
  const dir=fs.mkdtempSync(path.join(tmpdir(),'zt-studio-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const bare=path.join(dir,'.git','remote.git');
  const git=(...args)=>execFileSync('git',args,{cwd:dir,stdio:'pipe',encoding:'utf8'}).trim();
  git('init','-b','main');git('init','--bare',bare);
  git('config','user.email','studio@example.invalid');git('config','user.name','Test Studio');
  git('remote','add','origin',bare);
  git('commit','--allow-empty','-m','Initial');git('push','origin','main');const original=git('rev-parse','main');
  git('switch','-c',branch);
  fs.mkdirSync(path.join(dir,path.dirname(cssFile)),{recursive:true});
  fs.writeFileSync(path.join(dir,cssFile),emptyCSS);fs.writeFileSync(path.join(dir,valuesFile),'{}\n');
  git('add',cssFile,valuesFile);git('commit','-m','Ready');git('push','origin',branch);
  assert.throws(()=>openProject(dir));
  const project=openProject(dir,{testRemote:true});let opened='';
  const app=server(project,Buffer.from('local-test'),url=>opened=url);
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));t.after(()=>app.close());
  const post=async(input,key='local-test')=>{
    const http=await import('node:http');
    return new Promise((resolve,reject)=>{
      const req=http.request({hostname:'127.0.0.1',port:app.address().port,path:'/studio',method:'POST',
        headers:{Host:'localhost:47831',Origin:'null','Content-Type':'application/json','X-Studio-Key':key}},res=>{
        let s='';res.on('data',x=>s+=x);res.on('end',()=>resolve(JSON.parse(s)));
      });req.on('error',reject);req.end(JSON.stringify(input));
    });
  };
  assert.ok((await post({action:'status'},'wrong')).error);
  fs.writeFileSync(path.join(dir,'apps/web/AGENTS.md'),'Next dev generated');
  const expected=project.status().sha;project.baseline(base,expected);
  assert.throws(()=>project.baseline(base,expected));
  const snapshot=change(title,{text:'New'});
  let result=await post({action:'push',snapshot,expected});
  assert.deepEqual(result.files,[valuesFile]);assert.match(opened,/127.0.0.1:4040/);
  assert.equal(git('--git-dir='+bare,'rev-parse',branch),result.sha);
  assert.equal(git('--git-dir='+bare,'rev-parse','main'),original);
  assert.equal(JSON.parse(git('show','HEAD:'+valuesFile))['hero.title'],'New');
  assert.throws(()=>project.publish({snapshot,expected}));
  assert.deepEqual(project.publish({snapshot,expected:result.sha}).files,[]);
  fs.writeFileSync(path.join(bare,'hooks/pre-receive'),'#!/bin/sh\nexit 1\n',{mode:0o755});
  assert.throws(()=>project.publish({snapshot:base,expected:result.sha}));
  assert.equal(git('rev-parse','HEAD'),result.sha);
  assert.equal(fs.readFileSync(path.join(dir,valuesFile),'utf8').includes('New'),true);
  fs.unlinkSync(path.join(bare,'hooks/pre-receive'));
  project.publish({snapshot:base,expected:result.sha});
  assert.equal(git('rev-parse','HEAD^{tree}'),git('rev-parse',expected+'^{tree}'));
  const current=git('rev-parse','HEAD');
  const merged=git('commit-tree','HEAD^{tree}','-p',original,'-p',current,'-m','Merge studio');
  git('push','origin',merged+':main');
  const second=project.publish({snapshot,expected:current});
  assert.equal(git('rev-parse',second.sha+'^'),merged);
  assert.equal(git('--git-dir='+bare,'rev-parse','main'),merged);
  const other=git('commit-tree',original+'^{tree}','-p',merged,'-m','Other changes');
  git('push','origin',other+':main');
  assert.throws(()=>project.publish({snapshot:base,expected:second.sha}),/main обновилась/);
  fs.appendFileSync(path.join(dir,cssFile),'/* hand edit */');
  assert.throws(()=>project.publish({snapshot,expected:project.status().sha}),/ручные/);
});
test('Plugin reads three frames, binds once, and sends the changed title',async()=>{
  const p={id:'2:24',type:'PAGE'};
  let i=0;
  const roots=Object.values(map.frames).map(id=>{
    const root={id,parent:p,type:'FRAME'},n={parent:root,type:'TEXT',visible:true,id:'50:'+ ++i,x:10,y:15,opacity:1,
      characters:'ALEKSEI BAGMUT',fontSize:64,fontWeight:400,fills:[],letterSpacing:{unit:'PIXELS',value:1},lineHeight:{unit:'AUTO'}};
    root.findAll=()=>[n];return root;
  });
  const messages=[],calls=[];
  const figma={clientStorage:{setAsync:async()=>{}},ui:{postMessage:m=>messages.push(m)},showUI(){},
    getNodeByIdAsync:async id=>[p,...roots].find(n=>n.id===id),setCurrentPageAsync:async()=>{}};
  const fetch=async(url,o)=>{
    assert.equal(url,'http://localhost:47831/studio');
    const body=JSON.parse(o.body);calls.push(body);
    return {ok:true,json:async()=>({map,sha:'a'.repeat(40),base:body.snapshot})};
  };
  vm.runInNewContext(fs.readFileSync(new URL('./plugin/code.js',import.meta.url),'utf8'),{figma,__html__:'',fetch});
  await figma.ui.onmessage({type:'connect',key:'test'});
  await figma.ui.onmessage({type:'baseline'});
  roots[0].findAll()[0].characters='New';
  await figma.ui.onmessage({type:'push'});
  assert.deepEqual(messages.filter(m=>m.type==='error'),[]);
  assert.equal(calls[2].snapshot[title].text,'New');assert.equal(calls[1].snapshot[title].text,'ALEKSEI BAGMUT');
});
test('Pairing survives unavailable Figma storage and shows a useful error on failed scan',async()=>{
  const messages=[],page={id:'2:24',type:'PAGE'};
  const unavailable=async()=>{throw undefined};
  const figma={currentPage:page,clientStorage:{getAsync:unavailable,setAsync:unavailable},
    ui:{postMessage:m=>messages.push(m)},showUI(){},
    getNodeByIdAsync:async id=>id===page.id?page:{id,type:'FRAME',parent:page,findAll:()=>[]}};
  const fetch=async()=>({ok:true,json:async()=>({map,sha:'a'.repeat(40)})});
  vm.runInNewContext(fs.readFileSync(new URL('./plugin/code.js',import.meta.url),'utf8'),{figma,__html__:'',fetch});
  await figma.ui.onmessage({type:'connect'});
  assert.equal(messages[0].type,'pair');
  await figma.ui.onmessage({type:'connect',key:'manual'});
  assert.ok(messages.some(m=>m.type==='ready'));
  assert.equal(messages.at(-2).type,'note');
  figma.getNodeByIdAsync=unavailable;
  await figma.ui.onmessage({type:'connect',key:'manual'});
  assert.equal(messages.at(-2).type,'error');
  assert.match(messages.at(-2).data,/макеты/);
  assert.equal(messages.at(-1).type,'idle');
});
