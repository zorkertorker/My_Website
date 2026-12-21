const references = ["2:7","2:6","2:5","2:3","2:4","2:11","2:9","2:8","2:12","2:10","2:13","2:15","2:16","2:17","2:14","2:20","2:19","2:18","2:22","2:21","2:23","2:2","7:585","7:588","7:586","7:587","7:584"];
// Local Figma Design plugin. Only the Mac bridge has Git access.
figma.showUI(__html__,{width:402,height:559,themeColors:true});
const send=(type,data)=>figma.ui.postMessage({type,data});
function fail(m){throw new Error(m)};
const norm=s=>s.trim().replace(/\s+/g,' ').toLowerCase();
const round=x=>Math.round(x*100)/100;
let session,key,busy=false,bindings={},nodes={},moves=new Set();
async function request(action,body={}){
  let r;
  try{
    r=await fetch('http://localhost:47831/studio',{method:'POST',
      headers:{'Content-Type':'application/json','X-Studio-Key':key},
      body:JSON.stringify(Object.assign({action},body))});
  }catch(err){fail('Нет связи с Mac. Запусти Studio и проверь локальное подключение.')}
  let data;
  try{data=await r.json()}catch(err){fail('Не удалось прочитать ответ Studio. Перезапусти сервер на Mac.')}
  if(!r.ok)fail(data.error||'Ошибка соединения');
  return data;
}
function image(n){
  if(!Array.isArray(n.fills))return null;
  const list=n.fills.filter(p=>p.visible!==false&&p.type==='IMAGE');
  return list.length===1?list[0].imageHash:null;
}
function color(fills){
  if(!Array.isArray(fills))return;
  const list=fills.filter(p=>p.visible!==false);
  if(!list.length)return '#00000000';
  const p=list[0];
  if(list.length!==1||p.type!=='SOLID'||(p.boundVariables&&p.boundVariables.color))return;
  return '#'+[p.color.r,p.color.g,p.color.b,typeof p.opacity==='number'?p.opacity:1].map(x=>('0'+Math.round(x*255).toString(16)).slice(-2)).join('');
}
function button(n){
  let b=n.parent;
  for(let i=0;i<5 && b && b.type!=='PAGE';i++,b=b.parent){
    if(b.width>360||b.height>110)break;
    if((Array.isArray(b.strokes)&&b.strokes.length)||(Array.isArray(b.fills)&&b.fills.length))return b;
  }
  return n;
}
function inspectLayer(n,e){
  if(!n||n.removed||!n.visible)fail('Слой скрыт или удалён: '+e.label);
  const a=e.kind==='button'?button(n):n;
  const v={id:n.id,x:round(a.x),y:round(a.y),opacity:round(a.opacity)};
  if(['image','box','button'].includes(e.kind)){
    v.width=round(a.width);v.height=round(a.height);
    if(e.kind!=='box'&&typeof a.cornerRadius==='number')v.radius=round(a.cornerRadius);
  }
  if(e.kind==='image'){
    v.image=image(n);if(!v.image)fail('Выдели слой с одной картинкой: '+e.label);
  }else if(e.kind!=='box'){
    if(n.type!=='TEXT')fail('Выдели текстовый слой: '+e.label);
    if(e.kind!=='locked')v.text=n.characters;
    v.color=color(n.fills);
    if(typeof n.fontSize==='number')v.size=round(n.fontSize);
    if(typeof n.fontWeight==='number')v.weight=n.fontWeight;
    if(n.letterSpacing!==figma.mixed&&n.letterSpacing.unit==='PIXELS')v.spacing=round(n.letterSpacing.value);
    if(n.lineHeight!==figma.mixed&&n.lineHeight.unit==='PIXELS')v.leading=round(n.lineHeight.value);
    if(e.kind==='button'&&a!==n){v.background=color(a.fills);v.border=color(a.strokes)}
  }
  return JSON.parse(JSON.stringify(v));
}
function under(n,root){
  while(n&&n.type!=='PAGE'){if(n.id===root)return true;n=n.parent}
  return false;
}
function report(){
  send('ready',{frames:session.map.frames,keys:Object.keys(session.map.elements),bindings,moves:Array.from(moves),active:!!session.base,sha:session.sha});
}
async function scan(){
  const p=await figma.getNodeByIdAsync('2:24');
  if(!p||p.type!=='PAGE')return fail('Нужен файл Zorker-Torker и страница Redesign.');
  if(!figma.currentPage||figma.currentPage.id!==p.id)await figma.setCurrentPageAsync(p);
  const local={},found={};
  for(const [view,id] of Object.entries(session.map.frames)){
    const root=await figma.getNodeByIdAsync(id);
    if(!root||root.type!=='FRAME'||!root.parent||root.parent.id!==p.id)return fail('Не найден макет '+view+' на странице Redesign.');
    const children=root.findAll(n=>n.visible);
    for(const n of children)local[n.id]=n;
    if(session.base)continue;
    for(const [k,e] of Object.entries(session.map.elements)){
      if(e.manual)continue;
      let hits=children.filter(n=>e.kind==='image' ?
        image(n)&&n.name.includes(e.label.replace('.gif','-poster.png')) :
        n.type==='TEXT'&&norm(n.characters)===norm(e.label));
      if(e.first)hits=hits.sort((a,b)=>a.absoluteTransform[1][2]-b.absoluteTransform[1][2]).slice(0,1);
      if(hits.length===1)found[view+'/'+k]=hits[0].id;
    }
  }
  if(session.base)for(const [ref,n] of Object.entries(session.base))found[ref]=n.id;
  nodes=local;bindings=found;moves=new Set(session.moves||[]);
  report();
}
function snapshot(){
  const data={};
  for(const [ref,id] of Object.entries(bindings)){
    const [view,k]=ref.split('/'),n=nodes[id];
    if(!n||n.removed||!under(n,session.map.frames[view]))fail('Слой перенесён или удалён: '+ref);
    data[ref]=inspectLayer(n,session.map.elements[k]);
  }
  return data;
}
async function run(msg){
  if(msg.type==='connect'){
    session=null;
    key=msg.key;
    if(!key){
      try{key=await figma.clientStorage.getAsync('studio-pair')}
      catch(err){send('pair','Введи код вручную. Figma не смогла прочитать сохранённый код.');return}
    }
    if(!key){send('pair',null);return}
    const data=await request('status');
    send('note','Mac подключён. Проверяю три макета в Figma…');
    session=data;
    await scan();
    if(msg.key){
      try{await figma.clientStorage.setAsync('studio-pair',key)}
      catch(err){send('note','Mac подключён. При следующем запуске код нужно будет ввести заново.')}
    }
    return;
  }
  if(!session)fail('Подключись к Mac');
  if(msg.type==='bind'){
    const [view,k]=msg.ref.split('/');
    const sel=figma.currentPage.selection,n=sel[0];
    if(sel.length!==1||!under(n,session.map.frames[view]))fail('Выдели один слой нужного размера в Redesign.');
    if(Object.values(bindings).includes(n.id))fail('Слой уже связан.');
    if(session.base&&session.base[msg.ref])fail('Нельзя переназначить уже сохранённую связь.');
    const value=inspectLayer(n,session.map.elements[k]);
    if(session.base){
      const update=await request('extend',{expected:session.sha,ref:msg.ref,value});
      session.base=update.base;
    }
    nodes[n.id]=n;bindings[msg.ref]=n.id;report();
    send('note','Сохранена связь '+msg.ref+'. Теперь измени элемент в макете.');return;
  }
  if(msg.type==='jump'){
    const n=nodes[bindings[msg.ref]];
    if(!n||n.removed)fail('Нет привязки');
    figma.currentPage.selection=[n];figma.viewport.scrollAndZoomIntoView([n]);return;
  }
  if(msg.type==='move'){if(msg.on)moves.add(msg.ref);else moves.delete(msg.ref);return}
  if(msg.type==='hide'){
    const p=await figma.getNodeByIdAsync('0:1');
    if(!p||p.type!=='PAGE')return fail('Не найдена Website');
    await p.loadAsync();
    let count=0;
    for(const n of p.children){
      if((n.name==='Uploaded Image'&&references.includes(n.id))||(n.id==='3:2'&&n.name==='Aleksei Bagmut')){
        n.visible=!!msg.on;count++;
      }
    }
    send('note','Вспомогательные слои на Website: '+count);return;
  }
  const input={expected:session.sha,snapshot:snapshot(),moves:Array.from(moves)};
  if(msg.type==='baseline'&&!session.base){
    const data=await request('baseline',input);session.base=data.base;report();
    send('note','Исходное состояние сохранено на Mac. Теперь вноси правки.');return;
  }
  if(msg.type!=='push'||!session.base)fail('Сохрани исходное состояние');
  let result=await request('push',input);
  if(result.pending){
    const uploads={};let size=0;
    for(const hash of result.pending){
      if(!Object.values(input.snapshot).some(v=>v.image===hash))fail('Неизвестный ресурс');
      const im=figma.getImageByHash(hash);if(!im)fail('Изображение не найдено');
      const bytes=await im.getBytesAsync();size+=bytes.length;
      if(bytes.length>10*1024*1024||size>23*1024*1024)fail('Сожми изображения. До 10 МБ на файл, 23 МБ на отправку.');
      uploads[hash]=figma.base64Encode(bytes);
    }
    input.uploads=uploads;result=await request('push',input);
    if(result.pending)fail('Не все изображения получены.');
  }
  session.sha=result.sha;
  send('done',result);
}
figma.ui.onmessage=async msg=>{
  if(busy)return;busy=true;
  try{await run(msg)}catch(e){
    const fallback=msg.type==='connect'&&session?'Mac подключён. Не удалось прочитать макеты. Открой Redesign и повтори подключение.':'Ошибка плагина. Закрой его и запусти заново.';
    const raw=typeof e==='string'?e:e&&e.message;
    const message=typeof raw==='string'&&raw.trim()&&!['null','undefined'].includes(raw.trim())?raw:fallback;
    send('error',key?message.split(key).join('•••'):message);
  }
  finally{busy=false;send('idle',null)}
};
