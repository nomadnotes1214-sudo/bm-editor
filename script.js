const $ = id => document.getElementById(id);
const state = { media: [], clips: [], selected: null, zoom: 1, current: 0, duration: 0 };
const video = $('previewVideo'), image = $('previewImage');
let toastTimer;

function toast(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2400)}
function fmt(s){s=Math.max(0,Number(s)||0);return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(Math.floor(s%60)).padStart(2,'0')}.${Math.floor((s%1)*10)}`}
function safeName(name){return name.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}

window.addEventListener('load',()=>setTimeout(()=>$('preloader').classList.add('hide'),1500));

function importMediaFiles(files){
  [...files].forEach(file=>{
    const item={id:crypto.randomUUID(),file,url:URL.createObjectURL(file),type:file.type.startsWith('video')?'video':file.type.startsWith('image')?'image':'audio',name:file.name,duration:0};
    state.media.push(item);
    if(item.type==='video'&&state.clips.length===0&&typeof window.previewUploadedMedia==='function')window.previewUploadedMedia(item);
    if(item.type==='video'){const probe=document.createElement('video');probe.preload='metadata';probe.src=item.url;probe.onloadedmetadata=()=>{item.duration=probe.duration;renderMedia()}}
    if(item.type==='audio'){const probe=new Audio();probe.src=item.url;probe.onloadedmetadata=()=>{item.duration=probe.duration;renderMedia()}}
  });
  renderMedia();
}
[$('mediaInput'),$('audioInput')].forEach(input=>input.addEventListener('change',e=>{
  importMediaFiles(e.target.files);
  e.target.value='';
}));
function renderMedia(){
  const list=$('mediaList');
  if(!state.media.length){list.innerHTML='<div class="empty">Your imported files will appear here.</div>';return}
  list.innerHTML=state.media.map(m=>`<div class="media-item"><span>${m.type==='video'?'🎬':m.type==='image'?'🖼️':'♫'} ${safeName(m.name)}</span><button data-add="${m.id}">Add to timeline</button></div>`).join('');
  list.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>addClip(b.dataset.add));
}
function addClip(id,kind){
  const m=state.media.find(x=>x.id===id);if(!m)return;
  const clip={id:crypto.randomUUID(),mediaId:id,type:kind||m.type,name:m.name,duration:m.duration||(m.type==='image'?5:10),start:0,end:m.duration||(m.type==='image'?5:10)};
  state.clips.push(clip);renderTimeline();selectClip(clip.id);toast('Added to timeline');
}
function renderTimeline(){
  const tracks={video:[],image:[],overlay:[],audio:[]};
  state.clips.forEach(c=>{const key=c.type==='audio'?'audio':c.type==='overlay'?'overlay':'video';tracks[key].push(c)});
  const draw=(arr,cls='')=>arr.length?arr.map(c=>`<div class="clip ${cls} ${state.selected===c.id?'selected':''}" draggable="true" data-clip="${c.id}"><div class="clip-name">${safeName(c.name)}</div><small>${fmt(c.end-c.start)}</small></div>`).join(''):'<div class="track-empty">Empty track</div>';
  $('videoTrack').innerHTML=draw(tracks.video);$('overlayTrack').innerHTML=draw(tracks.overlay);$('audioTrack').innerHTML=draw(tracks.audio,'audio');
  document.querySelectorAll('[data-clip]').forEach(el=>{
    el.onclick=()=>selectClip(el.dataset.clip);
    el.ondragstart=e=>e.dataTransfer.setData('text/plain',el.dataset.clip);
    el.ondragover=e=>e.preventDefault();
    el.ondrop=e=>{e.preventDefault();const from=e.dataTransfer.getData('text/plain'),to=el.dataset.clip;const a=state.clips.findIndex(c=>c.id===from),b=state.clips.findIndex(c=>c.id===to);if(a>=0&&b>=0){const [m]=state.clips.splice(a,1);state.clips.splice(b,0,m);renderTimeline()}};
  });
}
function selectClip(id){
  state.selected=id;const c=state.clips.find(x=>x.id===id);renderTimeline();
  if(!c){$('inspectorContent').textContent='Select a clip on the timeline to edit its settings.';return}
  const m=state.media.find(x=>x.id===c.mediaId);
  if(m&&m.type!=='audio')showPreview(m);
  $('inspectorContent').innerHTML=`<div class="field"><label>Clip name</label><div class="value">${safeName(c.name)}</div></div>
  <div class="field"><label>Start time (seconds)</label><input id="clipStart" type="number" min="0" step=".1" value="${c.start}"></div>
  <div class="field"><label>End time (seconds)</label><input id="clipEnd" type="number" min=".1" step=".1" value="${c.end}"></div>
  <div class="field"><label>Clip duration</label><div class="value">${fmt(c.end-c.start)}</div></div>
  <button class="wide" id="applyTrim">Apply trim</button>
  <button class="wide" id="addTextBtn">Add text overlay</button>`;
  $('applyTrim').onclick=()=>{const s=Math.max(0,Number($('clipStart').value)),e=Math.max(s+.1,Number($('clipEnd').value));c.start=s;c.end=e;renderTimeline();selectClip(id);};
  $('addTextBtn').onclick=addText;
}
function showPreview(m){
  video.pause();video.classList.remove('active');image.classList.remove('active');$('previewEmpty').style.display='none';
  if(m.type==='video'){video.src=m.url;video.currentTime=0;video.classList.add('active');state.duration=m.duration||0}
  else if(m.type==='image'){image.src=m.url;image.classList.add('active');state.duration=5}
  else {$('previewEmpty').style.display='block'}
  updateTime();
}
function addText(){
  const text=prompt('Enter your text:','Your title');if(!text)return;
  $('textOverlay').textContent=text;toast('Text overlay added to preview. Export text rendering is not included in this starter build.');
}
$('playBtn').onclick=()=>{if(video.classList.contains('active')){if(video.paused)video.play();else video.pause();$('playBtn').textContent=video.paused?'▶':'Ⅱ'}else toast('Select a video clip first')};
video.addEventListener('timeupdate',updateTime);
function updateTime(){$('timeDisplay').textContent=`${fmt(video.currentTime)} / ${fmt(video.duration||state.duration)}`}
$('ratioSelect').onchange=e=>{$('previewStage').style.aspectRatio=e.target.value};
$('splitBtn').onclick=()=>{
  const c=state.clips.find(x=>x.id===state.selected);if(!c){toast('Select a clip first');return}
  const mid=(c.start+c.end)/2;if(c.end-c.start<.4){toast('Clip is too short to split');return}
  const second={...c,id:crypto.randomUUID(),start:mid};c.end=mid;state.clips.splice(state.clips.indexOf(c)+1,0,second);renderTimeline();toast('Clip split into two parts');
};
$('deleteBtn').onclick=()=>{const i=state.clips.findIndex(c=>c.id===state.selected);if(i<0){toast('Select a clip first');return}state.clips.splice(i,1);state.selected=null;renderTimeline();$('inspectorContent').textContent='Select a clip on the timeline to edit its settings.';toast('Clip deleted')};
$('zoomIn').onclick=()=>{state.zoom=Math.min(2,state.zoom+.1);toast('Timeline zoom: '+Math.round(state.zoom*100)+'%')};
$('zoomOut').onclick=()=>{state.zoom=Math.max(.5,state.zoom-.1);toast('Timeline zoom: '+Math.round(state.zoom*100)+'%')};
document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>{if(b.dataset.tool==='text')addText();else if(b.dataset.tool==='audio'){const m=state.media.find(x=>x.type==='audio');if(m)addClip(m.id);else $('mediaInput').click()}else{const m=state.media.find(x=>x.type==='image'||x.type==='video');if(m){const c={id:crypto.randomUUID(),mediaId:m.id,type:'overlay',name:m.name,duration:m.duration||5,start:0,end:m.duration||5};state.clips.push(c);renderTimeline();selectClip(c.id)}else toast('Import a photo or video first')}});
$('newProjectBtn').onclick=()=>{if(confirm('Start a new project? Current timeline clips will be cleared.')){state.clips=[];state.selected=null;renderTimeline();video.pause();video.removeAttribute('src');video.load();video.classList.remove('active');image.classList.remove('active');$('previewEmpty').style.display='block';$('textOverlay').textContent='';$('projectStatus').textContent='Untitled project';toast('New project created')}};
$('exportBtn').onclick=()=>{
  const hasVideo=state.clips.some(c=>c.type==='video'||c.type==='image');
  if(!hasVideo){toast('Add a video or photo to the timeline first');return}
  toast('This starter uses browser preview. MP4 rendering/export needs a video processing engine (for example FFmpeg.wasm); it is not yet implemented.');
};
renderMedia();renderTimeline();

const mobileWorkspace=document.querySelector('.workspace');
const mobileTabButtons=document.querySelectorAll('.mobile-tabs [data-mobile-tab]');
function activateMobileTab(tabName){
  mobileWorkspace.dataset.mobileTab=tabName;
  mobileTabButtons.forEach(tab=>tab.setAttribute('aria-pressed',String(tab.dataset.mobileTab===tabName)));
  const section=document.querySelector(`[data-mobile-section="${tabName}"]`);
  if(section)section.scrollTop=0;
  if(tabName==='inspector')$('inspectorContent').scrollTop=0;
}
mobileTabButtons.forEach(button=>button.onclick=()=>activateMobileTab(button.dataset.mobileTab));
activateMobileTab('editor');

document.querySelectorAll('[data-radial-action]').forEach(button=>button.addEventListener('click',()=>{
  switch(button.dataset.radialAction){
    case 'media':activateMobileTab('media');break;
    case 'layer':activateMobileTab('tools');break;
    case 'audio':activateMobileTab('media');$('audioInput').click();break;
    case 'record':toast('Microphone recording is not available in this app yet. Use Audio to add a voice-over.');break;
    case 'captions':activateMobileTab('captions');break;
    case 'export':$('exportBtn').click();break;
    case 'play':$('playBtn').click();break;
  }
}));

document.querySelectorAll('[data-landscape-action]').forEach(button=>button.addEventListener('click',()=>{
  switch(button.dataset.landscapeAction){
    case 'back':activateMobileTab('editor');break;
    case 'undo':$('undoBtn').click();break;
    case 'redo':$('redoBtn').click();break;
    case 'frame':$('canvasSizeControls').open=!$('canvasSizeControls').open;break;
    case 'adjust':activateMobileTab('inspector');break;
    case 'delete':$('deleteBtn').click();break;
  }
}));

const landscapeModeBtn=$('landscapeModeBtn');
landscapeModeBtn.onclick=async()=>{
  const message=$('landscapeMessage');
  landscapeModeBtn.disabled=true;
  landscapeModeBtn.textContent='Switching to landscape...';
  try{
    if(!document.fullscreenElement){
      if(typeof document.documentElement.requestFullscreen!=='function')throw new Error('Fullscreen is unavailable');
      await document.documentElement.requestFullscreen();
    }
    const orientation=window.screen&&window.screen.orientation;
    if(!orientation||typeof orientation.lock!=='function')throw new Error('Orientation lock is unavailable');
    await orientation.lock('landscape');
  }catch{
    let fullscreenExitFailed=false;
    if(document.fullscreenElement&&typeof document.exitFullscreen==='function'){
      try{await document.exitFullscreen()}catch{fullscreenExitFailed=true}
    }
    message.textContent=fullscreenExitFailed
      ?'This browser could not switch orientation or exit fullscreen. Rotate your phone sideways to continue.'
      :'This browser could not switch orientation automatically. Rotate your phone sideways; the editor will open in landscape.';
    message.classList.add('landscape-error');
    landscapeModeBtn.textContent='Try landscape mode again';
    landscapeModeBtn.disabled=false;
  }
};
