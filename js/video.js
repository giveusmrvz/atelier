/* Atelier — module vidéo : projets, médias, timeline multipiste et prévisualisation */
(function(A){
'use strict';
const $=A.$, S=A.S, Store=A.Store;
let project=null, urls=new Map(), activeClip=null, busy=false, zoom=48, snapEnabled=true, dragState=null;
let audioContext=null, audioBuffers=new Map(), audioNodes=[], playRaf=0, playing=false, playStartedAt=0, playStartPos=0;
let previewBaseId='', previewLoadToken=0, overlayDragState=null;
const esc=A.esc, uid=A.uid;
const root=()=>$('#videoWorkspace');
const fmt=t=>{t=Math.max(0,Number(t)||0);const m=Math.floor(t/60),s=Math.floor(t%60),d=Math.floor((t%1)*10);return m+':'+String(s).padStart(2,'0')+'.'+d};
const duration=async file=>new Promise(resolve=>{
 const el=document.createElement(file.type.startsWith('audio/')?'audio':'video');
 const u=URL.createObjectURL(file);el.preload='metadata';el.onloadedmetadata=()=>{const d=Number.isFinite(el.duration)?el.duration:0;URL.revokeObjectURL(u);resolve(d)};
 el.onerror=()=>{URL.revokeObjectURL(u);resolve(0)};el.src=u;
});
function blank(){return {id:uid(),kind:'video',name:'Montage sans titre',space:S.space||'default',up:Date.now(),width:1920,height:1080,fps:30,clips:[],tracks:[{id:'v1',type:'video',name:'Vidéo 1',muted:false},{id:'a1',type:'audio',name:'Audio 1',muted:false}],playhead:0}}
function list(){return S.projects.filter(p=>p.kind==='video'&&!p.del&&(p.space||'default')===S.space).sort((a,b)=>(b.up||0)-(a.up||0))}
function showShell(){A.S.activeModule='video';root().hidden=false;$('#home').querySelectorAll(':scope > .cont,:scope > .block,:scope > .mobnav').forEach(x=>x.hidden=true);A.setSeg($('.modules'),b=>b.dataset.mod==='video')}
function back(){stopAudioNodes();A.S.activeModule='';project=null;activeClip=null;audioBuffers.clear();urls.forEach(URL.revokeObjectURL);urls.clear();root().hidden=true;$('#home').querySelectorAll(':scope > .cont,:scope > .block,:scope > .mobnav').forEach(x=>x.hidden=false);A.renderHome();A.setSeg($('.modules'),b=>b.dataset.mod==='carrousel')}
function save(){if(!project)return;project.up=Date.now();const i=S.projects.findIndex(p=>p.id===project.id);if(i<0)S.projects.push(project);else S.projects[i]=project;Store.put('projects',project).catch(e=>{console.error(e);A.toast('Enregistrement impossible. Vérifie ta connexion.')});}
function mediaFor(id){return S.media.find(m=>m.id===id)}
async function blobUrl(m){if(urls.has(m.id))return urls.get(m.id);const b=await Store.getBlob(m.path);const u=URL.createObjectURL(b);urls.set(m.id,u);return u}
function selected(){return project?.clips.find(c=>c.id===activeClip)||null}
// état de l'inspecteur : onglet actif, clip pour lequel l'onglet a été choisi, tiroir mobile ouvert
let inspTab='medias',tabClipId=null,drawerOpen=false;
function clipDuration(c){return Math.max(.1,(c.out??c.duration)-(c.in||0))}
function clipSpeed(c){return A.clamp(Number(c.speed)||1,.25,4)}
/* animations d'entrée et de sortie des textes (durée 0,6 s) */
const TITLE_ANIM_DUR=.6;
function easeOutBack(p){const c1=1.70158,c3=c1+1;return 1+c3*Math.pow(p-1,3)+c1*Math.pow(p-1,2)}
function titleAnimOf(c,local,length){
 const a=c.title?.anim||{},inK=a.in||'none',outK=a.out||'none',dur=Math.min(TITLE_ANIM_DUR,length/2);
 let dy=0,sc=1,op=1,reveal=1;
 if(inK!=='none'&&local<dur){
  const p=Math.min(1,Math.max(0,local/dur)),e=1-Math.pow(1-p,3);
  if(inK==='fondu')op*=p;
  if(inK==='monter'){dy+=(1-e)*15;op*=e}
  if(inK==='zoom'){sc*=Math.max(.001,easeOutBack(p));op*=e}
  if(inK==='rebond'){dy+=(easeOutBack(p)-1)*20;op*=Math.min(1,e*2)}
  if(inK==='lettres')reveal=e;
 }
 const remaining=length-local;
 if(outK!=='none'&&remaining<dur){
  const q=Math.min(1,Math.max(0,1-remaining/dur)),e=q*q*q;
  if(outK==='fondu')op*=1-q;
  if(outK==='monter'){dy-=e*15;op*=1-e}
  if(outK==='zoom'){sc*=1-.5*e;op*=1-e}
 }
 return {dy,sc,op,reveal};
}
/* position dans la source : avance normalement, ou recule (lecture à l'envers) */
function clipSourceTime(c,local){const sp=clipSpeed(c),inP=Number(c.in)||0,outP=Number(c.out??c.duration)||inP+.1;return c.reverse?A.clamp(outP-local*sp,inP,outP):inP+local*sp}
function timelineDuration(c){return clipDuration(c)/clipSpeed(c)}
function total(){return project?.clips.reduce((n,c)=>Math.max(n,(c.start||0)+timelineDuration(c)),0)||0}
function stopAudioNodes(){
 if(playRaf)cancelAnimationFrame(playRaf);playRaf=0;playing=false;
 audioNodes.forEach(n=>{try{n.source.stop()}catch(e){}try{n.source.disconnect();n.gain.disconnect()}catch(e){}});
 audioNodes=[];const player=$('#vplayer');if(player&&player.tagName==='VIDEO')player.pause();
}
function pauseTimeline(){
 if(playing&&audioContext&&project)project.playhead=Math.min(total(),playStartPos+Math.max(0,audioContext.currentTime-playStartedAt));
 stopAudioNodes();const v=$('#vplayer');if(v&&v.tagName==='VIDEO')v.pause();if(project)save();updatePlaybackUi();refreshKeyframeControls();
}
function resetTimeline(){
 pauseTimeline();if(!project)return;project.playhead=0;
 const c=selected(),m=c&&mediaFor(c.mid),v=$('#vplayer');
 if(v&&v.tagName==='VIDEO'&&m?.type.startsWith('video/')){try{v.currentTime=Math.max(0,c.in||0)}catch(e){}}
 save();updatePlaybackUi();refreshKeyframeControls();
}
function updatePlaybackUi(){
 if(!project||root().hidden)return;
 const line=root().querySelector('.vplayline'),meta=root().querySelector('.vpreview-meta span:last-child'),button=root().querySelector('[data-vplay]');
 if(line)line.style.left=(Math.max(0,project.playhead||0)*zoom)+'px';
 if(meta)meta.textContent=fmt(project.playhead||0)+' / '+fmt(Math.max(1,total()));
 if(button)button.textContent=playing?'Ⅱ Pause':'▶ Lecture';
}
async function decodeAudio(mid){
 if(audioBuffers.has(mid))return audioBuffers.get(mid);
 const task=(async()=>{
  const media=mediaFor(mid);if(!media)throw new Error('Fichier audio introuvable.');
  const blob=await Store.getBlob(media.path),bytes=await blob.arrayBuffer();
  const Ctx=window.AudioContext||window.webkitAudioContext;
  if(!Ctx)throw new Error('La lecture audio multipiste n’est pas prise en charge par ce navigateur.');
  audioContext ||= new Ctx();return audioContext.decodeAudioData(bytes.slice(0));
 })();
 audioBuffers.set(mid,task);
 try{return await task}catch(e){audioBuffers.delete(mid);throw e}
}
function audioEnvelope(c,elapsed,t){
 const length=timelineDuration(c),fi=A.clamp(Number(c.fadeIn)||0,0,length),fo=A.clamp(Number(c.fadeOut)||0,0,length),p=elapsed+t;
 let factor=1;if(fi>0)factor=Math.min(factor,p/fi);if(fo>0)factor=Math.min(factor,(length-p)/fo);
 return A.clamp(factor,0,1);
}
function ensureTrack(type){
 let track=project.tracks.find(t=>t.type===type);
 if(!track){const n=project.tracks.filter(t=>t.type===type).length+1;const name=type==='overlay'?'Visuels '+n:type==='audio'?'Audio '+n:'Vidéo '+n;track={id:uid(),type,name,muted:false,volume:1};project.tracks.push(track)}
 return track;
}
/* autocollants : emojis posés comme titres, sans fond, qui gardent la même mise en forme à l'aperçu et à l'export */
const STICKERS=['😀','😍','🔥','✨','❤️','⭐','👍','🎉','📍','💯','🌟','🌈'];
const stickerPanel=()=>'<div class="vpanel-title">Autocollants</div><div class="vstickers">'+STICKERS.map(s=>'<button type="button" class="vsticker" data-vsticker="'+s+'" aria-label="Ajouter '+s+'">'+s+'</button>').join('')+'</div>';
function addSticker(emoji){
 if(!project)return;
 const track=ensureTrack('overlay'),clip={id:uid(),mid:null,type:'title',track:track.id,start:Math.max(0,Number(project.playhead)||0),in:0,out:3,duration:3,speed:1,opacity:1,transitionIn:'zoom',transitionOut:'fade',transitionDuration:.35,effect:'none',brightness:100,saturation:100,title:{text:emoji,fontSize:150,color:'#ffffff',backgroundEnabled:false,align:'center',bold:true,x:50,y:40,width:40}};
 project.clips.push(clip);activeClip=clip.id;tabClipId=clip.id;save();render();A.toast('Autocollant ajouté');
}
function addTitle(){
 if(!project)return;
 const track=ensureTrack('overlay'),clip={id:uid(),mid:null,type:'title',track:track.id,start:Math.max(0,Number(project.playhead)||0),in:0,out:5,duration:5,speed:1,opacity:1,transitionIn:'fade',transitionOut:'fade',transitionDuration:.45,effect:'none',brightness:100,saturation:100,title:{text:'Ton titre',fontSize:58,color:'#ffffff',background:'#171512',backgroundEnabled:false,align:'center',bold:true,x:50,y:50,width:82}};
 project.clips.push(clip);activeClip=clip.id;save();render();
}
function baseClipAt(time){
 if(!project)return null;
 const candidates=project.clips.filter(c=>{
  const track=project.tracks.find(t=>t.id===c.track),m=mediaFor(c.mid);
  return track?.type==='video'&&m&&(m.type.startsWith('video/')||m.type.startsWith('image/'))&&time>=(c.start||0)-.02&&time<(c.start||0)+timelineDuration(c);
 }).sort((a,b)=>(b.start||0)-(a.start||0));
 if(candidates.length)return candidates[0];
 const current=selected(),track=current&&project.tracks.find(t=>t.id===current.track),m=current&&mediaFor(current.mid);
 if(current&&track?.type==='video'&&m&&(m.type.startsWith('video/')||m.type.startsWith('image/')))return current;
 return project.clips.filter(c=>project.tracks.find(t=>t.id===c.track)?.type==='video'&&mediaFor(c.mid)).sort((a,b)=>(a.start||0)-(b.start||0))[0]||null;
}
function effectFilter(c){
 const presets={none:'',vivid:'contrast(1.12) saturate(1.28)',mono:'grayscale(1) contrast(1.08)',vintage:'sepia(.32) contrast(1.06) saturate(.82)',soft:'brightness(1.06) contrast(.94) saturate(.88)'};
 const b=A.clamp(Number(c?.brightness??100),40,180),s=A.clamp(Number(c?.saturation??100),0,200),ct=A.clamp(Number(c?.contrast??100),60,140);
 return [presets[c?.effect]||'','brightness('+b+'%)','saturate('+s+'%)','contrast('+ct+'%)'].filter(Boolean).join(' ');
}
const VISUAL_KEYS=['x','y','scale','opacity','rotation'];
function visualBase(c){
 return {x:A.clamp(Number(c.x??c.title?.x??50),0,100),y:A.clamp(Number(c.y??c.title?.y??50),0,100),scale:A.clamp(Number(c.scale??1),.1,3),opacity:A.clamp(Number(c.opacity??1),0,1),rotation:A.clamp(Number(c.rotation??0),-360,360)};
}
function visualLocalTime(c,absolute=project?.playhead||0){return A.clamp((Number(absolute)||0)-(Number(c.start)||0),0,timelineDuration(c))}
function visualAt(c,absolute=project?.playhead||0){
 const base=visualBase(c),frames=Array.isArray(c.keyframes)?c.keyframes.filter(k=>Number.isFinite(Number(k.time))).slice().sort((a,b)=>a.time-b.time):[];
 if(!frames.length)return base;
 const local=visualLocalTime(c,absolute),read=k=>Object.fromEntries(VISUAL_KEYS.map(key=>{const lo=key==='scale'?.1:key==='opacity'?0:key==='rotation'?-360:0,hi=key==='scale'?3:key==='opacity'?1:key==='rotation'?360:100;return [key,A.clamp(Number(k[key]??base[key]),lo,hi)]}));
 if(local<=Number(frames[0].time))return {...base,...read(frames[0])};
 if(local>=Number(frames[frames.length-1].time))return {...base,...read(frames[frames.length-1])};
 for(let i=0;i<frames.length-1;i++){
  const left=frames[i],right=frames[i+1],lt=Number(left.time),rt=Number(right.time);
  if(local>=lt&&local<=rt){const t=rt===lt?1:(local-lt)/(rt-lt),a=read(left),b=read(right),out={};VISUAL_KEYS.forEach(key=>out[key]=a[key]+(b[key]-a[key])*t);return {...base,...out}}
 }
 return base;
}
function keyframeAt(c,absolute=project?.playhead||0){
 const local=visualLocalTime(c,absolute);
 return (c.keyframes||[]).find(k=>Math.abs(Number(k.time)-local)<=.035)||null;
}
function writeVisualBase(c,changes){
 Object.entries(changes).forEach(([key,value])=>{
  if(key==='x'||key==='y'){if(c.type==='title'){c.title ||= {};c.title[key]=A.clamp(value,0,100)}else c[key]=A.clamp(value,0,100)}
  else if(key==='scale')c.scale=A.clamp(value,.1,3);
  else if(key==='opacity')c.opacity=A.clamp(value,0,1);
  else if(key==='rotation')c.rotation=A.clamp(value,-360,360);
 });
}
function setVisualValues(c,changes,absolute=project?.playhead||0){
 if(Array.isArray(c.keyframes)&&c.keyframes.length){
  const local=visualLocalTime(c,absolute),current=visualAt(c,absolute),time=Number(local.toFixed(2));
  let frame=keyframeAt(c,absolute);
  if(!frame){frame={time,...current};c.keyframes.push(frame);c.keyframes.sort((a,b)=>a.time-b.time)}
  Object.entries(changes).forEach(([key,value])=>{if(VISUAL_KEYS.includes(key))frame[key]=key==='x'||key==='y'?A.clamp(value,0,100):key==='scale'?A.clamp(value,.1,3):key==='opacity'?A.clamp(value,0,1):A.clamp(value,-360,360)});
 }else writeVisualBase(c,changes);
}
function addKeyframe(c,absolute=project?.playhead||0){
 const time=Number(visualLocalTime(c,absolute).toFixed(2)),state=visualAt(c,absolute);c.keyframes ||= [];
 let frame=keyframeAt(c,absolute);if(!frame){frame={time,...state};c.keyframes.push(frame)}else Object.assign(frame,{time,...state});
 c.keyframes.sort((a,b)=>a.time-b.time);return frame;
}
function removeCurrentKeyframe(c,absolute=project?.playhead||0){
 const frame=keyframeAt(c,absolute);if(!frame)return false;c.keyframes=c.keyframes.filter(k=>k!==frame);return true;
}
function navigateKeyframe(c,direction){
 const frames=(c.keyframes||[]).slice().sort((a,b)=>a.time-b.time),local=visualLocalTime(c);if(!frames.length)return false;
 const target=direction<0?frames.filter(k=>Number(k.time)<local-.035).pop():frames.find(k=>Number(k.time)>local+.035);
 if(!target)return false;project.playhead=(Number(c.start)||0)+Number(target.time);save();render();return true;
}
function refreshKeyframeControls(){
 const c=selected();if(!c||!root().querySelector('#vkeyX'))return;
 const state=visualAt(c,project.playhead||0),local=visualLocalTime(c,project.playhead||0),frames=(c.keyframes||[]).slice().sort((a,b)=>a.time-b.time),at=!!keyframeAt(c,project.playhead||0);
 const values={vkeyX:Math.round(state.x),vkeyY:Math.round(state.y),vkeyScale:Math.round(state.scale*100),vkeyOpacity:Math.round(state.opacity*100),vkeyRotation:Math.round(state.rotation)};
 Object.entries(values).forEach(([id,value])=>{const input=$('#'+id),label=$('#'+id+'Label');if(input)input.value=value;if(label)label.textContent=id==='vkeyRotation'?value+'°':value+' %'});
 const add=$('[data-vkey-add]'),remove=$('[data-vkey-delete]'),prev=$('[data-vkey-prev]'),next=$('[data-vkey-next]'),status=$('[data-vkey-status]');
 if(add)add.textContent='＋ '+(at?'Mettre à jour':'Ajouter une image clé');
 if(remove)remove.disabled=!at;
 if(prev)prev.disabled=!frames.some(k=>Number(k.time)<local-.035);
 if(next)next.disabled=!frames.some(k=>Number(k.time)>local+.035);
 if(status)status.textContent=frames.length+' image(s) clé · position '+fmt(local)+' dans le clip. Déplace la tête de lecture puis modifie les valeurs pour créer une animation.';
}
function visualMotion(c,time){
 const length=timelineDuration(c),local=A.clamp(time-(c.start||0),0,length),d=A.clamp(Number(c.transitionDuration??.45),0,Math.min(3,length)),state=visualAt(c,time);
 const ta=c.type==='title'?titleAnimOf(c,local,length):{dy:0,sc:1,op:1,reveal:1};
 let opacity=1,slideX=0,transitionScale=1;
 const apply=(kind,p,enter)=>{if(kind==='fade')opacity*=p;if(kind==='slide')slideX+=(enter?1:-1)*(1-p)*22;if(kind==='zoom')transitionScale*=enter?.88+.12*p:1+.12*(1-p)};
 if(d>0&&c.transitionIn&&c.transitionIn!=='none'&&local<d)apply(c.transitionIn,local/d,true);
 const remaining=length-local;
 if(d>0&&c.transitionOut&&c.transitionOut!=='none'&&remaining<d)apply(c.transitionOut,remaining/d,false);
 return {...state,opacity:A.clamp(state.opacity*opacity*ta.op,0,1),slideX,dy:ta.dy,reveal:ta.reveal,scale:state.scale*transitionScale*ta.sc};
}
function overlayStyle(c){
 const x=A.clamp(Number(c.x??c.title?.x??50),0,100),y=A.clamp(Number(c.y??c.title?.y??50),0,100);
 if(c.type==='title'){
  const t=c.title||{},size=A.clamp(Number(t.fontSize)||58,14,140),width=A.clamp(Number(t.width)||82,15,100);
  const color=/^#[0-9a-f]{6}$/i.test(t.color||'')?t.color:'#ffffff',bg=/^#[0-9a-f]{6}$/i.test(t.background||'')?t.background:'#171512';
  return 'left:'+x+'%;top:'+y+'%;width:'+width+'%;font-size:clamp(13px,'+(size/9)+'cqw,'+size+'px);color:'+color+';background:'+(t.backgroundEnabled?bg:'transparent')+';font-weight:'+(t.bold===false?500:800)+';text-align:'+(['left','center','right'].includes(t.align)?t.align:'center')+';filter:'+effectFilter(c)+';';
 }
 return 'left:'+x+'%;top:'+y+'%;width:'+A.clamp(Number(c.width)||42,10,100)+'%;filter:'+effectFilter(c)+';';
}
function renderPreviewOverlays(){
 const box=$('#vpreviewOverlays');if(!box||!project)return;
 box.innerHTML=project.clips.filter(c=>c.type==='title'||c.type==='image').map(c=>{
  if(c.type==='title')return '<button type="button" class="voverlay-item vtitle-item" data-overlay-clip="'+esc(c.id)+'" style="'+overlayStyle(c)+'" aria-label="Déplacer le titre">'+esc(c.title?.text||'Ton titre')+'</button>';
  const m=mediaFor(c.mid);
  return '<button type="button" class="voverlay-item vimage-item" data-overlay-clip="'+esc(c.id)+'" style="'+overlayStyle(c)+'" aria-label="Déplacer '+esc(m?.name||'image')+'"><img data-overlay-mid="'+esc(c.mid)+'" alt=""></button>';
 }).join('');
 box.querySelectorAll('[data-overlay-mid]').forEach(img=>{
  const m=mediaFor(img.dataset.overlayMid);if(m)blobUrl(m).then(url=>{if(img.isConnected)img.src=url}).catch(e=>console.warn('overlay image',e));
 });
 updatePreviewMotion(project.playhead||0);
}
function updatePreviewMotion(time){
 const box=$('#vpreviewOverlays');
 if(box&&project)box.querySelectorAll('[data-overlay-clip]').forEach(el=>{
  const c=project.clips.find(x=>x.id===el.dataset.overlayClip);if(!c)return;
  const local=time-(c.start||0),active=local>=0&&local<timelineDuration(c),motion=visualMotion(c,time);
  el.hidden=!active;el.style.opacity=active?motion.opacity:0;
  el.style.left=motion.x+'%';el.style.top=(motion.y+(motion.dy||0))+'%';
  if(c.type==='title'){const full=String(c.title?.text||'Ton titre'),shown=motion.reveal<1?full.slice(0,Math.round(full.length*motion.reveal)):full;if(el.textContent!==shown)el.textContent=shown}
  el.style.width=(c.type==='title'?A.clamp(Number(c.title?.width)||82,15,100):A.clamp(Number(c.width)||42,10,100))+'%';
  el.style.transform='translate(calc(-50% + '+motion.slideX+'%), -50%) scale('+motion.scale+') rotate('+motion.rotation+'deg)';
  el.style.pointerEvents=playing?'none':'auto';
 });
 const base=baseClipAt(time),v=$('#vplayer'),im=$('#vstill');
 if(base){const m=mediaFor(base.mid),motion=visualMotion(base,time),el=m?.type.startsWith('video/')?v:im;if(el){
  el.style.opacity=motion.opacity;el.style.left=motion.x+'%';el.style.top=motion.y+'%';el.style.right='auto';el.style.bottom='auto';
  el.style.transform='translate(calc(-50% + '+motion.slideX+'%), -50%) scale('+motion.scale+') rotate('+motion.rotation+'deg) scaleX('+(base.mirror?-1:1)+')';
  el.style.filter=effectFilter(base);
 }}
}
async function setBasePreview(clip,time,autoplay=false){
 const v=$('#vplayer'),im=$('#vstill'),placeholder=$('#vplaceholder');
 if(!v||!im)return;
 const token=++previewLoadToken;
 if(!clip){previewBaseId='';v.hidden=true;v.pause();im.hidden=true;if(placeholder)placeholder.hidden=false;return}
 const media=mediaFor(clip.mid);if(!media){v.hidden=true;v.pause();im.hidden=true;if(placeholder)placeholder.hidden=false;return}
 const isVideo=media.type.startsWith('video/'),target=isVideo?v:im,other=isVideo?im:v,changed=previewBaseId!==clip.id;
 previewBaseId=clip.id;
 try{
  const url=await blobUrl(media);
  if(!project||root().hidden||!target.isConnected||token!==previewLoadToken)return;
  target.hidden=false;other.hidden=true;if(placeholder)placeholder.hidden=true;
  const needsLoad=target.dataset.clipId!==clip.id;
  if(needsLoad){target.dataset.clipId=clip.id;target.src=url;if(isVideo)target.load()}
  const local=A.clamp((Number(time)||0)-(clip.start||0),0,timelineDuration(clip)),wanted=clipSourceTime(clip,local);
  if(isVideo){
   target.playbackRate=clipSpeed(clip);const track=project.tracks.find(t=>t.id===clip.track);
   target.muted=!!(clip.muted||track?.muted||clip.reverse);
   target.volume=A.clamp(Number(clip.volume??1),0,1)*A.clamp(Number(track?.volume??1),0,1)*A.clamp(Number(project.masterVolume??1),0,1);
   const seek=()=>{if(target.dataset.clipId!==clip.id)return;try{target.currentTime=wanted}catch(e){}if(autoplay&&!clip.reverse)target.play().catch(()=>{})};
   if(needsLoad)target.onloadedmetadata=seek;else if(changed||Math.abs((target.currentTime||0)-wanted)>.35)seek();
   if(!autoplay)target.pause();
  }else v.pause();
  updatePreviewMotion(time);
 }catch(e){if(token===previewLoadToken)console.warn('preview base',e)}
}
async function playTimeline(){
 if(!project||playing)return;
 const Ctx=window.AudioContext||window.webkitAudioContext;
 if(!Ctx){A.toast('La lecture audio multipiste n’est pas disponible dans ce navigateur.',5000);return}
 audioContext ||= new Ctx();const ctx=audioContext,resume=ctx.state==='suspended'?ctx.resume():Promise.resolve();
 let from=A.clamp(Number(project.playhead)||0,0,total());if(from>=total()-.03)from=0;
 stopAudioNodes();project.playhead=from;
 const audioClips=project.clips.filter(c=>{
  const track=project.tracks.find(t=>t.id===c.track);
  return track?.type==='audio'&&!track.muted&&!c.muted&&(c.start||0)+timelineDuration(c)>from;
 });
 try{
  const buffers=await Promise.all(audioClips.map(c=>decodeAudio(c.mid)));await resume;const now=ctx.currentTime;
  audioClips.forEach((c,i)=>{
   const track=project.tracks.find(t=>t.id===c.track),buffer=buffers[i],speed=clipSpeed(c),elapsed=Math.max(0,from-(c.start||0));
   const offset=(Number(c.in)||0)+elapsed*speed,end=Math.min(Number(c.out??c.duration)||buffer.duration,buffer.duration);
   const sourceDuration=Math.max(0,end-offset),remaining=Math.min(timelineDuration(c)-elapsed,sourceDuration/speed);
   if(sourceDuration<=.02||remaining<=.02)return;
   const source=ctx.createBufferSource(),gain=ctx.createGain(),base=A.clamp(Number(c.volume??1),0,1)*A.clamp(Number(track.volume??1),0,1)*A.clamp(Number(project.masterVolume??1),0,1);
   source.buffer=buffer;source.playbackRate.value=speed;source.connect(gain);gain.connect(ctx.destination);
   const curve=new Float32Array(64);for(let j=0;j<curve.length;j++)curve[j]=base*audioEnvelope(c,elapsed,remaining*j/(curve.length-1));
   const when=now+Math.max(0,(c.start||0)-from);
   try{gain.gain.setValueCurveAtTime(curve,when,Math.max(.02,remaining))}catch(e){gain.gain.setValueAtTime(curve[0],when)}
   source.start(when,offset,sourceDuration);audioNodes.push({source,gain});
  });
  const selectedClip=baseClipAt(from),selectedMedia=selectedClip&&mediaFor(selectedClip.mid),videoEl=$('#vplayer'),selectedTrack=selectedClip&&project.tracks.find(t=>t.id===selectedClip.track);
  if(videoEl&&videoEl.tagName==='VIDEO'&&selectedMedia?.type.startsWith('video/')){
   const offset=from-(selectedClip.start||0);
   if(offset>=0&&offset<timelineDuration(selectedClip)){
    videoEl.muted=!!(selectedClip.muted||selectedTrack?.muted);
    videoEl.volume=A.clamp(Number(selectedClip.volume??1),0,1)*A.clamp(Number(selectedTrack?.volume??1),0,1)*A.clamp(Number(project.masterVolume??1),0,1)*audioEnvelope(selectedClip,offset,0);
    videoEl.playbackRate=clipSpeed(selectedClip);
    try{videoEl.currentTime=(Number(selectedClip.in)||0)+offset*clipSpeed(selectedClip);videoEl.play().catch(()=>{})}catch(e){}
   }
  }else if(videoEl&&videoEl.tagName==='AUDIO')videoEl.pause();
  playing=true;playStartPos=from;playStartedAt=ctx.currentTime;
  const tick=()=>{
   if(!playing||!project)return;
   const pos=playStartPos+Math.max(0,ctx.currentTime-playStartedAt);project.playhead=Math.min(total(),pos);updatePreviewMotion(pos);const previewClip=baseClipAt(pos);if((previewClip?.id||'')!==previewBaseId)setBasePreview(previewClip,pos,true);
   const c=baseClipAt(pos),m=c&&mediaFor(c.mid),v=$('#vplayer'),track=c&&project.tracks.find(t=>t.id===c.track);
   if(v&&v.tagName==='VIDEO'&&m?.type.startsWith('video/')){
    const local=pos-(c.start||0),durationOnTimeline=timelineDuration(c);
    if(local>=0&&local<durationOnTimeline&&v.readyState>=1){
     const wanted=clipSourceTime(c,local);
     v.muted=!!(c.muted||track?.muted||c.reverse);
     v.volume=A.clamp(Number(c.volume??1),0,1)*A.clamp(Number(track?.volume??1),0,1)*A.clamp(Number(project.masterVolume??1),0,1)*audioEnvelope(c,local,0);
     if(c.reverse){if(!v.paused)v.pause();if(Math.abs(v.currentTime-wanted)>.05){try{v.currentTime=wanted}catch(e){}}}
     else{if(Math.abs(v.currentTime-wanted)>.22){try{v.currentTime=wanted}catch(e){}}if(v.paused)v.play().catch(()=>{})}
    }else if(!v.paused)v.pause();
   }
   updatePlaybackUi();
   if(pos>=total()){project.playhead=total();stopAudioNodes();if(v&&v.tagName==='VIDEO')v.pause();save();updatePlaybackUi();refreshKeyframeControls();return}
   playRaf=requestAnimationFrame(tick);
  };
  updatePlaybackUi();playRaf=requestAnimationFrame(tick);
 }catch(e){stopAudioNodes();console.error('Lecture audio multipiste',e);A.toast('Lecture audio impossible : '+(e.message||'fichier illisible'),6000)}
}
function render(){
 if(!project){
  root().innerHTML='<div class="vhome-head"><div><span class="mono">ATELIER · STUDIO VIDÉO</span><h1 class="serif">Tes montages</h1><p>Un espace dédié à la création et au montage vidéo.</p></div><button class="btn primary big" data-vnew>＋ Nouveau montage</button></div><div class="vproject-grid">'+(list().map(p=>'<button class="vproject" data-vopen="'+esc(p.id)+'"><span class="vproject-art">▶</span><b>'+esc(p.name)+'</b><small>'+p.clips.length+' média(s) · Modifié '+A.ago(p.up)+'</small></button>').join('')||'<div class="vempty"><span>◫</span><b>Ton espace vidéo est prêt.</b><p>Crée un montage pour commencer à importer tes vidéos, sons et musiques.</p></div>')+'</div>';return;
 }
 const clip=selected(),media=clip&&mediaFor(clip.mid),clipTrack=clip&&project.tracks.find(t=>t.id===clip.track);
 const audioSelected=!!(clip&&(media?.type.startsWith('audio/')||media?.type.startsWith('video/')));
 const visualSelected=!!(clip&&(clip.type==='title'||clip.type==='image'||media?.type.startsWith('video/')||media?.type.startsWith('image/')));
 const visualState=visualSelected?visualAt(clip,project.playhead||0):null,keyFrames=visualSelected?(clip.keyframes||[]).slice().sort((a,b)=>a.time-b.time):[],keyCount=keyFrames.length,atKeyframe=visualSelected?!!keyframeAt(clip,project.playhead||0):false,keyLocal=visualSelected?visualLocalTime(clip,project.playhead||0):0,canPrev=keyFrames.some(k=>Number(k.time)<keyLocal-.035),canNext=keyFrames.some(k=>Number(k.time)>keyLocal+.035);
 const base=baseClipAt(project.playhead||0),baseMedia=base&&mediaFor(base.mid);
 const len=Math.max(10,total(),project.playhead||0),scale=zoom,width=Math.max(760,len*scale+80);
 const ruler=Array.from({length:Math.ceil(len/5)+1},(_,i)=>'<span style="left:'+(i*5*scale)+'px">'+fmt(i*5)+'</span>').join('');
 const tracks=project.tracks.map(t=>{
  const clips=project.clips.filter(c=>c.track===t.id).map(c=>{
   const m=mediaFor(c.mid),label=c.type==='title'?(c.title?.text||'Titre'):m?.name||'Média';
   const klass=c.type==='title'||c.type==='image'?'overlay':t.type,marks=(c.keyframes||[]).map(k=>'<i class="vkey-mark" style="left:'+A.clamp(Number(k.time)/Math.max(.1,timelineDuration(c))*100,0,100)+'%"></i>').join('');
   return '<div class="vclip '+(c.id===activeClip?'selected':'')+' '+klass+'" data-vclip="'+c.id+'" style="left:'+((c.start||0)*scale)+'px;width:'+Math.max(34,timelineDuration(c)*scale)+'px">'+marks+'<span class="vtrim left" data-edge="left" title="Rogner le début"></span><b>'+esc(label)+'</b><small>'+fmt(timelineDuration(c))+'</small><span class="vtrim right" data-edge="right" title="Rogner la fin"></span></div>';
  }).join('');
  return '<div class="vtrack '+t.type+'"><div class="vtrack-label"><b>'+esc(t.name)+'</b><small>'+t.type.toUpperCase()+'</small>'+(t.type==='audio'?'<button class="vtrack-mute" data-vtrack-mute="'+t.id+'">'+(t.muted?'Son coupé':'Son actif')+'</button>':'')+'<button class="vtrack-remove" data-vtrack-remove="'+t.id+'" title="Supprimer cette piste" aria-label="Supprimer '+esc(t.name)+'">×</button></div><div class="vtrack-lane" data-track="'+t.id+'" style="width:'+width+'px">'+clips+'</div></div>';
 }).join('');
 const TANIM_IN=[['none','Aucune'],['fondu','Fondu'],['monter','Monter'],['zoom','Zoom'],['rebond','Rebond'],['lettres','Machine à écrire']],TANIM_OUT=[['none','Aucune'],['fondu','Fondu'],['monter','Monter'],['zoom','Zoom']];
const animOpts=(list,cur)=>list.map(([k,l])=>'<option value="'+k+'" '+(cur===k?'selected':'')+'>'+l+'</option>').join('');
const titleControls=clip?.type==='title'
  ?'<div class="vpanel-title">Texte du titre</div><label class="vfield">Contenu<textarea id="vtitleText" rows="3">'+esc(clip.title?.text||'Ton titre')+'</textarea></label><label class="vfield">Taille du texte<input class="vrange" id="vtitleSize" type="range" min="18" max="120" value="'+Number(clip.title?.fontSize||58)+'"></label><label class="vfield">Couleur<input id="vtitleColor" type="color" value="'+(clip.title?.color||'#ffffff')+'"></label><label class="vfield">Alignement<select id="vtitleAlign"><option value="left" '+(clip.title?.align==='left'?'selected':'')+'>Gauche</option><option value="center" '+(!clip.title?.align||clip.title?.align==='center'?'selected':'')+'>Centré</option><option value="right" '+(clip.title?.align==='right'?'selected':'')+'>Droite</option></select></label><label class="vcheck"><input id="vtitleBg" type="checkbox" '+(clip.title?.backgroundEnabled?'checked':'')+'> Fond derrière le texte</label><label class="vfield">Couleur du fond<input id="vtitleBackground" type="color" value="'+(clip.title?.background||'#171512')+'"></label>'
  : '';
 const titleAnimControls=clip?.type==='title'
  ?'<div class="vpanel-title">Animation du titre</div><label class="vfield">Animation d’entrée<select id="vtitleAnimIn">'+animOpts(TANIM_IN,clip.title?.anim?.in||'none')+'</select></label><label class="vfield">Animation de sortie<select id="vtitleAnimOut">'+animOpts(TANIM_OUT,clip.title?.anim?.out||'none')+'</select></label>'
  : '';
 const imageControls=clip?.type==='image'
  ?'<div class="vpanel-title">Image superposée</div><label class="vfield">Largeur<input class="vrange" id="vimageWidth" type="range" min="10" max="100" value="'+Math.round(clip.width||42)+'"></label><label class="vfield">Opacité<input class="vrange" id="vimageOpacity" type="range" min="0" max="100" value="'+Math.round(Number(clip.opacity??1)*100)+'"></label><p class="vhelp">Déplace directement l’image dans l’aperçu, au doigt ou à la souris.</p>'
  : '';
 const visualControls=visualSelected
  ?'<div class="vpanel-title">Effets visuels</div><label class="vfield">Préréglage<select id="veffect"><option value="none" '+(!clip.effect||clip.effect==='none'?'selected':'')+'>Original</option><option value="vivid" '+(clip.effect==='vivid'?'selected':'')+'>Vif</option><option value="mono" '+(clip.effect==='mono'?'selected':'')+'>Noir et blanc</option><option value="vintage" '+(clip.effect==='vintage'?'selected':'')+'>Vintage</option><option value="soft" '+(clip.effect==='soft'?'selected':'')+'>Doux</option></select></label><label class="vfield">Luminosité<input class="vrange" id="vbrightness" type="range" min="40" max="180" value="'+Math.round(Number(clip.brightness??100))+'"></label><label class="vfield">Saturation<input class="vrange" id="vsaturation" type="range" min="0" max="200" value="'+Math.round(Number(clip.saturation??100))+'"></label><label class="vfield">Contraste<input class="vrange" id="vcontrast" type="range" min="60" max="140" value="'+Math.round(Number(clip.contrast??100))+'"></label><button class="btn soft" data-vclip-mirror>'+(clip.mirror?'Annuler le miroir':'Miroir horizontal')+'</button>'+(media?.type.startsWith('video/')?'<button class="btn soft" data-vreverse>'+(clip.reverse?'Lecture normale':'Lecture à l’envers')+'</button><button class="btn soft" data-vfreeze>Figer l’image</button>':'')+'<div class="vpanel-title">Transitions</div><label class="vfield">Entrée<select id="vtransitionin">'+['none','fade','slide','zoom'].map(n=>'<option value="'+n+'" '+((clip.transitionIn||'fade')===n?'selected':'')+'>'+({none:'Aucune',fade:'Fondu',slide:'Glissement',zoom:'Zoom'}[n])+'</option>').join('')+'</select></label><label class="vfield">Sortie<select id="vtransitionout">'+['none','fade','slide','zoom'].map(n=>'<option value="'+n+'" '+((clip.transitionOut||'fade')===n?'selected':'')+'>'+({none:'Aucune',fade:'Fondu',slide:'Glissement',zoom:'Zoom'}[n])+'</option>').join('')+'</select></label><label class="vfield">Durée de transition (s)<input id="vtransitionduration" type="number" min="0" max="3" step=".1" value="'+Number(clip.transitionDuration??.45)+'"></label>'
  : '';
 const animationControls=visualSelected
  ?'<div class="vpanel-title">Animation · Images clés</div><div class="vkey-actions"><button class="btn soft" data-vkey-add>＋ '+(atKeyframe?'Mettre à jour':'Ajouter une image clé')+'</button><button class="btn soft" data-vkey-prev '+(!canPrev?'disabled':'')+' aria-label="Image clé précédente">‹</button><button class="btn soft" data-vkey-next '+(!canNext?'disabled':'')+' aria-label="Image clé suivante">›</button><button class="btn soft danger" data-vkey-delete '+(!atKeyframe?'disabled':'')+' aria-label="Supprimer l’image clé actuelle">×</button></div><p class="vhelp" data-vkey-status>'+keyCount+' image(s) clé · position '+fmt(visualLocalTime(clip,project.playhead||0))+' dans le clip. Déplace la tête de lecture puis modifie les valeurs pour créer une animation.</p><label class="vfield">Position X <output id="vkeyXLabel">'+Math.round(visualState.x)+' %</output><input class="vrange" id="vkeyX" type="range" min="0" max="100" step="1" value="'+Math.round(visualState.x)+'"></label><label class="vfield">Position Y <output id="vkeyYLabel">'+Math.round(visualState.y)+' %</output><input class="vrange" id="vkeyY" type="range" min="0" max="100" step="1" value="'+Math.round(visualState.y)+'"></label><label class="vfield">Taille <output id="vkeyScaleLabel">'+Math.round(visualState.scale*100)+' %</output><input class="vrange" id="vkeyScale" type="range" min="10" max="300" step="1" value="'+Math.round(visualState.scale*100)+'"></label><label class="vfield">Opacité <output id="vkeyOpacityLabel">'+Math.round(visualState.opacity*100)+' %</output><input class="vrange" id="vkeyOpacity" type="range" min="0" max="100" step="1" value="'+Math.round(visualState.opacity*100)+'"></label><label class="vfield">Rotation <output id="vkeyRotationLabel">'+Math.round(visualState.rotation)+'°</output><input class="vrange" id="vkeyRotation" type="range" min="-180" max="180" step="1" value="'+Math.round(visualState.rotation)+'"></label>'
  : '';
 const audioControls=audioSelected
  ?'<div class="vpanel-title">Réglages audio</div><button class="btn soft" data-vclip-mute>'+(clip.muted?'Activer le son':'Couper le son du clip')+'</button><label class="vfield">Volume du clip <output id="vvolumeLabel">'+Math.round(Number(clip.volume??1)*100)+' %</output><input class="vrange" id="vvolume" type="range" min="0" max="100" step="1" value="'+Math.round(Number(clip.volume??1)*100)+'"></label><label class="vfield">Fondu entrant (s)<input id="vfadein" type="number" min="0" max="'+timelineDuration(clip).toFixed(1)+'" step=".1" value="'+(Number(clip.fadeIn)||0)+'"></label><label class="vfield">Fondu sortant (s)<input id="vfadeout" type="number" min="0" max="'+timelineDuration(clip).toFixed(1)+'" step=".1" value="'+(Number(clip.fadeOut)||0)+'"></label><label class="vfield">Volume de la piste <output id="vtrackvolumeLabel">'+Math.round(Number(clipTrack?.volume??1)*100)+' %</output><input class="vrange" id="vtrackvolume" type="range" min="0" max="100" step="1" value="'+Math.round(Number(clipTrack?.volume??1)*100)+'"></label><p class="vhelp">Les fondus sont appliqués à la lecture. Les réglages sont conservés dans le projet.</p>'
  : '';
 if(clip&&clip.id!==tabClipId){tabClipId=clip.id;if(inspTab==='medias')inspTab='clip'}
 const hint=t=>'<div class="vselection-hint">'+t+'</div>';
 const noClip=hint('Sélectionne un clip dans la timeline pour régler son apparence, son découpage ou son son.');
 const tabsEff=clip?inspTab:'medias';
 const pane=(key,body)=>'<div class="vpane" data-vpane="'+key+'"'+(key===tabsEff?'':' hidden')+'>'+body+'</div>';
 const tabBtn=(key,label)=>'<button class="vtab'+(key===tabsEff?' on':'')+'" data-vtab="'+key+'" role="tab" aria-selected="'+(key===tabsEff)+'"'+(clip||key==='medias'?'':' disabled')+'>'+label+'</button>';
 const tabBar='<div class="vtabs" role="tablist">'+tabBtn('medias','Médias')+tabBtn('clip','Clip')+tabBtn('effets','Effets')+tabBtn('anim','Animation')+tabBtn('audio','Audio')+'</div>';
 const mediaPane='<div class="vpanel-title">Médias du montage</div><label class="vimport">＋ Importer des fichiers<input id="vfiles" type="file" accept="video/*,audio/*,image/*" multiple hidden></label><input id="vimagefiles" type="file" accept="image/*" multiple hidden>'+stickerPanel()+'<p class="vhelp">Vidéos, sons, musiques et images. Les originaux sont conservés dans ta bibliothèque Atelier.</p>';
 const clipPane=clip
  ?'<div class="vpanel-title">Clip sélectionné</div><label class="vfield">Début source (s)<input id="vin" type="number" min="0" step=".1" value="'+(clip.in||0)+'"></label><label class="vfield">Fin source (s)<input id="vout" type="number" min=".1" step=".1" value="'+(clip.out??clip.duration)+'"></label><label class="vfield">Vitesse<input class="vrange" id="vspeed" type="range" min="25" max="400" step="any" value="'+Math.round(clipSpeed(clip)*100)+'"></label>'+titleControls+imageControls+'<button class="btn soft" data-vsplit>Scinder à la tête de lecture</button><button class="btn soft danger" data-vdelete>Supprimer le clip</button>'
  :noClip;
 const effetsPane=clip?(visualControls||hint('Les effets s’appliquent aux vidéos, aux images et aux titres.')):noClip;
 const animBody=(clip?.type==='title'?titleAnimControls:'')+(visualSelected?animationControls:'');
 const animPane=clip?(animBody||hint('Pas d’animation pour ce clip. Les titres et les images ont des animations.')):noClip;
 const audioPane=clip?(audioControls||hint('Ce clip n’a pas de son. Choisis une vidéo ou un son.')):noClip;
 const clipLabel=clip?(clip.type==='title'?'Titre · '+esc((clip.title?.text||'Ton titre').slice(0,28)):esc(media?.name||'Clip')):'Aucun clip sélectionné';
 const bar='<div class="vbar"><button class="vbar-handle" data-vdrawer aria-label="Ouvrir ou fermer les réglages"><i></i></button><div class="vbar-row"><button class="vbar-name" data-vdrawer>'+clipLabel+'</button>'+(clip?(audioSelected?'<button class="vbar-btn" data-vclip-mute aria-label="'+(clip.muted?'Activer le son':'Couper le son')+'">'+(clip.muted?'🔇':'🔊')+'</button>':'')+'<button class="vbar-btn" data-vsplit aria-label="Scinder à la tête de lecture">✂</button><button class="vbar-btn danger" data-vdelete aria-label="Supprimer le clip">🗑</button>':'')+'</div></div>';
 const inspector='<aside class="vinspector'+(drawerOpen?' open':'')+'">'+bar+tabBar+pane('medias',mediaPane)+pane('clip',clipPane)+pane('effets',effetsPane)+pane('anim',animPane)+pane('audio',audioPane)+'</aside>';
 root().innerHTML='<header class="vhead"><button class="btn soft" data-vback>← Projets</button><input class="vname" id="vname" value="'+esc(project.name)+'" aria-label="Nom du montage"><span class="vsave">Sauvegarde automatique</span><button class="btn primary" data-vexport>Exporter</button></header>'+
 '<div class="vworkspace"><section class="vpreview"><div class="vpreview-stage"><div class="vpreview-frame" id="vpreviewFrame" style="--ar:'+((project.width||1920)/(project.height||1080)).toFixed(5)+'"><video id="vplayer" playsinline hidden></video><img id="vstill" alt="Aperçu du média" hidden><div id="vplaceholder" class="vplaceholder"><span>▶</span><b>Prévisualisation</b><small>Ajoute une vidéo ou une image pour commencer</small></div><div class="vpreview-overlays" id="vpreviewOverlays"></div></div></div><div class="vpreview-meta"><span>'+esc(baseMedia?.name||'Aperçu du montage')+'</span><span>'+fmt(project.playhead||0)+' / '+fmt(len)+'</span></div></section>'+
 inspector+'</div>'+
 '<section class="vtimeline"><div class="vt-toolbar"><b>Timeline</b><span>'+fmt(len)+' · '+project.fps+' i/s</span><label class="vformat">Format<select id="vformat">'+[['16:9',1920,1080],['9:16',1080,1920],['1:1',1080,1080],['4:5',1080,1350]].map(f=>'<option value="'+f[1]+'x'+f[2]+'" '+((project.width||1920)===f[1]&&(project.height||1080)===f[2]?'selected':'')+'>'+f[0]+'</option>').join('')+'</select></label><div class="vt-controls"><button class="btn soft sm" data-vzoom="-1" aria-label="Dézoomer">−</button><button class="btn soft sm" data-vzoom="1" aria-label="Zoomer">＋</button><button class="btn soft sm '+(snapEnabled?'on':'')+'" data-vsnap>🧲 Aimant '+(snapEnabled?'activé':'désactivé')+'</button><button class="btn soft sm" data-vtitle>＋ Titre</button><button class="btn soft sm" data-vimage>＋ Image</button><button class="btn soft sm" data-vtrack="video">＋ Vidéo</button><button class="btn soft sm" data-vtrack="audio">＋ Audio</button><button class="btn soft sm" data-vadd>＋ Média</button></div></div><div class="vt-scroll"><div class="vt-ruler" data-vruler style="width:'+width+'px">'+ruler+'</div>'+tracks+'<div class="vplayline" style="left:'+(project.playhead*scale)+'px"></div></div><div class="vt-footer"><button class="btn soft" data-vplay>'+(playing?'Ⅱ Pause':'▶ Lecture')+'</button><button class="btn soft" data-vstop>■ Stop</button><label class="vmaster">Volume général <input class="vrange" id="vmaster" type="range" min="0" max="100" step="1" value="'+Math.round(Number(project.masterVolume??1)*100)+'"></label><span>Déplace les clips · tire les bords pour rogner · touche la règle pour placer la tête de lecture</span></div></section>';
 previewBaseId='';renderPreviewOverlays();setBasePreview(base,project.playhead||0,playing);
}
/* figer l'image : capture la frame sous la tête de lecture et la pose 2 s par-dessus la vidéo */
async function freezeFrame(){
 if(!project)return;
 const pos=Number(project.playhead)||0,c=baseClipAt(pos),m=c&&mediaFor(c.mid);
 if(!c||!m?.type.startsWith('video/')){A.toast('Place la tête de lecture sur une vidéo pour figer l’image',3500);return}
 if(playing)pauseTimeline();
 A.toast('Capture de l’image…',0);
 try{
  const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';
  const ready=new Promise((res,rej)=>{v.onloadeddata=res;v.onerror=()=>rej(new Error('vidéo illisible'))});
  v.src=await blobUrl(m);await ready;
  v.currentTime=clipSourceTime(c,pos-(c.start||0));
  await new Promise(res=>{v.onseeked=res});
  const W=Number(project.width)||1920,H=Number(project.height)||1080,vw=v.videoWidth||W,vh=v.videoHeight||H,k=Math.min(W/vw,H/vh);
  const cv=document.createElement('canvas');cv.width=W;cv.height=H;const g=cv.getContext('2d');
  g.fillStyle='#000';g.fillRect(0,0,W,H);g.drawImage(v,(W-vw*k)/2,(H-vh*k)/2,vw*k,vh*k);
  const blob=await new Promise((res,rej)=>cv.toBlob(b=>b?res(b):rej(new Error('capture impossible')),'image/png'));
  const before=project.clips.length;
  await importFiles([new File([blob],'image-figee.png',{type:'image/png'})],true);
  const still=project.clips.slice(before).find(x=>x.type==='image');
  if(still){still.width=100;still.out=2;still.duration=2;save();render();A.toast('Image figée ajoutée (2 s) au-dessus de la vidéo')}
  else A.toast('Figer l’image : réessaie dans un instant');
 }catch(e){console.error(e);A.toast('Figer l’image impossible : '+(e.message||'erreur'),5000)}
}
async function importFiles(files, imageOnly=false){
 if(!project||busy)return;busy=true;A.toast('Import des médias…',0);
 try{
  for(const file of [...files]){
   if(!/^(video|audio|image)\//.test(file.type))continue;
   const id=uid(),path=await Store.putBlob(id,file),d=file.type.startsWith('image/')?0:await duration(file);
   const m={id,path,name:file.name,type:file.type,size:file.size,duration:d,up:Date.now(),space:project.space};
   await Store.put('media',m);S.media.push(m);
   const type=file.type.startsWith('audio/')?'audio':file.type.startsWith('image/')?'overlay':'video';
   const track=ensureTrack(type),end=project.clips.filter(c=>c.track===track.id).reduce((n,c)=>Math.max(n,(c.start||0)+timelineDuration(c)),0);
   project.clips.push({id:uid(),mid:id,track:track.id,type:type==='overlay'?'image':undefined,start:imageOnly?Math.max(0,Number(project.playhead)||0):end,in:0,out:d||5,duration:d||5,speed:1,opacity:1,width:42,x:50,y:50,transitionIn:'fade',transitionOut:'fade',transitionDuration:.45,effect:'none',brightness:100,saturation:100});
  }
  save();A.toast('Médias importés.');render();
 }catch(e){console.error(e);A.toast('Import interrompu : '+(e.message||'erreur de stockage'),5000)}
 finally{busy=false}
}
function open(id){stopAudioNodes();audioBuffers.clear();const p=S.projects.find(x=>x.id===id&&x.kind==='video'&&!x.del);if(!p)return;project=p;project.tracks ||= [{id:'v1',type:'video',name:'Vidéo 1'},{id:'a1',type:'audio',name:'Audio 1'}];project.clips.forEach(c=>{if(!c.track)c.track='v1';if(!project.tracks.some(t=>t.id===c.track))project.tracks.push({id:c.track,type:c.track.startsWith('a')?'audio':'video',name:'Piste récupérée'});c.speed=clipSpeed(c);c.volume=A.clamp(Number(c.volume??1),0,1);c.fadeIn=Math.max(0,Number(c.fadeIn)||0);c.fadeOut=Math.max(0,Number(c.fadeOut)||0);c.muted=!!c.muted;if(c.type==='title'||c.type==='image'||mediaFor(c.mid)?.type.startsWith('video/')||mediaFor(c.mid)?.type.startsWith('image/')){c.transitionIn ||= 'fade';c.transitionOut ||= 'fade';c.transitionDuration=A.clamp(Number(c.transitionDuration??.45),0,3)}});project.tracks.forEach(t=>{t.volume=A.clamp(Number(t.volume??1),0,1);t.muted=!!t.muted});project.masterVolume=A.clamp(Number(project.masterVolume??1),0,1);project.clips ||= [];activeClip=project.clips[0]?.id||null;showShell();render()}
A.openVideoHome=()=>{project=null;showShell();render()};
A.closeVideoView=()=>{back()};
root().addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-vnew')){project=blank();S.projects.push(project);await Store.put('projects',project);activeClip=null;render();return}
 if(b.hasAttribute('data-vback')){save();project=null;render();return}
 if(b.dataset.vopen){open(b.dataset.vopen);return}
 if(b.dataset.vclip){if(playing)pauseTimeline();activeClip=b.dataset.vclip;const c=selected();project.playhead=c.start||0;render();return}
 if(b.dataset.vtrackMute){if(playing)pauseTimeline();const t=project.tracks.find(x=>x.id===b.dataset.vtrackMute);if(t){t.muted=!t.muted;save();render()}return}
 if(b.hasAttribute('data-vdrawer')){drawerOpen=!drawerOpen;root().querySelector('.vinspector')?.classList.toggle('open',drawerOpen);return}
 if(b.dataset.vtab){if(b.disabled)return;inspTab=b.dataset.vtab;root().querySelectorAll('[data-vtab]').forEach(x=>{const on=x===b;x.classList.toggle('on',on);x.setAttribute('aria-selected',String(on))});root().querySelectorAll('[data-vpane]').forEach(x=>{x.hidden=x.dataset.vpane!==inspTab});return}
 if(b.hasAttribute('data-vreverse')){const c=selected();if(c){c.reverse=!c.reverse;if(playing)pauseTimeline();save();render()}return}
 if(b.hasAttribute('data-vfreeze')){freezeFrame();return}
 if(b.hasAttribute('data-vclip-mirror')){const c=selected();if(c){c.mirror=!c.mirror;save();render()}return}
 if(b.hasAttribute('data-vclip-mute')){if(playing)pauseTimeline();const c=selected();if(c){c.muted=!c.muted;save();render()}return}
 if(b.hasAttribute('data-vadd')){$('#vfiles').click();return}
 if(b.hasAttribute('data-vimage')){$('#vimagefiles').click();return}
 if(b.dataset.vsticker){addSticker(b.dataset.vsticker);return}
 if(b.hasAttribute('data-vtitle')){addTitle();return}
 if(b.hasAttribute('data-vkey-add')){const c=selected();if(c){addKeyframe(c);save();render()}return}
 if(b.hasAttribute('data-vkey-prev')){const c=selected();if(c)navigateKeyframe(c,-1);return}
 if(b.hasAttribute('data-vkey-next')){const c=selected();if(c)navigateKeyframe(c,1);return}
 if(b.hasAttribute('data-vkey-delete')){const c=selected();if(c){if(removeCurrentKeyframe(c)){save();render()}else A.toast('Aucune image clé à supprimer à cet endroit.')}return}
 if(b.dataset.overlayClip){if(playing)pauseTimeline();activeClip=b.dataset.overlayClip;render();return}
 if(b.dataset.vzoom){zoom=A.clamp(zoom+(Number(b.dataset.vzoom)>0?8:-8),20,120);render();return}
 if(b.hasAttribute('data-vsnap')){snapEnabled=!snapEnabled;render();return}
 if(b.dataset.vtrack){ensureTrack(b.dataset.vtrack);save();render();return}
 if(b.dataset.vtrackRemove){const t=project.tracks.find(x=>x.id===b.dataset.vtrackRemove);if(!t)return;if(project.clips.some(c=>c.track===t.id)){A.toast('Déplace ou supprime les clips de cette piste avant de la retirer.');return}if(project.tracks.length<=1){A.toast('Garde au moins une piste.');return}project.tracks=project.tracks.filter(x=>x.id!==t.id);save();render();return}
 if(b.hasAttribute('data-vdelete')){project.clips=project.clips.filter(c=>c.id!==activeClip);activeClip=project.clips[0]?.id||null;save();render();return}
 if(b.hasAttribute('data-vsplit')){const c=selected();if(!c)return;const splitOffset=Math.max(0,(project.playhead||0)-(c.start||0)),local=(Number(c.in)||0)+splitOffset*clipSpeed(c);if(local<=c.in+.1||local>= (c.out??c.duration)-.1){A.toast('Place la tête de lecture à l’intérieur du clip.');return}const stateAtSplit=visualAt(c,project.playhead||0),oldFrames=(c.keyframes||[]).map(k=>({...k})),next={...c,id:uid(),start:project.playhead,in:local};if(Array.isArray(c.keyframes)){const boundary=Number(splitOffset.toFixed(2));c.keyframes=oldFrames.filter(k=>Number(k.time)<splitOffset-.035);if(oldFrames.length){c.keyframes.push({time:boundary,...stateAtSplit});next.keyframes=[{time:0,...stateAtSplit},...oldFrames.filter(k=>Number(k.time)>splitOffset+.035).map(k=>({...k,time:Number((Number(k.time)-splitOffset).toFixed(2))}))]}else next.keyframes=[]}c.out=local;project.clips.push(next);activeClip=next.id;save();render();return}
 if(b.hasAttribute('data-vplay')){if(playing)pauseTimeline();else await playTimeline();updatePlaybackUi();return}
 if(b.hasAttribute('data-vstop')){resetTimeline();return}
 if(b.hasAttribute('data-vexport')){if(A.VideoExport)A.VideoExport.open({project,media:S.media,Store});else A.toast('Le moteur d’export n’est pas encore chargé. Recharge la page.',4500);return}
});
root().addEventListener('change',e=>{
 if(e.target.id==='vfiles'){importFiles(e.target.files||[]);e.target.value='';return}
 if(e.target.id==='vimagefiles'){importFiles(e.target.files||[],true);e.target.value='';return}
 if(e.target.id==='vname'&&project){project.name=e.target.value.trim()||'Montage sans titre';save();return}
 if(e.target.id==='vkeyX'||e.target.id==='vkeyY'||e.target.id==='vkeyScale'||e.target.id==='vkeyOpacity'||e.target.id==='vkeyRotation'){
  const requested=Number(e.target.value);if(playing)pauseTimeline();const c=selected();if(c){const map={vkeyX:['x',requested],vkeyY:['y',requested],vkeyScale:['scale',requested/100],vkeyOpacity:['opacity',requested/100],vkeyRotation:['rotation',requested]},[key,value]=map[e.target.id];setVisualValues(c,{[key]:value},project.playhead||0);save();render()}return;
 }
 if(e.target.id==='vformat'&&project){const [w,h]=e.target.value.split('x').map(Number);project.width=w;project.height=h;save();render();return}
 if(e.target.id==='vmaster'&&project){if(playing)pauseTimeline();project.masterVolume=A.clamp(Number(e.target.value)/100,0,1);save();render();return}
 const c=selected();if(!c)return;
 if(e.target.id==='vin')c.in=A.clamp(Number(e.target.value)||0,0,(c.out??c.duration)-.1);
 if(e.target.id==='vout')c.out=A.clamp(Number(e.target.value)||0,(c.in||0)+.1,c.duration||999999);
 if(e.target.id==='vspeed')c.speed=clipSpeed({...c,speed:(Number(e.target.value)||100)/100});
 if(e.target.id==='vtitleText'&&c.type==='title')c.title.text=e.target.value;
 if(e.target.id==='vtitleSize'&&c.type==='title')c.title.fontSize=A.clamp(Number(e.target.value)||58,14,140);
 if(e.target.id==='vtitleColor'&&c.type==='title')c.title.color=e.target.value;
 if(e.target.id==='vtitleAlign'&&c.type==='title')c.title.align=e.target.value;
 if(e.target.id==='vtitleAnimIn'&&c.type==='title')c.title.anim={...(c.title.anim||{}),in:e.target.value};
 if(e.target.id==='vtitleAnimOut'&&c.type==='title')c.title.anim={...(c.title.anim||{}),out:e.target.value};
 if(e.target.id==='vtitleBg'&&c.type==='title')c.title.backgroundEnabled=e.target.checked;
 if(e.target.id==='vtitleBackground'&&c.type==='title')c.title.background=e.target.value;
 if(e.target.id==='vimageWidth'&&c.type==='image')c.width=A.clamp(Number(e.target.value)||42,10,100);
 if(e.target.id==='vimageOpacity'&&c.type==='image')setVisualValues(c,{opacity:A.clamp(Number(e.target.value)/100,0,1)},project.playhead||0);
 if(e.target.id==='vbrightness')c.brightness=A.clamp(Number(e.target.value),40,180);
 if(e.target.id==='vsaturation')c.saturation=A.clamp(Number(e.target.value),0,200);
 if(e.target.id==='vcontrast')c.contrast=A.clamp(Number(e.target.value),60,140);
 if(e.target.id==='veffect')c.effect=e.target.value;
 if(e.target.id==='vtransitionin')c.transitionIn=e.target.value;
 if(e.target.id==='vtransitionout')c.transitionOut=e.target.value;
 if(e.target.id==='vtransitionduration')c.transitionDuration=A.clamp(Number(e.target.value)||0,0,3);
 if(e.target.id==='vfadein')c.fadeIn=A.clamp(Number(e.target.value)||0,0,timelineDuration(c));
 if(e.target.id==='vfadeout')c.fadeOut=A.clamp(Number(e.target.value)||0,0,timelineDuration(c));
 if(e.target.id==='vvolume')c.volume=A.clamp(Number(e.target.value)/100,0,1);
 if(e.target.id==='vtrackvolume'){const t=project.tracks.find(x=>x.id===c.track);if(t)t.volume=A.clamp(Number(e.target.value)/100,0,1)}
 if(playing)pauseTimeline();
 save();render();
});
let pointerCleanup=null;
root().addEventListener('pointerdown',e=>{
 if(playing)pauseTimeline();
 const overlayEl=e.target.closest('[data-overlay-clip]');
 if(overlayEl&&project){
  const c=project.clips.find(x=>x.id===overlayEl.dataset.overlayClip),rect=$('#vpreviewFrame')?.getBoundingClientRect();
  if(c&&rect){activeClip=c.id;const state=visualAt(c,project.playhead||0);overlayDragState={c,originX:e.clientX,originY:e.clientY,x:state.x,y:state.y};overlayEl.setPointerCapture?.(e.pointerId);e.preventDefault();return}
 }
 const clipEl=e.target.closest('[data-vclip]');
 if(clipEl&&project){
  const c=project.clips.find(x=>x.id===clipEl.dataset.vclip);if(!c)return;
  activeClip=c.id;project.playhead=c.start||0;const lane=clipEl.parentElement,rect=lane.getBoundingClientRect(),edge=e.target.closest('[data-edge]')?.dataset.edge||'move';
  const originX=e.clientX,originStart=c.start||0,originIn=c.in||0,originOut=c.out??c.duration,px=zoom;
  dragState={c,edge,originX,originStart,originIn,originOut,lane,rect,px};
  clipEl.setPointerCapture?.(e.pointerId);e.preventDefault();return;
 }
 if(e.target.closest('[data-vruler]')&&project){
  const r=e.target.closest('[data-vruler]').getBoundingClientRect();project.playhead=Math.max(0,(e.clientX-r.left)/zoom);save();updatePreviewMotion(project.playhead);setBasePreview(baseClipAt(project.playhead),project.playhead,false);
  const line=root().querySelector('.vplayline');if(line)line.style.left=(project.playhead*zoom)+'px';
  const meta=root().querySelector('.vpreview-meta span:last-child');if(meta)meta.textContent=fmt(project.playhead)+' / '+fmt(Math.max(1,total()));refreshKeyframeControls();
 }
});
root().addEventListener('pointermove',e=>{
 if(overlayDragState){const d=overlayDragState,rect=$('#vpreviewFrame')?.getBoundingClientRect();if(rect){const nx=A.clamp(d.x+(e.clientX-d.originX)/rect.width*100,0,100),ny=A.clamp(d.y+(e.clientY-d.originY)/rect.height*100,0,100);setVisualValues(d.c,{x:nx,y:ny},project.playhead||0);updatePreviewMotion(project.playhead||0)}return}
 const d=dragState;if(!d)return;const delta=(e.clientX-d.originX)/d.px,c=d.c;
 if(d.edge==='left'){
  const speed=clipSpeed(c),maxShift=(d.originOut-d.originIn-.1)/speed;let shift=A.clamp(delta,-d.originStart,maxShift);
  let nextStart=d.originStart+shift,nextIn=d.originIn+shift*speed;
  if(snapEnabled){const snap=Math.round(nextStart*2)/2;if(Math.abs(snap-nextStart)<.12){nextIn+=(snap-nextStart)*speed;nextStart=snap}}
  c.start=nextStart;c.in=nextIn;
 }else if(d.edge==='right'){
  let next=d.originOut+delta*clipSpeed(c);c.out=Math.max(d.originIn+.1,Math.min(c.duration||next,next));
 }else{
  const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.vtrack-lane');if(target)c.track=target.dataset.track;
  let next=Math.max(0,d.originStart+delta);
  if(snapEnabled){const candidates=[0,...project.clips.filter(x=>x.id!==c.id).map(x=>[x.start||0,(x.start||0)+timelineDuration(x)]).flat()];let nearest=next,dist=.16;for(const t of candidates){const q=Math.abs(t-next);if(q<dist){dist=q;nearest=t}}next=nearest}
  c.start=next;
 }
 const el=root().querySelector('[data-vclip="'+c.id+'"]');if(el){el.style.left=(c.start*zoom)+'px';el.style.width=Math.max(34,timelineDuration(c)*zoom)+'px';const sm=el.querySelector('small');if(sm)sm.textContent=fmt(clipDuration(c))}
});
const finishDrag=()=>{if(overlayDragState){overlayDragState=null;save();render();return}if(!dragState)return;dragState=null;save();render()};
root().addEventListener('pointerup',finishDrag);root().addEventListener('pointercancel',finishDrag);
root().addEventListener('input',e=>{
 if(e.target.id==='vname'&&project){project.name=e.target.value;save();return}
 if(e.target.id==='vtitleText'&&project){const c=selected();if(c?.type==='title'){c.title.text=e.target.value;const el=root().querySelector('[data-overlay-clip="'+c.id+'"]');if(el)el.textContent=e.target.value}return}
 if(e.target.id==='vtitleSize'&&project){const c=selected();if(c?.type==='title'){c.title.fontSize=Number(e.target.value);renderPreviewOverlays()}return}
 if(e.target.id==='vtitleColor'&&project){const c=selected();if(c?.type==='title'){c.title.color=e.target.value;renderPreviewOverlays()}return}
 if(e.target.id==='vimageWidth'&&project){const c=selected();if(c?.type==='image'){c.width=Number(e.target.value);updatePreviewMotion(project.playhead||0)}return}
 if(e.target.id==='vimageOpacity'&&project){const c=selected();if(c?.type==='image'){if(playing)pauseTimeline();setVisualValues(c,{opacity:Number(e.target.value)/100},project.playhead||0);updatePreviewMotion(project.playhead||0)}return}
 if((e.target.id==='vbrightness'||e.target.id==='vsaturation')&&project){const c=selected();if(c){c[e.target.id==='vbrightness'?'brightness':'saturation']=Number(e.target.value);updatePreviewMotion(project.playhead||0)}return}
 if(e.target.id==='vkeyX'||e.target.id==='vkeyY'||e.target.id==='vkeyScale'||e.target.id==='vkeyOpacity'||e.target.id==='vkeyRotation'){
  const requested=Number(e.target.value);if(playing)pauseTimeline();const c=selected();if(c){const map={vkeyX:['x',requested],vkeyY:['y',requested],vkeyScale:['scale',requested/100],vkeyOpacity:['opacity',requested/100],vkeyRotation:['rotation',requested]},[key,value]=map[e.target.id];setVisualValues(c,{[key]:value},project.playhead||0);updatePreviewMotion(project.playhead||0);const label=$('#'+e.target.id+'Label');if(label)label.textContent=e.target.id==='vkeyRotation'?Math.round(value)+'°':Math.round(e.target.value)+' %'}return;
 }
 if(e.target.id==='vvolume'&&project){const c=selected();if(c){c.volume=A.clamp(Number(e.target.value)/100,0,1);const o=$('#vvolumeLabel');if(o)o.textContent=Math.round(c.volume*100)+' %'}return}
 if(e.target.id==='vtrackvolume'&&project){const c=selected(),t=c&&project.tracks.find(x=>x.id===c.track);if(t){t.volume=A.clamp(Number(e.target.value)/100,0,1);const o=$('#vtrackvolumeLabel');if(o)o.textContent=Math.round(t.volume*100)+' %'}return}
 if(e.target.id==='vmaster'&&project){project.masterVolume=A.clamp(Number(e.target.value)/100,0,1);return}
});
A.on('sync',()=>{if(project&&!root().hidden&&!playing)render()});
})(window.A);
