/* Atelier — export vidéo local, sans service distant */
(function(A){
'use strict';
const esc=A.esc;
let modal=null, runState=null, resultUrl=null, exportedFile=null, sourceObjectUrls=new Map();
const $=sel=>modal?.querySelector(sel);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,Number(v)||0));
const durationOf=c=>Math.max(.1,(Number(c.out??c.duration)||.1)-(Number(c.in)||0));
const speedOf=c=>clamp(c.speed||1,.25,4);
const srcTimeOf=(c,local)=>{const sp=speedOf(c),inP=Number(c.in)||0,outP=Number(c.out??c.duration)||inP+.1;return c.reverse?clamp(outP-local*sp,inP,outP):inP+local*sp};
const timelineDuration=c=>durationOf(c)/speedOf(c);
const totalOf=p=>(p.clips||[]).reduce((n,c)=>Math.max(n,(Number(c.start)||0)+timelineDuration(c)),0);
const trackOf=(p,id)=>(p.tracks||[]).find(t=>t.id===id);
const fmt=t=>{t=Math.max(0,Number(t)||0);const m=Math.floor(t/60),s=Math.floor(t%60);return m+':'+String(s).padStart(2,'0')};
function cleanupUrls(){sourceObjectUrls.forEach(u=>URL.revokeObjectURL(u));sourceObjectUrls.clear()}
async function getUrl(media,Store){
 if(sourceObjectUrls.has(media.id))return sourceObjectUrls.get(media.id);
 const blob=await Store.getBlob(media.path);
 if(!blob)throw new Error('Un média est introuvable : '+(media.name||media.id));
 const url=URL.createObjectURL(blob);sourceObjectUrls.set(media.id,url);return url;
}
function loadImage(url){
 return new Promise((resolve,reject)=>{
  const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error('Une image ne peut pas être décodée.'));
  image.src=url;
 });
}
function loadVideo(url){
 return new Promise((resolve,reject)=>{
  const video=document.createElement('video');video.preload='metadata';video.playsInline=true;video.setAttribute('playsinline','');
  video.onloadedmetadata=()=>resolve(video);video.onerror=()=>reject(new Error('Une vidéo ne peut pas être lue par ce navigateur.'));
  video.src=url;video.load();
 });
}
function mimeChoices(){
 return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'];
}
function makeRecorder(stream,bitrate){
 const types=mimeChoices(),errors=[];
 for(const mimeType of types){
  try{
   if(MediaRecorder.isTypeSupported&&!MediaRecorder.isTypeSupported(mimeType))continue;
   return new MediaRecorder(stream,{mimeType,videoBitsPerSecond:bitrate,audioBitsPerSecond:160000});
  }catch(e){errors.push(e)}
 }
 try{return new MediaRecorder(stream,{videoBitsPerSecond:bitrate,audioBitsPerSecond:160000})}
 catch(e){throw new Error('Aucun format vidéo compatible n’est disponible sur ce navigateur. '+(e.message||''))}
}
function formatLabel(mime){return mime&&mime.includes('mp4')?'MP4':'WebM'}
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
function visualEnvelope(c,time){
 const length=timelineDuration(c),local=clamp(time-(Number(c.start)||0),0,length);
 const d=clamp(c.transitionDuration??.45,0,Math.min(3,length));
 let alpha=1,x=0,scale=1;
 const apply=(kind,p,enter)=>{
  if(kind==='fade')alpha*=p;
  if(kind==='slide')x+=(enter?1:-1)*(1-p)*.22;
  if(kind==='zoom')scale*=enter?.88+.12*p:1+.12*(1-p);
 };
 if(d>0&&c.transitionIn&&c.transitionIn!=='none'&&local<d)apply(c.transitionIn,local/d,true);
 const remaining=length-local;
 if(d>0&&c.transitionOut&&c.transitionOut!=='none'&&remaining<d)apply(c.transitionOut,remaining/d,false);
 return {alpha:clamp(alpha,0,1),x,scale};
}
function animatedVisual(c,time){
 const base={x:clamp(c.x??c.title?.x??50,0,100),y:clamp(c.y??c.title?.y??50,0,100),scale:clamp(c.scale??1,.1,3),opacity:clamp(c.opacity??1,0,1),rotation:clamp(c.rotation??0,-360,360)};
 const frames=Array.isArray(c.keyframes)?c.keyframes.filter(k=>Number.isFinite(Number(k.time))).slice().sort((a,b)=>a.time-b.time):[];
 if(!frames.length)return base;
 const local=clamp(time-(Number(c.start)||0),0,timelineDuration(c));
 const read=k=>({
  x:clamp(k.x??base.x,0,100),y:clamp(k.y??base.y,0,100),
  scale:clamp(k.scale??base.scale,.1,3),opacity:clamp(k.opacity??base.opacity,0,1),
  rotation:clamp(k.rotation??base.rotation,-360,360)
 });
 if(local<=Number(frames[0].time))return {...base,...read(frames[0])};
 if(local>=Number(frames[frames.length-1].time))return {...base,...read(frames[frames.length-1])};
 for(let i=0;i<frames.length-1;i++){
  const left=frames[i],right=frames[i+1],lt=Number(left.time),rt=Number(right.time);
  if(local>=lt&&local<=rt){
   const t=rt===lt?1:(local-lt)/(rt-lt),a=read(left),b=read(right),out={};
   ['x','y','scale','opacity','rotation'].forEach(key=>out[key]=a[key]+(b[key]-a[key])*t);
   return {...base,...out};
  }
 }
 return base;
}
function audioEnvelope(c,time){
 const length=timelineDuration(c),local=clamp(time-(Number(c.start)||0),0,length);
 const fi=clamp(c.fadeIn||0,0,length),fo=clamp(c.fadeOut||0,0,length);
 let factor=1;if(fi>0)factor=Math.min(factor,local/fi);if(fo>0)factor=Math.min(factor,(length-local)/fo);
 return clamp(factor,0,1);
}
function filterFor(c){
 const preset={none:'',vivid:'contrast(1.12) saturate(1.28)',mono:'grayscale(1) contrast(1.08)',vintage:'sepia(.32) contrast(1.06) saturate(.82)',soft:'brightness(1.06) contrast(.94) saturate(.88)'};
 const b=clamp(c?.brightness??100,40,180),s=clamp(c?.saturation??100,0,200),ct=clamp(c?.contrast??100,60,140);
 return [preset[c?.effect]||'','brightness('+b+'%)','saturate('+s+'%)','contrast('+ct+'%)'].filter(Boolean).join(' ');
}
function containRect(sourceW,sourceH,targetW,targetH){
 const factor=Math.min(targetW/sourceW,targetH/sourceH),w=sourceW*factor,h=sourceH*factor;
 return {x:(targetW-w)/2,y:(targetH-h)/2,w,h};
}
function roundRect(ctx,x,y,w,h,r){
 const rr=Math.min(r,w/2,h/2);
 ctx.beginPath();ctx.moveTo(x+rr,y);ctx.arcTo(x+w,y,x+w,y+h,rr);ctx.arcTo(x+w,y+h,x,y+h,rr);ctx.arcTo(x,y+h,x,y,rr);ctx.arcTo(x,y,x+w,y,rr);ctx.closePath();
}
function drawTitle(ctx,c,W,H,scale){
 const t=c.title||{},text=String(t.text||'Ton titre'),x=W*clamp(c.x??t.x??50,0,100)/100,y=H*clamp(c.y??t.y??50,0,100)/100;
 const fontSize=clamp(t.fontSize||58,14,140)*scale,fontWeight=t.bold===false?'500':'800',font=''+fontWeight+' '+fontSize+'px '+(t.fontFamily||'Arial, sans-serif');
 const maxW=W*clamp(t.width||82,15,100)/100,pad=Math.max(8,fontSize*.18),lineH=fontSize*1.15;
 ctx.save();ctx.font=font;ctx.textAlign=['left','right','center'].includes(t.align)?t.align:'center';ctx.textBaseline='middle';
 const words=text.split(/\s+/),lines=[];let line='';
 words.forEach(word=>{const test=line?line+' '+word:word;if(line&&ctx.measureText(test).width>maxW-pad*2){lines.push(line);line=word}else line=test});
 if(line)lines.push(line);
 const blockH=lines.length*lineH,align=ctx.textAlign;
 let left=x-(align==='left'?0:align==='right'?maxW:maxW/2),top=y-blockH/2;
 if(t.backgroundEnabled){
  const bg=/^#[0-9a-f]{6}$/i.test(t.background||'')?t.background:'#171512';
  ctx.fillStyle=bg;roundRect(ctx,left,top-pad,maxW,blockH+pad*2,Math.max(3,fontSize*.12));ctx.fill();
 }
 ctx.fillStyle=/^#[0-9a-f]{6}$/i.test(t.color||'')?t.color:'#ffffff';
 ctx.shadowColor='rgba(0,0,0,.4)';ctx.shadowBlur=fontSize*.12;ctx.shadowOffsetY=fontSize*.025;
 lines.forEach((ln,index)=>ctx.fillText(ln,x,top+lineH*(index+.5),maxW));
 ctx.restore();
}
function createCanvasRenderer(project,width,height,images,videos){
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext('2d',{alpha:false,desynchronized:true});if(!ctx)throw new Error('Le rendu graphique 2D n’est pas disponible.');
 const projectScale=width/Math.max(1,Number(project.width)||1920);
 const baseClips=project.clips.filter(c=>trackOf(project,c.track)?.type==='video'&&!!c.mid);
 const overlayClips=project.clips.filter(c=>c.type==='title'||c.type==='image');
 function mediaForId(id){return id?images.get(id):null}
 function activeBase(time){
  return baseClips.filter(c=>time>=(Number(c.start)||0)-.001&&time<(Number(c.start)||0)+timelineDuration(c))
   .sort((a,b)=>(Number(b.start)||0)-(Number(a.start)||0))[0]||null;
 }
 function drawImageFit(img,x,y,w,h,mode){
  const rect=containRect(img.videoWidth||img.naturalWidth||img.width,img.videoHeight||img.naturalHeight||img.height,w,h);
  ctx.drawImage(img,x+rect.x,y+rect.y,rect.w,rect.h);
 }
 function draw(time){
  ctx.save();ctx.fillStyle='#000';ctx.fillRect(0,0,width,height);
  const base=activeBase(time);
  if(base){
   const asset=videos.get(base.id)||mediaForId(base.mid),motion=visualEnvelope(base,time),state=animatedVisual(base,time);
   ctx.save();ctx.globalAlpha=motion.alpha*state.opacity;ctx.filter=filterFor(base);
   const cx=width*state.x/100+motion.x*width,cy=height*state.y/100,sx=motion.scale*state.scale;
   ctx.translate(cx,cy);ctx.rotate(state.rotation*Math.PI/180);ctx.scale(sx,sx);ctx.translate(-width/2,-height/2);
   if(base.mirror){ctx.translate(width,0);ctx.scale(-1,1)}
   if(asset&&asset.tagName==='VIDEO'){
    if(asset.readyState>=2){const rect=containRect(asset.videoWidth||width,asset.videoHeight||height,width,height);ctx.drawImage(asset,rect.x,rect.y,rect.w,rect.h)}
   }else if(asset&&asset.complete!==false){drawImageFit(asset,0,0,width,height)}
   ctx.restore();
  }
  overlayClips.forEach(c=>{
   const local=time-(Number(c.start)||0);if(local<0||local>=timelineDuration(c))return;
   const motion=visualEnvelope(c,time),state=animatedVisual(c,time),asset=mediaForId(c.mid);
   const ta=c.type==='title'?titleAnimOf(c,local,timelineDuration(c)):{dy:0,sc:1,op:1,reveal:1};
   ctx.save();ctx.globalAlpha=motion.alpha*state.opacity*ta.op;ctx.filter=filterFor(c);
   const x=width*state.x/100,y=height*state.y/100;
   ctx.translate(x+motion.x*width,y+ta.dy/100*height);ctx.rotate(state.rotation*Math.PI/180);ctx.scale(motion.scale*state.scale*ta.sc,motion.scale*state.scale*ta.sc);ctx.translate(-x,-y);
   if(c.type==='title'){
    const full=String((c.title||{}).text||'Ton titre'),shown=ta.reveal<1?full.slice(0,Math.round(full.length*ta.reveal)):full;
    const animated={...c,x:state.x,y:state.y,title:{...(c.title||{}),x:state.x,y:state.y,text:shown}};
    drawTitle(ctx,animated,width,height,projectScale);
   }else if(asset&&asset.complete!==false){
    const targetW=width*clamp(c.width||42,10,100)/100;
    const iw=asset.naturalWidth||asset.width||1,ih=asset.naturalHeight||asset.height||1,targetH=targetW*ih/iw;
    ctx.drawImage(asset,x-targetW/2,y-targetH/2,targetW,targetH);
   }
   ctx.restore();
  });
  ctx.restore();
 }
 return {canvas,draw,activeBase};
}
function mediaLookup(list,id){return (list||[]).find(m=>m.id===id)}
async function prepareAssets(project,media,Store,onStatus){
 const images=new Map(),videos=new Map(),videoElements=[];
 const imageIds=new Set(project.clips.filter(c=>c.type==='image'||(trackOf(project,c.track)?.type==='video'&&mediaLookup(media,c.mid)?.type.startsWith('image/'))).map(c=>c.mid).filter(Boolean));
 const videoClips=project.clips.filter(c=>trackOf(project,c.track)?.type==='video'&&mediaLookup(media,c.mid)?.type.startsWith('video/'));
 let count=0,total=imageIds.size+videoClips.length;
 for(const id of imageIds){
  const m=mediaLookup(media,id);if(!m)continue;
  onStatus('Préparation des images ('+(++count)+'/'+Math.max(1,total)+')');
  images.set(id,await loadImage(await getUrl(m,Store)));
 }
 for(const clip of videoClips){
  const m=mediaLookup(media,clip.mid);if(!m)continue;
  onStatus('Préparation des vidéos ('+(++count)+'/'+Math.max(1,total)+')');
  const el=await loadVideo(await getUrl(m,Store));
  videos.set(clip.id,el);videoElements.push({clip,element:el});
 }
 return {images,videos,videoElements};
}
async function prepareAudio(project,media,Store,ctx,destination,onStatus){
 const buffers=new Map();
 const clips=project.clips.filter(c=>trackOf(project,c.track)?.type==='audio'&&c.mid&&!c.muted&&!trackOf(project,c.track)?.muted);
 for(let i=0;i<clips.length;i++){
  const c=clips[i],m=mediaLookup(media,c.mid);if(!m)continue;
  onStatus('Préparation du son ('+(i+1)+'/'+Math.max(1,clips.length)+')');
  const blob=await Store.getBlob(m.path);if(!blob)throw new Error('Fichier audio introuvable : '+(m.name||''));
  const buffer=await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0));buffers.set(c.id,buffer);
 }
 const sources=[],startAt=ctx.currentTime+.12;
 clips.forEach(c=>{
  const buffer=buffers.get(c.id);if(!buffer)return;
  const source=ctx.createBufferSource(),gain=ctx.createGain(),track=trackOf(project,c.track),speed=speedOf(c);
  const offset=clamp(c.in||0,0,buffer.duration),end=clamp(c.out??c.duration,offset,buffer.duration),sourceDuration=Math.max(0,end-offset);
  const timelineLength=Math.min(timelineDuration(c),sourceDuration/speed);
  source.buffer=buffer;source.playbackRate.value=speed;source.connect(gain);gain.connect(destination);
  const base=clamp(c.volume??1,0,1)*clamp(track?.volume??1,0,1)*clamp(project.masterVolume??1,0,1);
  const fi=clamp(c.fadeIn||0,0,timelineLength),fo=clamp(c.fadeOut||0,0,timelineLength),curve=new Float32Array(64);
  for(let n=0;n<curve.length;n++){const t=timelineLength*n/(curve.length-1);let f=1;if(fi>0)f=Math.min(f,t/fi);if(fo>0)f=Math.min(f,(timelineLength-t)/fo);curve[n]=base*clamp(f,0,1)}
  const when=startAt+Math.max(0,Number(c.start)||0);
  if(timelineLength>.02){
   try{gain.gain.setValueCurveAtTime(curve,when,Math.max(.02,timelineLength))}catch(e){gain.gain.setValueAtTime(base,when)}
   source.start(when,offset,sourceDuration);sources.push(source);
  }
 });
 return {sources,startAt};
}
async function warmVideoFrame(video){
 if(video.readyState>=2)return;
 video.preload='auto';
 await new Promise((resolve,reject)=>{
  const finish=(fn,value)=>{clearTimeout(timer);video.removeEventListener('loadeddata',ready);video.removeEventListener('error',failed);fn(value)};
  const ready=()=>finish(resolve),failed=()=>finish(reject,new Error('Impossible de préparer la première vidéo pour le rendu.'));
  const timer=setTimeout(()=>finish(reject,new Error('La première vidéo met trop longtemps à se préparer. Essaie une qualité inférieure.')),15000);
  video.addEventListener('loadeddata',ready,{once:true});video.addEventListener('error',failed,{once:true});video.load();
 });
}
function drawVideoFrame(ctx,el,w,h){
 if(!el||el.readyState<2||!el.videoWidth||!el.videoHeight)return;
 const r=containRect(el.videoWidth,el.videoHeight,w,h);ctx.drawImage(el,r.x,r.y,r.w,r.h);
}
async function runExport(args,settings,audioEnvironment){
 const project=args.project,media=args.media,Store=args.Store,duration=totalOf(project);
 if(!project||!duration)throw new Error('Ajoute au moins un média ou un titre avant l’export.');
 if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream)throw new Error('L’export local n’est pas pris en charge par ce navigateur. Essaie une version récente de Safari, Chrome ou Firefox.');
 const maxSide=Number(settings.quality),fps=Number(settings.fps);
 const projectW=Math.max(16,Number(project.width)||1920),projectH=Math.max(16,Number(project.height)||1080),scale=Math.min(1,maxSide/Math.max(projectW,projectH));
 const width=Math.max(16,Math.round(projectW*scale/2)*2),height=Math.max(16,Math.round(projectH*scale/2)*2);
 const status=t=>{$('#vexportStatus').textContent=t;if(isCancelled())throw new Error('__CANCELLED__')};
 const progress=p=>{$('#vexportProgress').style.width=(clamp(p,0,1)*100)+'%';$('#vexportPercent').textContent=Math.round(clamp(p,0,1)*100)+' %';};
 let ctx=audioEnvironment.context,canvasStream=null,stream=null,recorder=null,raf=0,startedAt=0,error=null;
 const isCancelled=()=>!!args.onState?.cancelled;
 const sources=[],videoEntries=[];
 try{
  status('Préparation des médias…');progress(0);
  const assets=await prepareAssets(project,media,Store,status);
  assets.videoElements.forEach(entry=>videoEntries.push(entry));
  const firstVideoClip=project.clips.filter(c=>trackOf(project,c.track)?.type==='video'&&mediaLookup(media,c.mid)?.type.startsWith('video/')).sort((a,b)=>(Number(a.start)||0)-(Number(b.start)||0))[0];
  const firstVideoEntry=firstVideoClip&&videoEntries.find(x=>x.clip.id===firstVideoClip.id);
  if(firstVideoEntry)await warmVideoFrame(firstVideoEntry.element);
  if(!ctx)throw new Error('Le moteur audio de ce navigateur n’est pas disponible.');
  await audioEnvironment.resumePromise;
  const destination=ctx.createMediaStreamDestination();
  // The audio from source video clips is routed through Web Audio into the export stream.
  for(const entry of videoEntries){
   try{
    const source=ctx.createMediaElementSource(entry.element),gain=ctx.createGain();
    source.connect(gain);gain.connect(destination);
    entry.audioGain=gain;entry.audioTrack=trackOf(project,entry.clip.track);
   }catch(e){console.warn('Audio de la vidéo non intégré',e)}
  }
  const audioResult=await prepareAudio(project,media,Store,ctx,destination,status);sources.push(...audioResult.sources);
  const renderer=createCanvasRenderer(project,width,height,assets.images,new Map(videoEntries.map(x=>[x.clip.id,x.element])));
  canvasStream=renderer.canvas.captureStream(fps);
  stream=new MediaStream([...canvasStream.getVideoTracks(),...destination.stream.getAudioTracks()]);
  const bitrate=maxSide>=1920?6500000:3200000;
  recorder=makeRecorder(stream,bitrate);
  const chunks=[];
  recorder.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data)};
  recorder.onerror=e=>{error=e.error||new Error('Une erreur est survenue pendant l’encodage.');try{if(recorder.state!=='inactive')recorder.stop()}catch(_){}};
  const stopped=new Promise(resolve=>{recorder.onstop=resolve});
  status('Export en cours…');$('#vexportCancel').hidden=false;$('#vexportStart').hidden=true;
  recorder.start(1000);
  // Align canvas frames, video playback and scheduled audio on one start instant.
  startedAt=performance.now()+Math.max(0,(audioResult.startAt-ctx.currentTime)*1000);
  const videoByClip=new Map(videoEntries.map(x=>[x.clip.id,x]));
  let currentVideoId=null;
  const baseClips=project.clips.filter(c=>trackOf(project,c.track)?.type==='video'&&mediaLookup(media,c.mid));
  const tick=now=>{
   if(isCancelled()||error||((now-startedAt)/1000)>=duration){
    if(recorder&&recorder.state!=='inactive')recorder.stop();
    return;
   }
   if(now<startedAt){renderer.draw(0);raf=requestAnimationFrame(tick);return}
   const time=Math.max(0,(now-startedAt)/1000);
   renderer.draw(time);
   const base=renderer.activeBase(time);
   if(base){
    const entry=videoByClip.get(base.id);
    if(entry){
     const el=entry.element,local=time-(Number(base.start)||0),wanted=srcTimeOf(base,local),track=trackOf(project,base.track);
     if(currentVideoId!==base.id){
      videoEntries.forEach(x=>{if(x.clip.id!==base.id)x.element.pause()});
      currentVideoId=base.id;el.preload='auto';if(el.readyState<2)el.load();el.playbackRate=speedOf(base);el.muted=false;
      try{el.currentTime=wanted}catch(e){}
      if(!base.reverse)el.play().catch(e=>{error=new Error('Impossible de lire une vidéo pendant l’export : '+(e.message||''));try{if(recorder.state!=='inactive')recorder.stop()}catch(_){}});
     }else{
      el.playbackRate=speedOf(base);
      if(base.reverse){if(!el.paused)el.pause();if(Math.abs((el.currentTime||0)-wanted)>.03){try{el.currentTime=wanted}catch(e){}}}
      else{if(Math.abs((el.currentTime||0)-wanted)>.4){try{el.currentTime=wanted}catch(e){}}if(el.paused)el.play().catch(()=>{})}
     }
     if(entry.audioGain){
      const muted=!!(base.muted||track?.muted||base.reverse);
      const volume=muted?0:clamp(base.volume??1,0,1)*clamp(track?.volume??1,0,1)*clamp(project.masterVolume??1,0,1);
      const fade=audioEnvelope(base,time);
      entry.audioGain.gain.setTargetAtTime(volume*fade,ctx.currentTime,.025);
     }
    }else{
     videoEntries.forEach(x=>x.element.pause());currentVideoId=null;
    }
   }else{videoEntries.forEach(x=>x.element.pause());currentVideoId=null}
   progress(time/duration);
   status('Export en cours · '+fmt(time)+' / '+fmt(duration));
   raf=requestAnimationFrame(tick);
  };
  renderer.draw(0);raf=requestAnimationFrame(tick);
  await stopped;
  if(error)throw error;
  if(isCancelled())throw new Error('__CANCELLED__');
  const mime=recorder.mimeType||'video/webm';
  const blob=new Blob(chunks,{type:mime});
  if(!blob.size)throw new Error('Le fichier exporté est vide. Essaie une qualité inférieure.');
  return {blob,mime,width,height,duration,filename:(String(project.name||'atelier-video').trim().replace(/[\\/:*?"<>|]+/g,'-').replace(/\s+/g,'-').slice(0,70)||'atelier-video')+'.'+(mime.includes('mp4')?'mp4':'webm')};
 }finally{
  if(raf)cancelAnimationFrame(raf);
  sources.forEach(s=>{try{s.stop()}catch(_){}});
  videoEntries.forEach(e=>{try{e.element.pause();e.element.removeAttribute('src');e.element.load()}catch(_){}});
  if(recorder&&recorder.state!=='inactive'){try{recorder.stop()}catch(_){}}
  if(stream)stream.getTracks().forEach(t=>t.stop());
  if(canvasStream)canvasStream.getTracks().forEach(t=>t.stop());
  if(ctx){try{await ctx.close()}catch(_){}}
  cleanupUrls();
 }
}
function ensureModal(){
 if(modal?.isConnected)return modal;
 modal=document.createElement('div');modal.id='vexportDialog';modal.className='vexport-backdrop';modal.hidden=true;
 modal.innerHTML='<section class="vexport-card" role="dialog" aria-modal="true" aria-labelledby="vexportTitle"><header><div><span class="mono">ATELIER · RENDU LOCAL</span><h2 id="vexportTitle">Exporter le montage</h2></div><button type="button" class="btn soft" data-export-close aria-label="Fermer">×</button></header><div class="vexport-form"><label>Qualité<select id="vexportQuality"><option value="1280">720p · léger, conseillé sur téléphone</option><option value="1920" selected>1080p · haute qualité</option></select></label><label>Images par seconde<select id="vexportFps"><option value="24">24 i/s</option><option value="30" selected>30 i/s</option></select></label><p class="vexport-note">Le format sera choisi automatiquement selon les possibilités du navigateur (MP4 ou WebM). L’export se fait en temps réel : un montage de 2 minutes demande environ 2 minutes de rendu. Sur téléphone, le réglage 720p limite la charge mémoire et améliore la stabilité.</p><div class="vexport-running" id="vexportRunning" hidden><div class="vexport-progress"><span id="vexportProgress"></span></div><div class="vexport-progress-meta"><span id="vexportStatus">Préparation…</span><b id="vexportPercent">0 %</b></div></div><div class="vexport-result" id="vexportResult" hidden><b>Export terminé</b><span id="vexportResultMeta"></span><div class="vexport-result-actions"><a id="vexportDownload" class="btn primary" download>Télécharger la vidéo</a><button type="button" id="vexportShare" class="btn soft" hidden>Partager / enregistrer</button></div></div><p class="vexport-error" id="vexportError" hidden></p><footer><button type="button" class="btn soft" data-export-close>Fermer</button><button type="button" class="btn primary" id="vexportStart">Lancer l’export</button><button type="button" class="btn soft danger" id="vexportCancel" hidden>Annuler l’export</button></footer></div></section>';
 document.body.appendChild(modal);
 modal.addEventListener('click',e=>{
  if(e.target===modal||e.target.closest('[data-export-close]')){if(runState)return;close();return}
  if(e.target.closest('#vexportStart'))start();
  if(e.target.closest('#vexportShare'))shareResult();
  if(e.target.closest('#vexportCancel')){if(runState)runState.cancelled=true;$('#vexportCancel').disabled=true;$('#vexportStatus').textContent='Annulation…'}
 });
 return modal;
}
function close(){
 if(runState)return;
 if(resultUrl){URL.revokeObjectURL(resultUrl);resultUrl=null}
 exportedFile=null;
 if(modal){modal.hidden=true;modal.querySelector('#vexportDownload').removeAttribute('href');modal.querySelector('#vexportShare').hidden=true}
}
function shareResult(){
 if(!exportedFile||!navigator.share)return;
 navigator.share({files:[exportedFile],title:exportedFile.name})
  .catch(e=>{if(e?.name!=='AbortError')A.toast('Le partage a échoué. Utilise le bouton Télécharger.',4500)});
}
function open(args){
 ensureModal();
 modal._args=args;modal.hidden=false;
 $('#vexportRunning').hidden=true;$('#vexportResult').hidden=true;$('#vexportError').hidden=true;
 $('#vexportStart').hidden=false;$('#vexportStart').disabled=false;$('#vexportCancel').hidden=true;$('#vexportCancel').disabled=false;
 if(resultUrl){URL.revokeObjectURL(resultUrl);resultUrl=null}
 exportedFile=null;$('#vexportShare').hidden=true;
 const quality=$('#vexportQuality');
 if(window.matchMedia&&window.matchMedia('(max-width: 760px)').matches)quality.value='1280';
 else quality.value='1920';
}
async function start(){
 if(runState)return;
 const args=modal._args,settings={quality:$('#vexportQuality').value,fps:$('#vexportFps').value};
 if(!args?.project||!args?.Store){$('#vexportError').textContent='Le projet ou le stockage est introuvable.';$('#vexportError').hidden=false;return}
 $('#vexportStart').disabled=true;$('#vexportRunning').hidden=false;$('#vexportResult').hidden=true;$('#vexportError').hidden=true;
 $('#vexportProgress').style.width='0%';$('#vexportPercent').textContent='0 %';
 runState={cancelled:false};
 $('#vexportCancel').hidden=false;$('#vexportCancel').disabled=false;$('#vexportStart').hidden=true;
 const state=runState;
 let audioContext=null;
 try{
  if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream)throw new Error('L’export local n’est pas pris en charge par ce navigateur. Mets Safari, Chrome ou Firefox à jour.');
  const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)throw new Error('Le moteur audio de ce navigateur n’est pas disponible.');
  audioContext=new Ctx();
  const resumePromise=audioContext.resume();
  const result=await runExport({...args,onState:state},settings,{context:audioContext,resumePromise});
  if(state.cancelled)throw new Error('__CANCELLED__');
  if(resultUrl)URL.revokeObjectURL(resultUrl);
  resultUrl=URL.createObjectURL(result.blob);
  $('#vexportDownload').href=resultUrl;$('#vexportDownload').download=result.filename;
  try{exportedFile=new File([result.blob],result.filename,{type:result.mime});if(navigator.share&&navigator.canShare&&navigator.canShare({files:[exportedFile]}))$('#vexportShare').hidden=false}catch(_){}
  const size=result.blob.size<1048576?(result.blob.size/1024).toFixed(0)+' Ko':(result.blob.size/1048576).toFixed(1)+' Mo';
  $('#vexportResultMeta').textContent=result.filename+' · '+result.width+' × '+result.height+' · '+fmt(result.duration)+' · '+size;
  $('#vexportResult').hidden=false;$('#vexportRunning').hidden=true;
 }catch(e){
  if(audioContext&&audioContext.state!=='closed'){try{await audioContext.close()}catch(_){}}
  $('#vexportRunning').hidden=true;
  if(e.message==='__CANCELLED__'){$('#vexportError').textContent='Export annulé.';$('#vexportError').hidden=false}
  else{$('#vexportError').textContent=e.message||'Une erreur est survenue pendant l’export.';$('#vexportError').hidden=false}
 }finally{
  runState=null;$('#vexportStart').disabled=false;$('#vexportStart').hidden=false;$('#vexportCancel').hidden=true;$('#vexportCancel').disabled=false;
 }
}
A.VideoExport={open,close};
})(window.A);
