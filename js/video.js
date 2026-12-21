/* Atelier — module vidéo : projets, médias, timeline multipiste et prévisualisation */
(function(A){
'use strict';
const $=A.$, S=A.S, Store=A.Store;
let project=null, urls=new Map(), activeClip=null, busy=false;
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
function back(){A.S.activeModule='';project=null;activeClip=null;urls.forEach(URL.revokeObjectURL);urls.clear();root().hidden=true;$('#home').querySelectorAll(':scope > .cont,:scope > .block,:scope > .mobnav').forEach(x=>x.hidden=false);A.renderHome();A.setSeg($('.modules'),b=>b.dataset.mod==='carrousel')}
function save(){if(!project)return;project.up=Date.now();const i=S.projects.findIndex(p=>p.id===project.id);if(i<0)S.projects.push(project);else S.projects[i]=project;Store.put('projects',project).catch(e=>{console.error(e);A.toast('Enregistrement impossible. Vérifie ta connexion.')});}
function mediaFor(id){return S.media.find(m=>m.id===id)}
async function blobUrl(m){if(urls.has(m.id))return urls.get(m.id);const b=await Store.getBlob(m.path);const u=URL.createObjectURL(b);urls.set(m.id,u);return u}
function selected(){return project?.clips.find(c=>c.id===activeClip)||null}
function clipDuration(c){return Math.max(.1,(c.out??c.duration)-(c.in||0))}
function total(){return project?.clips.reduce((n,c)=>Math.max(n,(c.start||0)+clipDuration(c)),0)||0}
function render(){
 if(!project){root().innerHTML='<div class="vhome-head"><div><span class="mono">ATELIER · STUDIO VIDÉO</span><h1 class="serif">Tes montages</h1><p>Un espace dédié à la création et au montage vidéo.</p></div><button class="btn primary big" data-vnew>＋ Nouveau montage</button></div><div class="vproject-grid">'+(list().map(p=>'<button class="vproject" data-vopen="'+esc(p.id)+'"><span class="vproject-art">▶</span><b>'+esc(p.name)+'</b><small>'+p.clips.length+' média(s) · Modifié '+A.ago(p.up)+'</small></button>').join('')||'<div class="vempty"><span>◫</span><b>Ton espace vidéo est prêt.</b><p>Crée un montage pour commencer à importer tes vidéos, sons et musiques.</p></div>')+'</div>';return}
 const clip=selected(), media=clip&&mediaFor(clip.mid), len=Math.max(1,total()), scale=Math.min(100,Math.max(28,720/len));
 root().innerHTML='<header class="vhead"><button class="btn soft" data-vback>← Projets</button><input class="vname" id="vname" value="'+esc(project.name)+'" aria-label="Nom du montage"><span class="vsave">Enregistré localement + cloud</span><button class="btn primary" data-vexport disabled title="Export vidéo en préparation">Exporter</button></header>'+
 '<div class="vworkspace"><section class="vpreview"><div class="vpreview-frame">'+(media&&media.type.startsWith('video/')?'<video id="vplayer" playsinline controls></video>':media&&media.type.startsWith('audio/')?'<div class="vaudio-preview"><span>♫</span><audio id="vplayer" controls></audio></div>':media&&media.type.startsWith('image/')?'<img id="vstill" alt="Aperçu du média">':'<div class="vplaceholder"><span>▶</span><b>Prévisualisation</b><small>Sélectionne un clip vidéo dans la timeline</small></div>')+'</div><div class="vpreview-meta"><span>'+esc(media?.name||'Aucun média sélectionné')+'</span><span>'+fmt(project.playhead||0)+' / '+fmt(len)+'</span></div></section>'+
 '<aside class="vinspector"><div class="vpanel-title">Médias du montage</div><label class="vimport">＋ Importer des fichiers<input id="vfiles" type="file" accept="video/*,audio/*,image/*" multiple hidden></label><p class="vhelp">Vidéos, sons, musiques et images. Les originaux sont conservés dans ta bibliothèque Atelier.</p>'+
 (clip?'<div class="vpanel-title">Clip sélectionné</div><label class="vfield">Début source (s)<input id="vin" type="number" min="0" step=".1" value="'+(clip.in||0)+'"></label><label class="vfield">Fin source (s)<input id="vout" type="number" min=".1" step=".1" value="'+(clip.out??clip.duration)+'"></label><label class="vfield">Vitesse<select id="vspeed">'+[.25,.5,.75,1,1.25,1.5,2].map(n=>'<option value="'+n+'" '+((clip.speed||1)===n?'selected':'')+'>'+n+'×</option>').join('')+'</select></label><button class="btn soft" data-vsplit>Scinder à la tête de lecture</button><button class="btn soft danger" data-vdelete>Supprimer le clip</button>':'<div class="vselection-hint">Sélectionne un clip pour régler son découpage et sa vitesse.')+'</div></aside></div>'+
 '<section class="vtimeline"><div class="vt-toolbar"><b>Timeline</b><span>'+fmt(len)+' · '+project.fps+' i/s</span><button class="btn soft sm" data-vadd>＋ Ajouter un média</button></div><div class="vt-scroll"><div class="vt-ruler" style="min-width:'+Math.max(760,len*scale+220)+'px">'+Array.from({length:Math.ceil(len/5)+1},(_,i)=>'<span style="left:'+(i*5*scale)+'px">'+fmt(i*5)+'</span>').join('')+'</div>'+project.tracks.map(t=>'<div class="vtrack"><div class="vtrack-label"><b>'+esc(t.name)+'</b><small>'+t.type.toUpperCase()+'</small></div><div class="vtrack-lane" data-track="'+t.id+'" style="min-width:'+Math.max(760,len*scale+220)+'px">'+project.clips.filter(c=>c.track===t.id).map(c=>{const m=mediaFor(c.mid);return '<button class="vclip '+(c.id===activeClip?'selected':'')+' '+t.type+'" data-vclip="'+c.id+'" draggable="true" style="left:'+((c.start||0)*scale)+'px;width:'+Math.max(54,clipDuration(c)*scale)+'px"><b>'+esc(m?.name||'Média')+'</b><small>'+fmt(clipDuration(c))+'</small></button>'}).join('')+'</div></div>').join('')+'<div class="vplayline" style="left:'+(project.playhead*scale+155)+'px"></div></div><div class="vt-footer"><button class="btn soft" data-vplay>▶ Lecture</button><button class="btn soft" data-vstop>■ Stop</button><span>Glisse les clips pour les repositionner · sélectionne un clip pour le découper</span></div></section>';
 if(media){blobUrl(media).then(u=>{if(!root().hidden&&selected()?.mid===media.id){const v=$('#vplayer'),im=$('#vstill');if(v){v.src=u;v.currentTime=Math.max(0,clip.in||0);v.playbackRate=clip.speed||1;v.ontimeupdate=()=>{if(project&&selected()?.id===clip.id){project.playhead=(v.currentTime-(clip.in||0))+(clip.start||0);const meta=root().querySelector('.vpreview-meta span:last-child');if(meta)meta.textContent=fmt(project.playhead)+' / '+fmt(Math.max(1,total()))}}}if(im)im.src=u}}).catch(e=>console.warn('media preview',e))}
}
async function importFiles(files){
 if(!project||busy)return;busy=true;A.toast('Import des médias…',0);
 try{
  for(const file of [...files]){
   if(!/^(video|audio|image)\//.test(file.type))continue;
   const id=uid(),path=await Store.putBlob(id,file),d=file.type.startsWith('image/')?0:await duration(file);
   const m={id,path,name:file.name,type:file.type,size:file.size,duration:d,up:Date.now(),space:project.space};
   await Store.put('media',m);S.media.push(m);
   const track= file.type.startsWith('audio/')?'a1':'v1';
   const end=project.clips.filter(c=>c.track===track).reduce((n,c)=>Math.max(n,(c.start||0)+clipDuration(c)),0);
   project.clips.push({id:uid(),mid:id,track,start:end,in:0,out:d||5,duration:d||5,speed:1});
  }
  save();A.toast('Médias importés.');render();
 }catch(e){console.error(e);A.toast('Import interrompu : '+(e.message||'erreur de stockage'),5000)}
 finally{busy=false}
}
function open(id){const p=S.projects.find(x=>x.id===id&&x.kind==='video'&&!x.del);if(!p)return;project=p;project.tracks ||= [{id:'v1',type:'video',name:'Vidéo 1'},{id:'a1',type:'audio',name:'Audio 1'}];project.clips ||= [];activeClip=project.clips[0]?.id||null;showShell();render()}
A.openVideoHome=()=>{project=null;showShell();render()};
A.closeVideoView=()=>{back()};
root().addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-vnew')){project=blank();S.projects.push(project);await Store.put('projects',project);activeClip=null;render();return}
 if(b.hasAttribute('data-vback')){save();project=null;render();return}
 if(b.dataset.vopen){open(b.dataset.vopen);return}
 if(b.dataset.vclip){activeClip=b.dataset.vclip;const c=selected();project.playhead=c.start||0;render();return}
 if(b.hasAttribute('data-vadd')){$('#vfiles').click();return}
 if(b.hasAttribute('data-vdelete')){project.clips=project.clips.filter(c=>c.id!==activeClip);activeClip=project.clips[0]?.id||null;save();render();return}
 if(b.hasAttribute('data-vsplit')){const c=selected();if(!c)return;const local=(project.playhead||0)-(c.start||0)+(c.in||0);if(local<=c.in+.1||local>= (c.out??c.duration)-.1){A.toast('Place la tête de lecture à l’intérieur du clip.');return}const next={...c,id:uid(),start:project.playhead,in:local};c.out=local;project.clips.push(next);activeClip=next.id;save();render();return}
 if(b.hasAttribute('data-vplay')){const v=$('#vplayer');if(v)v.play().catch(()=>{});return}
 if(b.hasAttribute('data-vstop')){const v=$('#vplayer');if(v){v.pause();v.currentTime=0}return}
 if(b.hasAttribute('data-vexport'))A.toast('L’export vidéo sera activé dans la prochaine étape.',3500);
});
root().addEventListener('change',e=>{
 if(e.target.id==='vfiles'){importFiles(e.target.files||[]);e.target.value='';return}
 const c=selected();if(!c)return;
 if(e.target.id==='vin')c.in=A.clamp(Number(e.target.value)||0,0,(c.out??c.duration)-.1);
 if(e.target.id==='vout')c.out=A.clamp(Number(e.target.value)||0,(c.in||0)+.1,c.duration||999999);
 if(e.target.id==='vspeed')c.speed=Number(e.target.value)||1;
 if(e.target.id==='vname')project.name=e.target.value.trim()||'Montage sans titre';
 save();render();
});
root().addEventListener('dragstart',e=>{const b=e.target.closest('[data-vclip]');if(b)e.dataTransfer.setData('text/plain',b.dataset.vclip)});
root().addEventListener('dragover',e=>{if(e.target.closest('.vtrack-lane'))e.preventDefault()});
root().addEventListener('drop',e=>{const lane=e.target.closest('.vtrack-lane');if(!lane)return;e.preventDefault();const c=project?.clips.find(x=>x.id===e.dataTransfer.getData('text/plain'));if(!c)return;c.track=lane.dataset.track;const rect=lane.getBoundingClientRect();const len=Math.max(1,total()),scale=Math.min(100,Math.max(28,720/len));c.start=Math.max(0,(e.clientX-rect.left)/scale);save();render()});
root().addEventListener('input',e=>{if(e.target.id==='vname'&&project){project.name=e.target.value;save()}});
A.on('sync',()=>{if(project&& !root().hidden)render()});
})(window.A);
