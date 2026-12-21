/* Atelier — module vidéo : projets, médias, timeline multipiste et prévisualisation */
(function(A){
'use strict';
const $=A.$, S=A.S, Store=A.Store;
let project=null, urls=new Map(), activeClip=null, busy=false, zoom=48, snapEnabled=true, dragState=null;
let audioContext=null, audioBuffers=new Map(), audioNodes=[], playRaf=0, playing=false, playStartedAt=0, playStartPos=0;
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
function clipDuration(c){return Math.max(.1,(c.out??c.duration)-(c.in||0))}
function clipSpeed(c){return A.clamp(Number(c.speed)||1,.25,2)}
function timelineDuration(c){return clipDuration(c)/clipSpeed(c)}
function total(){return project?.clips.reduce((n,c)=>Math.max(n,(c.start||0)+timelineDuration(c)),0)||0}
function stopAudioNodes(){
 if(playRaf)cancelAnimationFrame(playRaf);playRaf=0;playing=false;
 audioNodes.forEach(n=>{try{n.source.stop()}catch(e){}try{n.source.disconnect();n.gain.disconnect()}catch(e){}});
 audioNodes=[];const player=$('#vplayer');if(player&&player.tagName==='VIDEO')player.pause();
}
function pauseTimeline(){
 if(playing&&audioContext&&project)project.playhead=Math.min(total(),playStartPos+Math.max(0,audioContext.currentTime-playStartedAt));
 stopAudioNodes();const v=$('#vplayer');if(v&&v.tagName==='VIDEO')v.pause();if(project)save();updatePlaybackUi();
}
function resetTimeline(){
 pauseTimeline();if(!project)return;project.playhead=0;
 const c=selected(),m=c&&mediaFor(c.mid),v=$('#vplayer');
 if(v&&v.tagName==='VIDEO'&&m?.type.startsWith('video/')){try{v.currentTime=Math.max(0,c.in||0)}catch(e){}}
 save();updatePlaybackUi();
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
  const selectedClip=selected(),selectedMedia=selectedClip&&mediaFor(selectedClip.mid),videoEl=$('#vplayer'),selectedTrack=selectedClip&&project.tracks.find(t=>t.id===selectedClip.track);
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
   const pos=playStartPos+Math.max(0,ctx.currentTime-playStartedAt);project.playhead=Math.min(total(),pos);
   const c=selected(),m=c&&mediaFor(c.mid),v=$('#vplayer'),track=c&&project.tracks.find(t=>t.id===c.track);
   if(v&&v.tagName==='VIDEO'&&m?.type.startsWith('video/')){
    const local=pos-(c.start||0),durationOnTimeline=timelineDuration(c);
    if(local>=0&&local<durationOnTimeline&&v.readyState>=1){
     const wanted=(Number(c.in)||0)+local*clipSpeed(c);
     v.muted=!!(c.muted||track?.muted);
     v.volume=A.clamp(Number(c.volume??1),0,1)*A.clamp(Number(track?.volume??1),0,1)*A.clamp(Number(project.masterVolume??1),0,1)*audioEnvelope(c,local,0);
     if(Math.abs(v.currentTime-wanted)>.22){try{v.currentTime=wanted}catch(e){}}
     if(v.paused)v.play().catch(()=>{});
    }else if(!v.paused)v.pause();
   }
   updatePlaybackUi();
   if(pos>=total()){project.playhead=total();stopAudioNodes();if(v&&v.tagName==='VIDEO')v.pause();save();updatePlaybackUi();return}
   playRaf=requestAnimationFrame(tick);
  };
  updatePlaybackUi();playRaf=requestAnimationFrame(tick);
 }catch(e){stopAudioNodes();console.error('Lecture audio multipiste',e);A.toast('Lecture audio impossible : '+(e.message||'fichier illisible'),6000)}
}
function render(){
 if(!project){root().innerHTML='<div class="vhome-head"><div><span class="mono">ATELIER · STUDIO VIDÉO</span><h1 class="serif">Tes montages</h1><p>Un espace dédié à la création et au montage vidéo.</p></div><button class="btn primary big" data-vnew>＋ Nouveau montage</button></div><div class="vproject-grid">'+(list().map(p=>'<button class="vproject" data-vopen="'+esc(p.id)+'"><span class="vproject-art">▶</span><b>'+esc(p.name)+'</b><small>'+p.clips.length+' média(s) · Modifié '+A.ago(p.up)+'</small></button>').join('')||'<div class="vempty"><span>◫</span><b>Ton espace vidéo est prêt.</b><p>Crée un montage pour commencer à importer tes vidéos, sons et musiques.</p></div>')+'</div>';return}
 const clip=selected(), media=clip&&mediaFor(clip.mid), clipTrack=clip&&project.tracks.find(t=>t.id===clip.track), audioSelected=!!(clip&&(media?.type.startsWith('audio/')||media?.type.startsWith('video/'))), len=Math.max(10,total(),project.playhead||0), scale=zoom, width=Math.max(760,len*scale+80);
 const ruler=Array.from({length:Math.ceil(len/5)+1},(_,i)=>'<span style="left:'+(i*5*scale)+'px">'+fmt(i*5)+'</span>').join('');
 const tracks=project.tracks.map(t=>'<div class="vtrack"><div class="vtrack-label"><b>'+esc(t.name)+'</b><small>'+t.type.toUpperCase()+'</small><button class="vtrack-mute" data-vtrack-mute="'+t.id+'">'+(t.muted?'Son coupé':'Son actif')+'</button><button class="vtrack-remove" data-vtrack-remove="'+t.id+'" title="Supprimer cette piste" aria-label="Supprimer '+esc(t.name)+'">×</button></div><div class="vtrack-lane" data-track="'+t.id+'" style="width:'+width+'px">'+project.clips.filter(c=>c.track===t.id).map(c=>{const m=mediaFor(c.mid);return '<div class="vclip '+(c.id===activeClip?'selected':'')+' '+t.type+'" data-vclip="'+c.id+'" style="left:'+((c.start||0)*scale)+'px;width:'+Math.max(34,timelineDuration(c)*scale)+'px"><span class="vtrim left" data-edge="left" title="Rogner le début"></span><b>'+esc(m?.name||'Média')+'</b><small>'+fmt(timelineDuration(c))+'</small><span class="vtrim right" data-edge="right" title="Rogner la fin"></span></div>'}).join('')+'</div></div>').join('');
 root().innerHTML='<header class="vhead"><button class="btn soft" data-vback>← Projets</button><input class="vname" id="vname" value="'+esc(project.name)+'" aria-label="Nom du montage"><span class="vsave">Sauvegarde automatique</span><button class="btn primary" data-vexport disabled title="Export vidéo en préparation">Exporter</button></header>'+
 '<div class="vworkspace"><section class="vpreview"><div class="vpreview-frame">'+(media&&media.type.startsWith('video/')?'<video id="vplayer" playsinline controls></video>':media&&media.type.startsWith('audio/')?'<div class="vaudio-preview"><span>♫</span><audio id="vplayer" controls></audio></div>':media&&media.type.startsWith('image/')?'<img id="vstill" alt="Aperçu du média">':'<div class="vplaceholder"><span>▶</span><b>Prévisualisation</b><small>Sélectionne un clip vidéo dans la timeline</small></div>')+'</div><div class="vpreview-meta"><span>'+esc(media?.name||'Aucun média sélectionné')+'</span><span>'+fmt(project.playhead||0)+' / '+fmt(len)+'</span></div></section>'+
 '<aside class="vinspector"><div class="vpanel-title">Médias du montage</div><label class="vimport">＋ Importer des fichiers<input id="vfiles" type="file" accept="video/*,audio/*,image/*" multiple hidden></label><p class="vhelp">Vidéos, sons, musiques et images. Les originaux sont conservés dans ta bibliothèque Atelier.</p>'+
 (clip?'<div class="vpanel-title">Clip sélectionné</div><label class="vfield">Début source (s)<input id="vin" type="number" min="0" step=".1" value="'+(clip.in||0)+'"></label><label class="vfield">Fin source (s)<input id="vout" type="number" min=".1" step=".1" value="'+(clip.out??clip.duration)+'"></label><label class="vfield">Vitesse<select id="vspeed">'+[.25,.5,.75,1,1.25,1.5,2].map(n=>'<option value="'+n+'" '+((clip.speed||1)===n?'selected':'')+'>'+n+'×</option>').join('')+'</select></label>'+(audioSelected?'<div class="vpanel-title">Réglages audio</div><button class="btn soft" data-vclip-mute>'+(clip.muted?'Activer le son':'Couper le son du clip')+'</button><label class="vfield">Volume du clip <output id="vvolumeLabel">'+Math.round(Number(clip.volume??1)*100)+' %</output><input class="vrange" id="vvolume" type="range" min="0" max="100" step="1" value="'+Math.round(Number(clip.volume??1)*100)+'"></label><label class="vfield">Fondu entrant (s)<input id="vfadein" type="number" min="0" max="'+timelineDuration(clip).toFixed(1)+'" step=".1" value="'+(Number(clip.fadeIn)||0)+'"></label><label class="vfield">Fondu sortant (s)<input id="vfadeout" type="number" min="0" max="'+timelineDuration(clip).toFixed(1)+'" step=".1" value="'+(Number(clip.fadeOut)||0)+'"></label><label class="vfield">Volume de la piste <output id="vtrackvolumeLabel">'+Math.round(Number(clipTrack?.volume??1)*100)+' %</output><input class="vrange" id="vtrackvolume" type="range" min="0" max="100" step="1" value="'+Math.round(Number(clipTrack?.volume??1)*100)+'"></label><p class="vhelp">Les fondus sont appliqués à la lecture. Les réglages sont conservés dans le projet.</p>':'')+'<button class="btn soft" data-vsplit>Scinder à la tête de lecture</button><button class="btn soft danger" data-vdelete>Supprimer le clip</button>':'<div class="vselection-hint">Sélectionne un clip pour régler son découpage et sa vitesse.')+'</div></aside></div>'+
 '<section class="vtimeline"><div class="vt-toolbar"><b>Timeline</b><span>'+fmt(len)+' · '+project.fps+' i/s</span><div class="vt-controls"><button class="btn soft sm" data-vzoom="-1" aria-label="Dézoomer">−</button><button class="btn soft sm" data-vzoom="1" aria-label="Zoomer">＋</button><button class="btn soft sm '+(snapEnabled?'on':'')+'" data-vsnap>🧲 Aimant '+(snapEnabled?'activé':'désactivé')+'</button><button class="btn soft sm" data-vtrack="video">＋ Piste vidéo</button><button class="btn soft sm" data-vtrack="audio">＋ Piste audio</button><button class="btn soft sm" data-vadd>＋ Média</button></div></div><div class="vt-scroll"><div class="vt-ruler" data-vruler style="width:'+width+'px">'+ruler+'</div>'+tracks+'<div class="vplayline" style="left:'+(project.playhead*scale)+'px"></div></div><div class="vt-footer"><button class="btn soft" data-vplay>▶ Lecture</button><button class="btn soft" data-vstop>■ Stop</button><label class="vmaster">Volume général <input class="vrange" id="vmaster" type="range" min="0" max="100" step="1" value="'+Math.round(Number(project.masterVolume??1)*100)+'"></label><span>Déplace un clip · tire ses bords pour le rogner · clique sur la règle pour placer la tête de lecture</span></div></section>';
 if(media){blobUrl(media).then(u=>{if(!root().hidden&&selected()?.mid===media.id){const v=$('#vplayer'),im=$('#vstill');if(v){v.src=u;v.currentTime=Math.max(0,clip.in||0);v.playbackRate=clip.speed||1;const track=project.tracks.find(t=>t.id===clip.track);v.muted=!!(clip.muted||track?.muted);v.volume=A.clamp(Number(clip.volume??1),0,1)*A.clamp(Number(track?.volume??1),0,1)*A.clamp(Number(project.masterVolume??1),0,1);v.ontimeupdate=()=>{if(project&&selected()?.id===clip.id){project.playhead=(v.currentTime-(clip.in||0))*(clip.speed||1)+(clip.start||0);const meta=root().querySelector('.vpreview-meta span:last-child');if(meta)meta.textContent=fmt(project.playhead)+' / '+fmt(Math.max(1,total()))}}}if(im)im.src=u}}).catch(e=>console.warn('media preview',e))}
}
async function importFiles(files){
 if(!project||busy)return;busy=true;A.toast('Import des médias…',0);
 try{
  for(const file of [...files]){
   if(!/^(video|audio|image)\//.test(file.type))continue;
   const id=uid(),path=await Store.putBlob(id,file),d=file.type.startsWith('image/')?0:await duration(file);
   const m={id,path,name:file.name,type:file.type,size:file.size,duration:d,up:Date.now(),space:project.space};
   await Store.put('media',m);S.media.push(m);
   let track=project.tracks.find(t=>t.type===(file.type.startsWith('audio/')?'audio':'video'))?.id;
   if(!track){const type=file.type.startsWith('audio/')?'audio':'video';track=uid();project.tracks.push({id:track,type,name:(type==='audio'?'Audio ':'Vidéo ')+(project.tracks.filter(t=>t.type===type).length+1),muted:false})}
   const end=project.clips.filter(c=>c.track===track).reduce((n,c)=>Math.max(n,(c.start||0)+timelineDuration(c)),0);
   project.clips.push({id:uid(),mid:id,track,start:end,in:0,out:d||5,duration:d||5,speed:1});
  }
  save();A.toast('Médias importés.');render();
 }catch(e){console.error(e);A.toast('Import interrompu : '+(e.message||'erreur de stockage'),5000)}
 finally{busy=false}
}
function open(id){stopAudioNodes();audioBuffers.clear();const p=S.projects.find(x=>x.id===id&&x.kind==='video'&&!x.del);if(!p)return;project=p;project.tracks ||= [{id:'v1',type:'video',name:'Vidéo 1'},{id:'a1',type:'audio',name:'Audio 1'}];project.clips.forEach(c=>{if(!c.track)c.track='v1';if(!project.tracks.some(t=>t.id===c.track))project.tracks.push({id:c.track,type:c.track.startsWith('a')?'audio':'video',name:'Piste récupérée'});c.speed=clipSpeed(c);c.volume=A.clamp(Number(c.volume??1),0,1);c.fadeIn=Math.max(0,Number(c.fadeIn)||0);c.fadeOut=Math.max(0,Number(c.fadeOut)||0);c.muted=!!c.muted});project.tracks.forEach(t=>{t.volume=A.clamp(Number(t.volume??1),0,1);t.muted=!!t.muted});project.masterVolume=A.clamp(Number(project.masterVolume??1),0,1);project.clips ||= [];activeClip=project.clips[0]?.id||null;showShell();render()}
A.openVideoHome=()=>{project=null;showShell();render()};
A.closeVideoView=()=>{back()};
root().addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-vnew')){project=blank();S.projects.push(project);await Store.put('projects',project);activeClip=null;render();return}
 if(b.hasAttribute('data-vback')){save();project=null;render();return}
 if(b.dataset.vopen){open(b.dataset.vopen);return}
 if(b.dataset.vclip){if(playing)pauseTimeline();activeClip=b.dataset.vclip;const c=selected();project.playhead=c.start||0;render();return}
 if(b.dataset.vtrackMute){if(playing)pauseTimeline();const t=project.tracks.find(x=>x.id===b.dataset.vtrackMute);if(t){t.muted=!t.muted;save();render()}return}
 if(b.hasAttribute('data-vclip-mute')){if(playing)pauseTimeline();const c=selected();if(c){c.muted=!c.muted;save();render()}return}
 if(b.hasAttribute('data-vadd')){$('#vfiles').click();return}
 if(b.dataset.vzoom){zoom=A.clamp(zoom+(Number(b.dataset.vzoom)>0?8:-8),20,120);render();return}
 if(b.hasAttribute('data-vsnap')){snapEnabled=!snapEnabled;render();return}
 if(b.dataset.vtrack){const n=project.tracks.filter(t=>t.type===b.dataset.vtrack).length+1;project.tracks.push({id:uid(),type:b.dataset.vtrack,name:(b.dataset.vtrack==='video'?'Vidéo ':'Audio ')+n,muted:false});save();render();return}
 if(b.dataset.vtrackRemove){const t=project.tracks.find(x=>x.id===b.dataset.vtrackRemove);if(!t)return;if(project.clips.some(c=>c.track===t.id)){A.toast('Déplace ou supprime les clips de cette piste avant de la retirer.');return}if(project.tracks.length<=1){A.toast('Garde au moins une piste.');return}project.tracks=project.tracks.filter(x=>x.id!==t.id);save();render();return}
 if(b.hasAttribute('data-vdelete')){project.clips=project.clips.filter(c=>c.id!==activeClip);activeClip=project.clips[0]?.id||null;save();render();return}
 if(b.hasAttribute('data-vsplit')){const c=selected();if(!c)return;const local=(Number(c.in)||0)+((project.playhead||0)-(c.start||0))*clipSpeed(c);if(local<=c.in+.1||local>= (c.out??c.duration)-.1){A.toast('Place la tête de lecture à l’intérieur du clip.');return}const next={...c,id:uid(),start:project.playhead,in:local};c.out=local;project.clips.push(next);activeClip=next.id;save();render();return}
 if(b.hasAttribute('data-vplay')){if(playing)pauseTimeline();else await playTimeline();updatePlaybackUi();return}
 if(b.hasAttribute('data-vstop')){resetTimeline();return}
 if(b.hasAttribute('data-vexport'))A.toast('L’export vidéo sera activé dans la prochaine étape.',3500);
});
root().addEventListener('change',e=>{
 if(e.target.id==='vfiles'){importFiles(e.target.files||[]);e.target.value='';return}
 if(e.target.id==='vname'&&project){project.name=e.target.value.trim()||'Montage sans titre';save();return}
 if(e.target.id==='vmaster'&&project){if(playing)pauseTimeline();project.masterVolume=A.clamp(Number(e.target.value)/100,0,1);save();render();return}
 const c=selected();if(!c)return;
 if(e.target.id==='vin')c.in=A.clamp(Number(e.target.value)||0,0,(c.out??c.duration)-.1);
 if(e.target.id==='vout')c.out=A.clamp(Number(e.target.value)||0,(c.in||0)+.1,c.duration||999999);
 if(e.target.id==='vspeed')c.speed=clipSpeed({...c,speed:Number(e.target.value)||1});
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
 const clipEl=e.target.closest('[data-vclip]');
 if(clipEl&&project){
  const c=project.clips.find(x=>x.id===clipEl.dataset.vclip);if(!c)return;
  activeClip=c.id;project.playhead=c.start||0;const lane=clipEl.parentElement,rect=lane.getBoundingClientRect(),edge=e.target.closest('[data-edge]')?.dataset.edge||'move';
  const originX=e.clientX,originStart=c.start||0,originIn=c.in||0,originOut=c.out??c.duration,px=zoom;
  dragState={c,edge,originX,originStart,originIn,originOut,lane,rect,px};
  clipEl.setPointerCapture?.(e.pointerId);e.preventDefault();return;
 }
 if(e.target.closest('[data-vruler]')&&project){
  const r=e.target.closest('[data-vruler]').getBoundingClientRect();project.playhead=Math.max(0,(e.clientX-r.left)/zoom);save();
  const line=root().querySelector('.vplayline');if(line)line.style.left=(project.playhead*zoom)+'px';
  const meta=root().querySelector('.vpreview-meta span:last-child');if(meta)meta.textContent=fmt(project.playhead)+' / '+fmt(Math.max(1,total()));
 }
});
root().addEventListener('pointermove',e=>{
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
const finishDrag=()=>{if(!dragState)return;dragState=null;save();render()};
root().addEventListener('pointerup',finishDrag);root().addEventListener('pointercancel',finishDrag);
root().addEventListener('input',e=>{
 if(e.target.id==='vname'&&project){project.name=e.target.value;save();return}
 if(e.target.id==='vvolume'&&project){const c=selected();if(c){c.volume=A.clamp(Number(e.target.value)/100,0,1);const o=$('#vvolumeLabel');if(o)o.textContent=Math.round(c.volume*100)+' %'}return}
 if(e.target.id==='vtrackvolume'&&project){const c=selected(),t=c&&project.tracks.find(x=>x.id===c.track);if(t){t.volume=A.clamp(Number(e.target.value)/100,0,1);const o=$('#vtrackvolumeLabel');if(o)o.textContent=Math.round(t.volume*100)+' %'}return}
 if(e.target.id==='vmaster'&&project){project.masterVolume=A.clamp(Number(e.target.value)/100,0,1);return}
});
A.on('sync',()=>{if(project&&!root().hidden&&!playing)render()});
})(window.A);
