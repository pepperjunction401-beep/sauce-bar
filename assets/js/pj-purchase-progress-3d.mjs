/* Pepper Junction Purchase Progress 3D — presentation only.
 * GLBs: assets/badges/purchase-progress/3D/3D_purchase_progress_<art-slug_with_underscores>.glb
 * A single WebGL context renders into independent card snapshots.
 * No wallet, award, cart, or redemption calculations occur here.
 */
const PERIOD=10000, COOLDOWN=2000, TAU=Math.PI*2;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
export function nextPair(ids,after=0){
  if(!ids.length)return [];
  let i=ids.findIndex(n=>n>after);
  if(i<0)i=0;
  return ids.slice(i,i+2);
}
export function modelPath(src){
  const match=String(src).match(/(?:^|\/)badge-purchase-progress-([a-z-]+)\.png$/);
  return match?'assets/badges/purchase-progress/3D/3D_purchase_progress_'+match[1].replace(/-/g,'_')+'.glb':null;
}
export function mount(frame){
  const doc=frame?.contentDocument, panel=document.getElementById('panel-depot');
  if(!doc||!panel||!window.IntersectionObserver||!window.ResizeObserver)return ()=>{};
  const entries=[...doc.querySelectorAll('#purchase-progress .pj-progress-card')].map((card,index)=>{
    const host=card.querySelector('.pj-progress-globe'), image=host?.querySelector('img');
    return {id:index+1,card,host,image,path:modelPath(image?.getAttribute('src')),
      ratio:0,model:null,loading:false,failed:false,epoch:0,canvas:null,yaw:0,pitch:0,roll:0,zoom:1};
  }).filter(e=>e.host&&e.image&&e.path);
  if(entries.length!==10)return ()=>{};
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let disposed=false, raf=0, cooldownTimer=0, modules=null, renderer=null, T=null, pending=0;
  let pair=[], pairStart=0, cursor=0, manual=null, holdUntil=0, visibleKey='', suspended=false;
  let engineFailed=false;
  const pointers=new Map(), removers=[];
  function listen(target,type,handler,opts){target.addEventListener(type,handler,opts);removers.push(()=>target.removeEventListener(type,handler,opts));}
  function open(){
    return !disposed&&!document.hidden&&!document.body.hidden&&frame.isConnected&&frame.contentDocument===doc&&!frame.hidden&&!panel.hidden&&
      document.getElementById('station-account-settings')?.hidden!==false&&
      document.getElementById('pj-cart-toggle')?.getAttribute('aria-expanded')!=='true';
  }
  function qualified(e){return !e.card.classList.contains('unearned')&&e.card.getAttribute('aria-disabled')!=='true';}
  function full(e){
    if(!open()||e.ratio<1||!e.card.querySelector('.pj-progress-history')?.hidden)return false;
    const b=e.host.getBoundingClientRect(), f=frame.getBoundingClientRect(), v=window.visualViewport;
    const left=v?.offsetLeft||0, top=v?.offsetTop||0, right=left+(v?.width||document.documentElement.clientWidth), bottom=top+(v?.height||document.documentElement.clientHeight);
    const nav=document.querySelector('.station-tabs')?.getBoundingClientRect();
    const ceiling=Math.max(top,nav&&nav.top<=top+1?nav.bottom:top);
    if(b.width<=0||b.height<=0||f.left+b.left<left-.01||f.right< f.left+b.right-.01||
      f.left+b.right>right+.01||f.top+b.top<ceiling-.01||f.top+b.bottom>bottom+.01||
      b.top<-.01||b.bottom>f.height+.01)return false;
    // Check nested horizontal swipe lanes immediately, not only the async observer.
    for(let a=e.card.parentElement;a&&a!==doc.body;a=a.parentElement){
      const style=doc.defaultView.getComputedStyle(a), r=a.getBoundingClientRect();
      if(/auto|scroll|hidden|clip/.test(style.overflowX)&&(b.left<r.left+a.clientLeft-.01||b.right>r.left+a.clientLeft+a.clientWidth+.01))return false;
      if(/auto|scroll|hidden|clip/.test(style.overflowY)&&(b.top<r.top+a.clientTop-.01||b.bottom>r.top+a.clientTop+a.clientHeight+.01))return false;
    }
    return true;
  }
  function disposeModel(root){
    if(!root)return;
    const geometries=new Set(), materials=new Set(), textures=new Set();
    root.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of (Array.isArray(o.material)?o.material:o.material?[o.material]:[])){materials.add(m);for(const v of Object.values(m))if(v?.isTexture)textures.add(v);}});
    geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());
  }
  function restore(e){
    if(e.canvas){e.canvas.remove();e.canvas=null;}
    e.image.style.visibility='';e.host.style.touchAction='';e.host.style.cursor='';
    e.host.removeAttribute('tabindex');e.host.removeAttribute('role');e.host.removeAttribute('aria-label');
  }
  function release(e){
    e.epoch++;e.loading=false;restore(e);
    if(e.model)disposeModel(e.model.root);
    e.model=null;e.lastEarned=undefined;e.yaw=e.pitch=e.roll=0;e.zoom=1;
  }
  function releaseRenderer(){
    if(renderer){const old=renderer;renderer=null;old.dispose();old.forceContextLoss();}
  }
  function engineError(error){
    if(disposed)return;
    engineFailed=true;console.warn('Purchase Progress 3D unavailable; retaining original artwork',error);
    pair=[];manual=null;pointers.clear();entries.forEach(release);releaseRenderer();
  }
  async function engine(){
    if(engineFailed)throw Error('Renderer unavailable');
    if(!modules)modules=Promise.all([import('three'),import('three/addons/loaders/GLTFLoader.js')]);
    const [three,loader]=await modules;
    if(disposed||!open())return null;
    T=three;
    if(!renderer){
      renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'low-power'});
      renderer.setClearColor(0x000000,0);
      renderer.outputColorSpace=T.SRGBColorSpace;
      renderer.toneMapping=T.ACESFilmicToneMapping;
      renderer.toneMappingExposure=1.15;
      const activeRenderer=renderer;
      renderer.domElement.addEventListener('webglcontextlost',ev=>{ev.preventDefault();if(renderer===activeRenderer)engineError('WebGL context lost');},{once:true});
    }
    return loader.GLTFLoader;
  }
  function snapshot(e){
    if(!e.model||!renderer||!full(e))return;
    const w=Math.max(1,Math.round(e.host.clientWidth*Math.min(devicePixelRatio||1,1.75)));
    const h=Math.max(1,Math.round(e.host.clientHeight*Math.min(devicePixelRatio||1,1.75)));
    if(w<2||h<2)return;
    const {scene,camera,turn,tilt,side}=e.model;
    const aspect=w/h, span=1.316/e.zoom;
    camera.left=-span*Math.max(1,aspect);camera.right=-camera.left;
    camera.top=span*Math.max(1,1/aspect);camera.bottom=-camera.top;camera.updateProjectionMatrix();
    const earned=qualified(e);
    for(const m of e.model.materials){
      const milk=m.name==='PJ_GLOBE_MILK_GLASS';
      m.emissive.setRGB(1,milk?.83:.88,milk?.60:.70);
      m.emissiveIntensity=earned?(milk?.55*.65:.55):0;
    }
    turn.rotation.y=earned?e.yaw:0;tilt.rotation.x=0;side.rotation.z=0;
    renderer.setSize(w,h,false);renderer.render(scene,camera);
    if(!e.canvas){
      e.canvas=doc.createElement('canvas');e.canvas.setAttribute('aria-hidden','true');
      e.canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
    }
    if(e.canvas.width!==w)e.canvas.width=w;if(e.canvas.height!==h)e.canvas.height=h;
    const ctx=e.canvas.getContext('2d');if(!ctx)throw Error('Snapshot canvas unavailable');
    ctx.clearRect(0,0,w,h);ctx.drawImage(renderer.domElement,0,0);
    if(!e.canvas.isConnected)e.host.appendChild(e.canvas);
    e.image.style.visibility='hidden';
    e.host.style.touchAction=earned?'pan-y':'';e.host.style.cursor=earned?'grab':'';
    if(earned){e.host.tabIndex=0;e.host.setAttribute('role','group');e.host.setAttribute('aria-label',(e.image.alt||'Purchase Progress globe')+' interactive 3D. Drag horizontally or use left and right arrows to rotate; Home to reset.');}
    else {e.host.removeAttribute('tabindex');e.host.removeAttribute('role');e.host.removeAttribute('aria-label');}
  }
  async function load(e){
    if(e.loading||e.model||e.failed||engineFailed||!full(e))return;
    e.loading=true;pending++;const epoch=++e.epoch;let root=null;
    try{
      // Deterministic registration: no per-token code or manifest edit. Probe once
      // per session for a missing file, and never import Three.js for absent GLBs.
      const url=new URL(e.path,location.href);
      const probe=await fetch(url,{method:'HEAD',cache:'no-cache'});
      if(disposed||epoch!==e.epoch||!full(e))return;
      if((probe.headers.get('content-type')||'').includes('text/html'))throw Error('Unexpected HTML model response');
      if(!probe.ok){if(probe.status===404||probe.status===410)e.failed=true;else throw Error('Model probe '+probe.status);return;}
      const Loader=await engine();
      if(!Loader||disposed||epoch!==e.epoch||!full(e))return;
      const gltf=await new Loader().loadAsync(url.href);root=gltf.scene;
      if(disposed||epoch!==e.epoch||!full(e))return;
      const box=new T.Box3().setFromObject(root), size=box.getSize(new T.Vector3()), center=box.getCenter(new T.Vector3());
      const max=Math.max(size.x,size.y,size.z);if(!Number.isFinite(max)||max<=0)throw Error('Invalid model bounds');
      const normalized=new T.Group();root.position.sub(center);normalized.add(root);normalized.scale.setScalar(2.35/max);
      // Authoring contract: obverse faces +Z, up is +Y. Pilot will verify orientation.
      const scene=new T.Scene(), turn=new T.Group(), tilt=new T.Group(), side=new T.Group();
      scene.add(turn);turn.add(tilt);tilt.add(side);side.add(normalized);
      const camera=new T.OrthographicCamera(-1.52,1.52,1.52,-1.52,.01,100);camera.position.set(0,0,7);camera.lookAt(0,0,0);
      scene.add(new T.HemisphereLight(0xffffff,0x7d705b,2));
      for(const [x,y,z,intensity] of [[3,5,5,2],[-4,2,-4,1.4]]){
        const light=new T.DirectionalLight(0xffffff,intensity);light.position.set(x,y,z);scene.add(light);
      }
      const materials=new Set();root.traverse(o=>{for(const m of (Array.isArray(o.material)?o.material:o.material?[o.material]:[]))if(m.emissive&&['PJ_GLOBE_MILK_GLASS','PJ_GLOBE_PRINTED_LENS'].includes(m.name))materials.add(m);});
      if(!['PJ_GLOBE_MILK_GLASS','PJ_GLOBE_PRINTED_LENS'].every(name=>[...materials].some(m=>m.name===name)))throw Error('Globe illumination materials missing');
      e.model={root,scene,camera,turn,tilt,side,materials};root=null;snapshot(e);
    }catch(error){
      if(epoch===e.epoch&&!disposed){e.failed=true;release(e);console.warn('Purchase Progress globe fallback',e.id,error);}
    }finally{
      if(root)disposeModel(root);
      pending--;if(epoch===e.epoch)e.loading=false;
      wake();
    }
  }
  function front(e){
    e.yaw=e.pitch=e.roll=0;e.zoom=1;
    if(e.model&&full(e))snapshot(e);
  }
  function resetPair(){
    pair.forEach(e=>{if(e!==manual)front(e);});pair=[];pairStart=0;
  }
  function finishManual(){
    if(!manual)return;
    pointers.clear();holdUntil=performance.now()+COOLDOWN;
    clearTimeout(cooldownTimer);cooldownTimer=setTimeout(wake,COOLDOWN+10);wake();
  }
  function startManual(e){
    if(!e.model||!full(e)||!qualified(e))return false;
    if(manual!==e){if(manual)front(manual);manual=null;resetPair();pointers.clear();manual=e;}
    holdUntil=Infinity;clearTimeout(cooldownTimer);return true;
  }
  function suspend(){
    cancelAnimationFrame(raf);raf=0;clearTimeout(cooldownTimer);
    if(!suspended){suspended=true;pair=[];pairStart=0;manual=null;pointers.clear();holdUntil=0;entries.forEach(release);releaseRenderer();visibleKey='';cursor=0;}
  }
  function tick(now){
    raf=0;if(disposed)return;
    try{
      const isOpen=open();
      if(!isOpen||engineFailed){
        suspend();return;
      }
      suspended=false;
      const visible=entries.filter(full);
      for(const e of visible){if(e.model&&e.lastEarned!==qualified(e)){e.lastEarned=qualified(e);front(e);}}
      for(const e of entries)if(!visible.includes(e)&&(e.model||e.loading||e.canvas)){if(manual===e){manual=null;pointers.clear();holdUntil=0;}release(e);}
      const key=visible.map(e=>e.id+':'+qualified(e)).join(',');
      if(key!==visibleKey){resetPair();cursor=0;visibleKey=key;}
      // At most two simultaneous asset loads; only visible, verified tokens.
      for(const e of visible){if(pending>=2)break;if(!e.model&&!e.loading&&!e.failed)load(e);}
      if(!visible.length){pair=[];manual=null;pointers.clear();holdUntil=0;releaseRenderer();return;}
      const ready=visible.filter(e=>e.model&&qualified(e));
      if(manual){
        if(!ready.includes(manual)){manual=null;pointers.clear();holdUntil=0;}
        else if(now>=holdUntil){front(manual);manual=null;holdUntil=0;}
        else {if(pointers.size)wake();return;}
      }
      if(reduced.matches){resetPair();return;}
      if(pair.some(e=>!ready.includes(e)))resetPair();
      if(pair.length&&now-pairStart>=PERIOD){
        pair.forEach(front);cursor=pair[pair.length-1].id;pair=[];pairStart=0;
      }
      if(!pair.length&&ready.length){
        // Preserve left-to-right order even when models finish loading out of order.
        const candidates=visible.filter(e=>!e.failed&&qualified(e));
        const next=nextPair(candidates.map(e=>e.id),cursor).map(id=>candidates.find(e=>e.id===id));
        if(next.every(e=>e.model)){pair=next;pairStart=now;pair.forEach(front);}
      }
      if(pair.length){
        const angle=TAU*clamp((now-pairStart)/PERIOD,0,1);
        pair.forEach(e=>{e.yaw=angle;snapshot(e);});wake();
      }
    }catch(error){engineError(error);}
  }
  function wake(){if(!disposed&&!raf)raf=requestAnimationFrame(tick);}
  for(const e of entries){
    listen(e.host,'pointerdown',ev=>{
      if(ev.button!==0||!startManual(e))return;
      ev.preventDefault();e.host.setPointerCapture(ev.pointerId);pointers.set(ev.pointerId,{x:ev.clientX,y:ev.clientY});
    });
    listen(e.host,'pointermove',ev=>{
      if(manual!==e||!pointers.has(ev.pointerId)||!full(e))return;
      const old=pointers.get(ev.pointerId), others=[...pointers].filter(([id])=>id!==ev.pointerId);
      if(!others.length)e.yaw+=(ev.clientX-old.x)*.014;
      pointers.set(ev.pointerId,{x:ev.clientX,y:ev.clientY});try{snapshot(e);}catch(error){engineError(error);}
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture'])listen(e.host,type,ev=>{if(manual===e&&pointers.delete(ev.pointerId)&&!pointers.size)finishManual();});
    listen(e.host,'keydown',ev=>{
      if(!['ArrowLeft','ArrowRight','Home'].includes(ev.key)||!startManual(e))return;
      ev.preventDefault();const step=Math.PI/18;
      if(ev.key==='ArrowLeft')e.yaw-=step;
      else if(ev.key==='ArrowRight')e.yaw+=step;
      else e.yaw=0;
      try{snapshot(e);finishManual();}catch(error){engineError(error);}
    });
  }
  const observer=new IntersectionObserver(changes=>{
    for(const change of changes){const e=entries.find(item=>item.host===change.target);if(e)e.ratio=change.intersectionRatio;}
    wake();
  },{threshold:[0,1]});
  entries.forEach(e=>observer.observe(e.host));
  function stateChanged(){if(!open())suspend();else wake();}
  const stateObserver=new MutationObserver(stateChanged);
  entries.forEach(e=>{stateObserver.observe(e.card,{attributes:true,attributeFilter:['class','aria-disabled']});const history=e.card.querySelector('.pj-progress-history');if(history)stateObserver.observe(history,{attributes:true,attributeFilter:['hidden']});});
  for(const el of [frame,panel,document.body,document.getElementById('station-account-settings'),document.getElementById('pj-cart-toggle')].filter(Boolean))stateObserver.observe(el,{attributes:true,attributeFilter:['hidden','aria-expanded']});
  listen(document,'visibilitychange',stateChanged);listen(window,'scroll',wake,{passive:true});
  listen(doc,'scroll',wake,{capture:true,passive:true});listen(window,'resize',wake);
  listen(reduced,'change',wake);if(window.visualViewport){listen(window.visualViewport,'resize',wake);listen(window.visualViewport,'scroll',wake);}
  const resize=new ResizeObserver(()=>{try{for(const e of entries)if(e.model&&full(e))snapshot(e);}catch(error){engineError(error);}wake();});
  entries.forEach(e=>resize.observe(e.host));
  function destroy(){
    if(disposed)return;disposed=true;cancelAnimationFrame(raf);clearTimeout(cooldownTimer);
    observer.disconnect();stateObserver.disconnect();resize.disconnect();removers.splice(0).forEach(fn=>fn());
    entries.forEach(release);releaseRenderer();
  }
  listen(window,'pagehide',ev=>{if(ev.persisted)suspend();else destroy();});
  listen(window,'pageshow',stateChanged);wake();return destroy;
}
