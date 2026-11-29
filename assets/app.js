/* ============================================================
   Dashboard stile UmbrelOS - logica applicativa
   ============================================================ */
'use strict';

/* ---------- Utility ---------- */
const $  = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let toastTimer;
function toast(msg){
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=> t.classList.remove('show'), 2200);
}

/* ---------- Archivio immagini (IndexedDB) ---------- */
const store = {
  db: null,
  remote: false,          // acceso da boot() se il server espone /api
  open(){
    if(this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const rq = indexedDB.open('dashboard-files', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('files');
      rq.onsuccess = () => { this.db = rq.result; res(this.db); };
      rq.onerror = () => rej(rq.error);
    });
  },
  async tx(mode){ const db = await this.open(); return db.transaction('files', mode).objectStore('files'); },
  /* IndexedDB non e' disponibile quando la pagina viene aperta con file:// :
     in quel caso si ripiega su localStorage (e, se pieno, sulla sola memoria). */
  async set(k, v){
    if(this.remote){
      try{
        await fetch(API + 'files/' + encodeURIComponent(k), { method:'PUT', body:v });
        return k;
      }catch(e){ /* server irraggiungibile: ripiego sul browser */ }
    }
    try{
      const s = await this.tx('readwrite');
      return await new Promise((r, j) => { const q = s.put(v, k); q.onsuccess = () => r(k); q.onerror = () => j(q.error); });
    }catch(e){
      mem[k] = v;
      try{ localStorage.setItem(LS_FILE + k, v); }
      catch(e2){ volatile = true; }
      return k;
    }
  },
  async del(k){
    if(this.remote){
      try{ await fetch(API + 'files/' + encodeURIComponent(k), { method:'DELETE' }); }catch(e){}
    }
    try{ const s = await this.tx('readwrite'); await new Promise(r => { s.delete(k).onsuccess = () => r(); }); }catch(e){}
    delete mem[k];
    try{ localStorage.removeItem(LS_FILE + k); }catch(e){}
  },
  async all(){
    const out = {};
    if(this.remote){
      try{
        const r = await fetch(API + 'files', { cache:'no-store' });
        if(r.ok) return await r.json();
      }catch(e){}
    }
    try{
      const s = await this.tx('readonly');
      await new Promise(r => {
        const q = s.openCursor();
        q.onsuccess = e => { const c = e.target.result; if(!c){ r(); return; } out[c.key] = c.value; c.continue(); };
        q.onerror = () => r();
      });
    }catch(e){}
    try{
      for(let i = 0; i < localStorage.length; i++){
        const k = localStorage.key(i);
        if(k && k.startsWith(LS_FILE)) out[k.slice(LS_FILE.length)] = localStorage.getItem(k);
      }
    }catch(e){}
    return Object.assign(out, mem);
  }
};
const mem = {};
const LS_FILE = 'dashboard.file.';
let volatile = false;
const blobCache = {};                       // key -> dataURL
const fileSrc = k => blobCache[k] || '';

/* ------------------------------------------------------------
   Configurazione condivisa (solo quando la dashboard gira nel
   container). Se il server espone /api la configurazione e le
   immagini vivono la', uguali su ogni dispositivo; altrimenti si
   continua come prima, dentro al browser.
   Il percorso e' relativo di proposito: funziona anche dietro a un
   reverse proxy che la pubblica in una sottocartella.
   ------------------------------------------------------------ */
const API = 'api/';
let pushTimer = null, pushAvvisato = false;

async function probeRemote(){
  if(location.protocol === 'file:') return false;
  try{
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    const r = await fetch(API + 'health', { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(t);
    if(!r.ok) return false;
    const j = await r.json();
    return !!j.ok;
  }catch(e){ return false; }
}

async function getRemote(){
  try{
    const r = await fetch(API + 'config', { cache: 'no-store' });
    if(r.status === 204) return null;          // il server non ha ancora nulla
    if(!r.ok) return null;
    return await r.json();
  }catch(e){ return null; }
}

async function pushConfig(subito){
  clearTimeout(pushTimer);
  const invia = async () => {
    try{
      const r = await fetch(API + 'config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state)
      });
      if(!r.ok) throw new Error(r.status);
      pushAvvisato = false;
    }catch(e){
      if(!pushAvvisato){
        pushAvvisato = true;
        toast('Server non raggiungibile: le modifiche restano in questo browser');
      }
    }
  };
  if(subito) return invia();
  pushTimer = setTimeout(invia, 500);
}

/* ---------- Stato ---------- */
const LS_KEY = 'dashboard.state.v1';

const DEFAULTS = () => ({
  version: 1,
  user: { name: '' },
  wallpaper: { preset: 'aurora', image: null },
  ui: {
    blur: 0, dim: 12, iconSize: 86, cols: 7, rows: 2,
    labels: true, greeting: false, logo: false, clock: false, searchbar: true, autoGrid: true,
    plate: 'auto', shape: 'squircle', logoFill: 66,
    dockShow: true, dockLabels: true, dockMagnify: true, dockSize: 54, dockGap: 10,
    dockStyle: 'ipad', dockColor: '#ffffff', dockOpacity: 36, dockBlur: 36,
    dockRadius: 30, dockIcon: 23, dockBorder: true, dockShadow: true, dockDots: true,
    dividerStyle: 'line', dividerWidth: 11,
    engine: 'https://duckduckgo.com/?q=',
    widgets: true, todayPin: true, statusDots: true, layoutV2: true,
    pageCal: true, pageMail: true, pageRss: true, newsView: 'mag', mailUnread: false
  },
  items: [],
  dock: [],
  widgets: [],
  library: [],         // app che non stanno sulla Home: si trovano nella Libreria app
  libFolders: []       // cartelle della Libreria, create a mano: [{ id, name }]
});

let state = DEFAULTS();
let page = 0;
let editing = false;

function save(){
  // copia locale: fa da cache e da rete di sicurezza se il server sparisce
  // con il server, le chiavi dei widget non restano nel browser
  try{ localStorage.setItem(LS_KEY, JSON.stringify(store.remote ? withoutSecrets(state) : state)); }
  catch(e){ if(!store.remote) toast('Impossibile salvare: memoria del browser piena'); }
  if(store.remote) pushConfig();
}
/* Prende una configurazione (dal browser o dal server) e la fa propria */
function adopt(s){
  state = Object.assign(DEFAULTS(), s);
  state.ui = Object.assign(DEFAULTS().ui, s.ui || {});
  state.user = Object.assign({name:''}, s.user || {});
  state.wallpaper = Object.assign({preset:'aurora', image:null}, s.wallpaper || {});
  state.items = s.items || []; state.dock = s.dock || [];
  state.library = Array.isArray(s.library) ? s.library : [];
  state.libFolders = Array.isArray(s.libFolders) ? s.libFolders : [];
  // Libreria senza categorie automatiche: le vecchie categorie (quasi tutte
  // dedotte da sole) spariscono una volta; le cartelle ora le crea l'utente
  if(!(s.ui && s.ui.libV3)){
    const pulisci = a => { if(a && 'cat' in a) delete a.cat; };
    state.items.forEach(it => { pulisci(it); (it.items || []).forEach(pulisci); });
    state.dock.forEach(pulisci); state.library.forEach(pulisci);
    state.ui.libV3 = true;
  }
  // configurazioni di prima dei widget: parto con un set di base
  state.widgets = Array.isArray(s.widgets) ? s.widgets : seedWidgets();
  migrate(s);
  if(migrateWidgets()) save();
  // disposizione iPadOS: niente saluto ne' logo sopra le icone (si riattivano dalle impostazioni)
  if(!(s.ui && s.ui.layoutV2)){
    Object.assign(state.ui, { greeting:false, logo:false, layoutV2:true });
    save();
  }
}
function load(){
  try{
    const raw = localStorage.getItem(LS_KEY);
    if(!raw) return false;
    adopt(JSON.parse(raw));
    return true;
  }catch(e){ return false; }
}

/* Configurazioni salvate prima dell'arrivo dello stile iPadOS: se la dock
   era ancora quella predefinita di allora, viene aggiornata al nuovo stile;
   se invece era stata personalizzata si lascia esattamente com'era. */
function migrate(saved){
  const u = saved.ui || {};
  if(u.shape !== undefined) return;
  const eraPredefinita = (u.dockStyle === undefined || u.dockStyle === 'glass') &&
    (u.dockOpacity === undefined || u.dockOpacity === 13) &&
    (u.dockBlur === undefined || u.dockBlur === 28) &&
    (u.dockRadius === undefined || u.dockRadius === 26) &&
    (u.dockIcon === undefined || u.dockIcon === 24);
  if(eraPredefinita){
    Object.assign(state.ui, {
      dockStyle:'ipad', dockColor:'#ffffff', dockOpacity:36, dockBlur:36,
      dockRadius:30, dockIcon:23, dockBorder:true, dockShadow:true
    });
    save();
  }
}

function seedDemo(){
  state.items = DEMO_APPS.map(a => ({ id: uid(), type:'app', newTab:true, ...a }));
  state.dock  = DEMO_DOCK.map(d => d.type === 'divider'
      ? { id: uid(), type:'divider' }
      : { id: uid(), type:'app', newTab:true, ...d });
}

/* Ricerca di un elemento ovunque si trovi */
function allEntries(){
  const out = [];
  state.items.forEach((it, i) => {
    out.push({ item: it, list: state.items, index: i, where: 'grid' });
    if(it.type === 'folder') it.items.forEach((c, j) => out.push({ item: c, list: it.items, index: j, where: 'folder', folder: it }));
  });
  state.dock.forEach((it, i) => out.push({ item: it, list: state.dock, index: i, where: 'dock' }));
  state.library.forEach((it, i) => out.push({ item: it, list: state.library, index: i, where: 'library' }));
  return out;
}
const findEntry = id => allEntries().find(e => e.item.id === id);
function removeById(id){
  const e = findEntry(id);
  if(e){ e.list.splice(e.index, 1); return e.item; }
  return null;
}

/* ---------- Icone ---------- */
const LETTER_COLORS = ['#6366f1','#0ea5e9','#10b981','#f59e0b','#ef4444','#ec4899','#8b5cf6','#14b8a6','#f97316','#64748b'];
function autoColor(str){
  let h = 0; for(const ch of String(str||'?')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return LETTER_COLORS[h % LETTER_COLORS.length];
}
function iconSrc(icon){
  if(!icon) return null;
  if(icon.kind === 'lib'){
    return icon.src === 'selfhst'
      ? selfhstUrl(icon.name, icon.fmt, icon.variant)
      : iconLibUrl(icon.name, icon.fmt);
  }
  if(icon.kind === 'url')  return icon.src;
  if(icon.kind === 'file') return fileSrc(icon.key);
  return null;
}
/* ------------------------------------------------------------
   Sfondo automatico per i loghi trasparenti.

   Gran parte delle icone delle librerie sono loghi su fondo
   trasparente: dentro un riquadro restano "vuote". Qui l'icona viene
   analizzata su una canvas, si capisce se ha i bordi trasparenti e si
   estrae il colore dominante del marchio; da quello si costruisce un
   piatto colorato dietro al logo, come nelle icone di iOS e UmbrelOS.
   Il risultato viene messo in cache, l'analisi si fa una volta sola.
   ------------------------------------------------------------ */
const PLATE_KEY = 'dashboard.icons.plates.v1';
let plateCache = {};
try{ plateCache = JSON.parse(localStorage.getItem(PLATE_KEY) || '{}'); }catch(e){ plateCache = {}; }
let plateTimer;
function plateSave(){
  clearTimeout(plateTimer);
  plateTimer = setTimeout(() => {
    try{
      const keys = Object.keys(plateCache);
      if(keys.length > 600) keys.slice(0, keys.length - 600).forEach(k => delete plateCache[k]);
      localStorage.setItem(PLATE_KEY, JSON.stringify(plateCache));
    }catch(e){}
  }, 900);
}
const plateKey = (icon, src) => (icon && icon.kind === 'file') ? 'f:' + icon.key : src;

function hex2rgb(h){
  const c = String(h || '').replace('#','');
  const n = parseInt(c.length === 3 ? c.split('').map(x => x + x).join('') : c, 16);
  return isNaN(n) ? [255,255,255] : [(n>>16)&255, (n>>8)&255, n&255];
}
const rgb2hex = (r,g,b) => '#' + [r,g,b].map(v => Math.round(clamp(v,0,255)).toString(16).padStart(2,'0')).join('');
function mixHex(a, b, t){
  const x = hex2rgb(a), y = hex2rgb(b);
  return rgb2hex(x[0]+(y[0]-x[0])*t, x[1]+(y[1]-x[1])*t, x[2]+(y[2]-x[2])*t);
}

/* Analisi dell'immagine: bordi trasparenti + colore dominante.
   L'immagine viene ricaricata a parte con crossOrigin, cosi' se il
   server non manda gli header CORS fallisce solo l'analisi e non
   l'icona mostrata a schermo. */
const plateRunning = {};
function analyzeIcon(src){
  if(plateRunning[src]) return plateRunning[src];
  return plateRunning[src] = new Promise(res => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try{
        const N = 32;
        const cv = document.createElement('canvas'); cv.width = cv.height = N;
        const ctx = cv.getContext('2d', { willReadFrequently:true });
        ctx.clearRect(0, 0, N, N);
        ctx.drawImage(im, 0, 0, N, N);
        const d = ctx.getImageData(0, 0, N, N).data;
        let edge = 0, clear = 0, r = 0, g = 0, b = 0, w = 0, lum = 0, lw = 0;
        for(let y = 0; y < N; y++){
          for(let x = 0; x < N; x++){
            const i = (y*N + x) * 4, a = d[i+3];
            if(x < 3 || y < 3 || x >= N-3 || y >= N-3){ edge++; if(a < 26) clear++; }
            if(a > 200){
              const R = d[i], G = d[i+1], B = d[i+2];
              const mx = Math.max(R,G,B), mn = Math.min(R,G,B);
              const sat = mx ? (mx - mn) / mx : 0;
              const k = 0.22 + sat;                 // i colori vivi pesano di piu' del grigio
              r += R*k; g += G*k; b += B*k; w += k;
              lum += 0.299*R + 0.587*G + 0.114*B; lw++;
            }
          }
        }
        if(!w || !lw){ res(null); return; }
        res({
          transparent: clear / edge > 0.5,
          color: rgb2hex(r/w, g/w, b/w),
          lum: (lum/lw) / 255
        });
      }catch(e){ res(null); }        // canvas "sporca": niente analisi
    };
    im.onerror = () => res(null);
    im.src = src;
  });
}

/* Logo scuro -> piatto chiaro nella tinta del marchio; logo chiaro -> piatto scuro.
   Se il logo e' acromatico (bianco, nero, grigio) il piatto tinteggiato verrebbe
   un grigio slavato: meglio bianco o quasi-nero pieni, come nelle icone iOS. */
function plateFrom(info){
  if(!info || !info.transparent) return '';
  const [r, g, b] = hex2rgb(info.color);
  const mx = Math.max(r,g,b), mn = Math.min(r,g,b);
  const sat = mx ? (mx - mn) / mx : 0;
  const scuro = info.lum > 0.62;
  if(sat < 0.13) return scuro ? '#16181f' : '#fbfbfd';
  return scuro ? mixHex(info.color, '#0e1017', 0.70) : mixHex(info.color, '#ffffff', 0.85);
}
function setPlate(el, hex){
  el.classList.add('plated');
  el.style.background = 'linear-gradient(158deg, ' + mixHex(hex, '#ffffff', 0.10) + ', ' + mixHex(hex, '#000000', 0.10) + ')';
}

function applyPlate(el, app, src){
  const mode = (app.icon && app.icon.plate) || state.ui.plate || 'auto';
  if(mode === 'none') return;
  if(mode === 'light') return setPlate(el, '#f2f4f7');
  if(mode === 'dark')  return setPlate(el, '#171a21');
  if(mode.charAt(0) === '#') return setPlate(el, mode);

  const k = plateKey(app.icon, src);
  const hit = plateCache[k];
  if(hit !== undefined){ if(hit) setPlate(el, hit); return; }
  analyzeIcon(src).then(info => {
    const plate = plateFrom(info);
    plateCache[k] = plate; plateSave();
    if(plate) setPlate(el, plate);
    if(el.id === 'pv-icon') fillNote();
  });
}

/* Riempie un contenitore .app-icon con l'icona dell'app */
function paintIcon(el, app){
  const src = iconSrc(app.icon);
  el.style.background = '';
  el.style.backgroundColor = '';
  el.classList.remove('plated');
  if(app.icon && app.icon.fill) el.style.setProperty('--logo-fill', app.icon.fill + '%');
  else el.style.removeProperty('--logo-fill');
  if(src){
    el.innerHTML = `<img src="${esc(src)}" alt="" draggable="false" loading="lazy">`;
    el.querySelector('img').onerror = function(){ this.remove(); el.classList.remove('plated'); el.style.background = ''; letterInto(el, app); };
    applyPlate(el, app, src);
    return;
  }
  letterInto(el, app);
}
function letterInto(el, app){
  const isText = app.icon && app.icon.kind === 'text';
  const txt = isText ? (app.icon.text || '?') : (app.name || '?').trim().slice(0,1).toUpperCase();
  const col = isText ? (app.icon.color || autoColor(app.name)) : autoColor(app.name || app.url);
  el.style.backgroundColor = col;
  el.style.background = `linear-gradient(160deg, ${col}, ${shade(col,-28)})`;
  el.innerHTML = `<span class="letter">${esc(txt)}</span>`;
}
function rgba(hex, a){
  const c = String(hex || '#ffffff').replace('#','');
  if(c.length !== 6) return 'rgba(255,255,255,' + a + ')';
  const n = parseInt(c, 16);
  return 'rgba(' + (n>>16) + ',' + ((n>>8)&255) + ',' + (n&255) + ',' + a.toFixed(3) + ')';
}
function isLight(hex){
  const c = String(hex || '#ffffff').replace('#','');
  if(c.length !== 6) return true;
  const n = parseInt(c, 16);
  return (0.299*(n>>16) + 0.587*((n>>8)&255) + 0.114*(n&255)) > 150;
}
function shade(hex, amt){
  const c = hex.replace('#',''); if(c.length !== 6) return hex;
  const n = parseInt(c,16);
  const r = clamp((n>>16) + amt, 0, 255), g = clamp(((n>>8)&255) + amt, 0, 255), b = clamp((n&255) + amt, 0, 255);
  return '#' + ((r<<16)|(g<<8)|b).toString(16).padStart(6,'0');
}

/* ---------- Rendering ---------- */
function applyUI(){
  const u = state.ui;
  todayLayout();
  // niente da mostrare sopra le icone: la griglia parte dall'alto, alla stessa altezza dell'ora
  $('#hero').classList.toggle('hidden', !u.logo && !u.greeting && (!u.clock || todayPinned() || window.innerWidth <= 640));
  // icone su "posti" fissi, distribuiti su tutto lo spazio, come su iPad e iPhone
  document.body.classList.toggle('slot-grid', todayPinned() || window.innerWidth < 640);
  const root = document.documentElement.style;
  const m = gridMetrics();
  root.setProperty('--icon', m.icon + 'px');
  root.setProperty('--pad-x', m.padX + 'px');
  root.setProperty('--gap-x', m.gapX + 'px');
  root.setProperty('--gap', m.gapY + 'px');
  root.setProperty('--cols', m.cols);
  root.setProperty('--rows', m.rows);
  const dm = dockMetrics();
  root.setProperty('--dock-size', dm.size + 'px');
  root.setProperty('--dock-gap', dm.gap + 'px');
  root.setProperty('--divider-w', dm.divW + 'px');
  $('#dock').classList.toggle('scroll', dm.scroll);
  root.setProperty('--dock-bg', rgba(u.dockColor, u.dockOpacity / 100));
  root.setProperty('--dock-blur', u.dockBlur + 'px');
  root.setProperty('--dock-radius', u.dockRadius + 'px');
  root.setProperty('--dock-icon-radius', u.dockIcon + '%');
  root.setProperty('--dock-border', u.dockBorder
    ? '1px solid rgba(255,255,255,' + (isLight(u.dockColor) ? (0.22 + u.dockOpacity/220).toFixed(2) : '.16') + ')'
    : '1px solid transparent');
  root.setProperty('--dock-shadow', u.dockShadow
    ? '0 14px 38px rgba(0,0,0,.34), 0 2px 8px rgba(0,0,0,.18), inset 0 1px 0 rgba(255,255,255,' +
      (isLight(u.dockColor) ? '.55' : '.16') + ')'
    : 'none');
  document.body.classList.toggle('no-dock-dots', !u.dockDots);
  root.setProperty('--logo-fill', u.logoFill + '%');
  ['squircle','rounded','circle','square'].forEach(k => document.body.classList.toggle('shape-' + k, u.shape === k));
  root.setProperty('--dim', (u.dim/100).toFixed(2));
  $('#wallpaper').style.filter = u.blur ? `blur(${u.blur}px)` : '';
  document.body.classList.toggle('no-labels', !u.labels);
  document.body.classList.toggle('dock-labels', !!u.dockLabels);
  $('#hero-logo').classList.toggle('hidden', !u.logo);
  $('#greeting').classList.toggle('hidden', !u.greeting);
  $('#clock').classList.toggle('hidden', !u.clock);
  $('#search').classList.toggle('hidden', !u.searchbar && !searchForced);
  $('#dock-wrap').classList.toggle('hidden', !u.dockShow);
  $('#desktop').style.paddingBottom = u.dockShow
    ? `calc(${dm.size + 96}px + env(safe-area-inset-bottom))` : '40px';
}
/* La dock deve stare nello schermo: se le icone non ci entrano alla dimensione
   scelta (tipico sul telefono) stringo prima le spaziature, poi le icone, fino
   a un minimo comodo da toccare; oltre quello la dock scorre di lato. */
function dockMetrics(){
  const u = state.ui;
  const icons = state.dock.filter(i => i.type !== 'divider').length + DOCK_SYSTEM.length;
  const phone = window.innerWidth < 640;
  // sul telefono i separatori spariscono: lo spazio va alle icone
  const divs  = phone ? 0 : state.dock.filter(i => i.type === 'divider').length + (state.dock.length ? 1 : 0);
  // con la colonna dei widget la dock sta sotto le icone, non sopra i widget
  const side = typeof todayPinned === 'function' && todayPinned()
    ? (parseFloat(getComputedStyle($('#today')).width) || 320) + 56 : 0;
  const avail = window.innerWidth - side - (phone ? 16 + 16 : 16 + 22);   // margini + padding della dock
  const need  = (size, gap, dw) => icons * size + (icons + divs - 1) * gap + divs * dw;
  let size = u.dockSize, gap = u.dockGap, divW = u.dividerWidth;
  if(phone){
    // come su iPhone: icone grandi, poco spazio fra l'una e l'altra
    gap = Math.min(gap, 8);
    const fit = Math.floor((avail - (icons - 1) * gap) / Math.max(1, icons));
    size = clamp(fit, 46, 64);
    return { size, gap, divW, scroll: need(size, gap, divW) > avail };
  }
  if(need(size, gap, divW) > avail){
    gap  = Math.min(gap, 8);
    divW = Math.min(divW, 12);
    const fit = Math.floor((avail - (icons + divs - 1) * gap - divs * divW) / icons);
    size = clamp(fit, 38, u.dockSize);
  }
  return { size, gap, divW, scroll: need(size, gap, divW) > avail };
}
function applyWallpaper(){
  const w = $('#wallpaper');
  if(state.wallpaper.image && blobCache[state.wallpaper.image]){
    w.style.backgroundImage = `url("${blobCache[state.wallpaper.image]}")`;
  }else{
    const p = WALLPAPERS.find(x => x.id === state.wallpaper.preset) || WALLPAPERS[0];
    w.style.backgroundImage = p.css;
  }
}
function renderGreeting(){
  const h = new Date().getHours();
  const part = h < 5 ? 'Buonanotte' : h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera';
  const n = (state.user.name || '').trim();
  $('#greeting').textContent = part + (n ? `, ${n}.` : '.');
}
function renderClock(){
  const d = new Date();
  $('#clock-time').textContent = d.toLocaleTimeString('it-IT', {hour:'2-digit', minute:'2-digit'});
  $('#clock-date').textContent = d.toLocaleDateString('it-IT', {weekday:'long', day:'numeric', month:'long'});
}

function tileEl(item, ctx){
  const el = document.createElement('div');
  el.className = 'tile';
  el.dataset.id = item.id;
  el.dataset.ctx = ctx;
  el.innerHTML = `<div class="icon-wrap"><div class="app-icon"></div>
      <button class="badge" title="Rimuovi">&#10005;</button></div>
    <div class="label"></div>`;
  const ic = el.querySelector('.app-icon');
  el.querySelector('.label').textContent = item.name || '';
  if(item.type === 'folder'){
    ic.classList.add('folder-icon');
    item.items.slice(0,9).forEach(a => {
      const m = document.createElement('div'); m.className = 'mini';
      const src = iconSrc(a.icon);
      if(src){
        m.innerHTML = `<img src="${esc(src)}" alt="" draggable="false" loading="lazy">`;
        const pl = plateCache[plateKey(a.icon, src)];
        if(pl){ m.classList.add('plated'); m.style.background = pl; }
      }
      else { const c = autoColor(a.name); m.style.background = c; m.innerHTML = `<span class="letter">${esc((a.name||'?').slice(0,1).toUpperCase())}</span>`; }
      ic.appendChild(m);
    });
  }else{
    paintIcon(ic, item);
  }
  el.querySelector('.badge').addEventListener('click', ev => {
    ev.stopPropagation();
    // niente si cancella dalla Home o dalla dock: le app restano nella Libreria
    if(item.type === 'folder' && item.items.length && !confirm(`Eliminare la cartella "${item.name}"? Le ${item.items.length} app che contiene restano nella Libreria app.`)) return;
    retire(item.id);
  });
  el.addEventListener('click', ev => {
    if(el.dataset.moved === '1'){ el.dataset.moved = ''; return; }
    if(Date.now() < swipeClickBlock) return;        // il dito stava sfogliando le pagine
    if(editing){ openEditor(item); return; }
    activate(item);
  });
  el.addEventListener('contextmenu', ev => { ev.preventDefault(); openCtx(ev, item, ctx); });
  attachDrag(el, item, ctx);
  return el;
}

function activate(item){
  if(item.type === 'folder'){ openFolder(item); return; }
  if(!item.url){ openEditor(item); return; }
  const e = findEntry(item.id);
  if(e){ e.item.used = (e.item.used || 0) + 1; e.item.last = Date.now(); save(); }
  const url = normalizeUrl(item.url);
  if(item.newTab === false) location.href = url;
  else window.open(url, '_blank', 'noopener,noreferrer');
}
function normalizeUrl(u){
  u = String(u).trim();
  if(!u) return '#';
  if(/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(u) || u.startsWith('/')) return u;
  return 'http://' + u;
}

/* --- Griglia paginata --- */
/* ------------------------------------------------------------
   Metriche della griglia.
   Spaziature, colonne e righe derivano dalla dimensione delle icone
   e dallo spazio effettivamente disponibile: cambiando la dimensione
   (o ridimensionando la finestra) la griglia si ricalcola e le app
   scivolano da una pagina all'altra.
   ------------------------------------------------------------ */
function effIcon(){
  const max = Math.max(48, Math.min(window.innerWidth, window.innerHeight) * 0.17);
  return Math.round(Math.min(state.ui.iconSize, max));
}
function gridMetrics(){
  const icon = effIcon();
  // sul telefono le tile si stringono: 4 colonne come nella home di iOS/Android
  const narrow = window.innerWidth < 560;
  const padX = narrow ? clamp(Math.round(icon * 0.16), 8, 14)
                      : clamp(Math.round(icon * 0.30), 14, 34);   // margine orizzontale della tile
  const gapX = narrow ? clamp(Math.round(icon * 0.10), 4, 8)
                      : clamp(Math.round(icon * 0.12), 6, 22);    // spazio tra le colonne
  const gapY = clamp(Math.round(icon * 0.34), 16, 46);   // spazio tra le righe
  const cell = icon + padX + gapX;
  const rowH = icon + (state.ui.labels ? 21 : 0) + gapY;

  const w = ($('#pages').clientWidth  || window.innerWidth) - 2;
  const h = ($('#stage').clientHeight || window.innerHeight * 0.45) - 14;
  const fitCols = Math.max(1, Math.floor(w / cell));
  const fitRows = Math.max(1, Math.floor(h / rowH));

  return {
    icon, padX, gapX, gapY, fitCols, fitRows,
    cols: state.ui.autoGrid ? Math.min(fitCols, 14) : Math.min(fitCols, state.ui.cols),
    rows: state.ui.autoGrid ? Math.min(fitRows,  8) : Math.min(fitRows, state.ui.rows)
  };
}
function pageSize(){ const m = gridMetrics(); return Math.max(1, m.cols * m.rows); }

function renderGrid(){
  const wrap = $('#pages');
  wrap.innerHTML = '';
  const per = pageSize();
  const list = state.items.slice();
  const pagesCount = Math.max(1, Math.ceil(list.length / per));
  for(let p = 0; p < pagesCount; p++){
    const pg = document.createElement('div');
    pg.className = 'page';
    list.slice(p*per, p*per + per).forEach(it => pg.appendChild(tileEl(it, 'grid')));
    wrap.appendChild(pg);
  }
  // scrivania ancora vuota: spiego come si aggiunge la prima app
  if(!list.length){
    const box = document.createElement('div');
    box.className = 'empty-desktop';
    box.innerHTML = '<strong>Nessuna app</strong>' +
      '<span>Fai clic destro (o tieni premuto) sulla scrivania per aggiungere la prima app, ' +
      'o usa l\'ingranaggio accanto all\'orologio per le impostazioni.</span>' +
      '<button type="button">Aggiungi app</button>';
    box.querySelector('button').addEventListener('click', () => openEditor(null));
    wrap.firstElementChild.appendChild(box);
  }

  appendExtraPages(wrap);          // Calendario e Notizie, dopo le pagine delle app
  page = clamp(page, 0, wrap.children.length - 1);
  renderDots();
  goPage(page, false);
}
function renderDots(){
  const n = $('#pages').children.length;
  const d = $('#dots'); d.innerHTML = '';
  // sul telefono i widget stanno in una "pagina" a sinistra della prima
  if(todayOverlay()){
    const t = document.createElement('button');
    t.className = 'dot today-dot'; t.setAttribute('aria-label', 'Widget');
    t.addEventListener('click', () => openToday());
    d.appendChild(t);
  }else if(n < 2) return;
  for(let i = 0; i < n; i++){
    const b = document.createElement('button');
    b.className = 'dot' + (i === page ? ' on' : '');
    b.addEventListener('click', () => goPage(i));
    d.appendChild(b);
  }
}
function goPage(i, animate = true){
  const wrap = $('#pages');
  const n = wrap.children.length;
  if(i < 0 && todayOverlay()){ goPage(0, animate); openToday(); return; }
  page = clamp(i, 0, n - 1);
  Array.from(wrap.children).forEach(pg => {
    pg.style.transition = animate ? '' : 'none';
    pg.style.transform = `translateX(${-100 * page}%)`;
    if(!animate) requestAnimationFrame(()=> pg.style.transition = '');
  });
  $('#page-prev').disabled = page === 0 && !todayOverlay();
  $('#page-next').disabled = page >= n - 1;
  $$('#dots .dot').forEach((d, k) => d.classList.toggle('on', k === page));
}

/* --- Dock --- */
/* Pulsanti fissi in coda alla dock: non si possono spostare ne' rimuovere,
   cosi' aggiunta app e impostazioni restano sempre raggiungibili. */
const DOCK_SYSTEM = [
  { action:'library', name:'Libreria app',
    svg:'<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>' }
];
/* l'ingranaggio non sta piu' nella dock: resta l'icona qui sotto per i menu */
const SETTINGS_SVG = { action:'settings', name:'Impostazioni',
    svg:'<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-1.8-.3 1.6 1.6 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.6 1.6 0 00-1-1.5 1.6 1.6 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00.3-1.8 1.6 1.6 0 00-1.5-1H3a2 2 0 010-4h.1a1.6 1.6 0 001.5-1 1.6 1.6 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.6 1.6 0 001.8.3H9a1.6 1.6 0 001-1.5V3a2 2 0 014 0v.1a1.6 1.6 0 001 1.5 1.6 1.6 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 00-.3 1.8V9a1.6 1.6 0 001.5 1H21a2 2 0 010 4h-.1a1.6 1.6 0 00-1.5 1z"/>' };

const DIVIDER_STYLES = [
  ['line',  'Linea sottile'],
  ['bar',   'Barretta'],
  ['dot',   'Punto'],
  ['space', 'Trasparente']
];
const dividerStyleOf = item => (item && item.style) || state.ui.dividerStyle || 'line';

function dockDividerEl(item){
  const d = document.createElement('div');
  d.className = 'dock-divider st-' + dividerStyleOf(item);
  d.dataset.id = item.id;
  d.innerHTML = '<i></i>';
  d.addEventListener('contextmenu', ev => { ev.preventDefault(); openCtx(ev, item, 'dock'); });
  attachDrag(d, item, 'dock');
  return d;
}

function dockSystemEl(sys){
  const el = document.createElement('div');
  el.className = 'dock-item system';
  el.dataset.action = sys.action;
  el.innerHTML = '<div class="app-icon"><svg viewBox="0 0 24 24">' + sys.svg + '</svg></div>' +
                 '<div class="tip"></div>';
  if(sys.action === 'library'){
    const minis = libraryDockApps();
    if(minis.length){
      const ic = el.querySelector('.app-icon');
      ic.classList.add('lib-dock');
      ic.innerHTML = '';
      minis.forEach(a => { const m = document.createElement('div'); m.className = 'app-icon mini'; paintIcon(m, a); ic.appendChild(m); });
    }
  }
  el.querySelector('.tip').textContent = sys.name;
  el.addEventListener('click', () => {
    if(sys.action === 'add') openEditor(null);
    if(sys.action === 'settings') openSettings();
    if(sys.action === 'library') libraryIsOpen() ? closeLibrary() : openLibrary();
  });
  el.addEventListener('contextmenu', ev => ev.preventDefault());
  return el;
}

function renderDock(){
  const dock = $('#dock');
  dock.innerHTML = '';
  state.dock.forEach(item => {
    if(item.type === 'divider'){ dock.appendChild(dockDividerEl(item)); return; }
    const el = document.createElement('div');
    el.className = 'dock-item'; el.dataset.id = item.id; el.dataset.ctx = 'dock';
    el.innerHTML = '<div class="app-icon"></div><div class="tip"></div><div class="dot"></div>';
    el.querySelector('.tip').textContent = item.name || '';
    paintIcon(el.querySelector('.app-icon'), item);
    el.addEventListener('click', () => {
      if(el.dataset.moved === '1'){ el.dataset.moved = ''; return; }
      if(item.action === 'settings') return openSettings();
      if(item.action === 'search')   return focusSearch();
      if(item.action === 'edit')     return setEditing(!editing);
      if(editing) return openEditor(item);
      activate(item);
    });
    el.addEventListener('contextmenu', ev => { ev.preventDefault(); openCtx(ev, item, 'dock'); });
    attachDrag(el, item, 'dock');
    dock.appendChild(el);
  });

  if(state.dock.length){
    const sep = document.createElement('div');
    sep.className = 'dock-divider fixed st-' + (state.ui.dividerStyle || 'line');
    sep.innerHTML = '<i></i>';
    dock.appendChild(sep);
  }
  DOCK_SYSTEM.forEach(s => dock.appendChild(dockSystemEl(s)));
}

function render(){
  applyUI();
  if(!$('#settings').classList.contains('hidden')) syncLabels(); applyWallpaper(); renderGreeting(); renderClock(); renderGrid(); renderDock();
  renderToday(); applyStatusDots();
  if(folderOpenId){
    const f = state.items.find(i => i.id === folderOpenId);
    if(f) renderFolder(f); else closeFolder();
  }
}

/* ============================================================
   Drag & drop (puntatore)
   ============================================================ */
let drag = null;

/* Col mouse il trascinamento parte appena ci si muove.
   Col dito no: muovere subito significa sfogliare le pagine. Si trascina
   dopo aver tenuto premuto (si apre il menu rapido, come su iOS, e appena
   il dito si sposta il menu si chiude e l'icona lo segue), oppure subito
   quando si e' gia' in modalita' modifica. */
const buzz = () => { try{ navigator.vibrate && navigator.vibrate(12); }catch(e){} };

function attachDrag(el, item, ctx){
  el.addEventListener('pointerdown', ev => {
    if(ev.button !== 0) return;
    const touch = ev.pointerType !== 'mouse';
    const startX = ev.clientX, startY = ev.clientY;
    let started = false, holdTimer = null, armed = !touch || editing;

    const onMove = e => {
      const dx = e.clientX - startX, dy = e.clientY - startY;
      if(!started && Math.hypot(dx, dy) > 7){
        clearTimeout(holdTimer);
        if(!armed){ stop(); return; }              // lascio fare allo sfoglio delle pagine
        started = true;
        if(touch){ closeCtx(); setEditing(true); }
        beginDrag(el, item, ctx, e);
      }
      if(started) moveDrag(e);
    };
    const stop = () => {
      clearTimeout(holdTimer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    const onUp = e => {
      stop();
      if(started){ el.dataset.moved = '1'; endDrag(e); setTimeout(()=> el.dataset.moved = '', 0); }
    };
    holdTimer = setTimeout(() => {
      if(started) return;
      if(!touch){ setEditing(true); return; }
      armed = true; buzz();
      el.dataset.moved = '1';                      // il dito che si alza non deve aprire l'app
      setTimeout(()=> el.dataset.moved = '', 700);
      if(!editing) openCtx({ clientX:startX, clientY:startY + 16 }, item, ctx);
    }, touch ? 450 : 600);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });
}

/* ------------------------------------------------------------
   Sfoglio delle pagine col dito: le pagine seguono il dito e al
   rilascio scattano sulla successiva se lo spostamento (o la
   velocita') e' sufficiente. Tenendo premuto su uno spazio vuoto
   si apre il menu della scrivania, che col mouse e' il tasto destro.
   ------------------------------------------------------------ */
let swipeClickBlock = 0;
let lastTouch = 0;
(function(){
  let sw = null;
  const pagesEl = () => $('#pages');
  const setOffset = px => Array.from(pagesEl().children).forEach(pg => {
    pg.style.transition = 'none';
    pg.style.transform = `translateX(calc(${-100 * page}% + ${px}px))`;
  });
  const end = () => { if(sw) clearTimeout(sw.hold); sw = null; };

  $('#desktop').addEventListener('pointerdown', e => {
    if(e.pointerType === 'mouse' || e.button !== 0) return;
    if(e.target.closest('#search, input, textarea, .badge, #dots')) return;
    sw = { id:e.pointerId, x:e.clientX, y:e.clientY, t:Date.now(), active:false };
    if(!e.target.closest('.tile, .wpage')){
      sw.hold = setTimeout(() => {
        if(!sw || sw.active) return;
        buzz(); openCtx({ clientX:sw.x, clientY:sw.y }, null, 'desktop'); end();
      }, 500);
    }
  });
  window.addEventListener('pointermove', e => {
    if(!sw || e.pointerId !== sw.id) return;
    if(drag){ if(sw.active) goPage(page); end(); return; }
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if(!sw.active){
      if(Math.hypot(dx, dy) > 10) clearTimeout(sw.hold);
      if(Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) sw.active = true;
      else return;
    }
    const n = pagesEl().children.length;
    if(page === 0 && dx > 0 && todayOverlay()){ sw.today = true; todayFollow(dx); return; }
    if(sw.today){ sw.today = false; todayFollow(null); }
    const edge = (page === 0 && dx > 0) || (page >= n - 1 && dx < 0);
    setOffset(edge ? dx / 3 : dx);                 // ai bordi fa resistenza
  });
  const release = e => {
    if(!sw || e.pointerId !== sw.id) return;
    if(sw.active){
      const dx = e.clientX - sw.x;
      const v  = dx / Math.max(1, Date.now() - sw.t);   // px/ms
      const w  = pagesEl().clientWidth || window.innerWidth;
      if(sw.today){
        swipeClickBlock = Date.now() + 350;
        (dx > w * 0.25 || v > 0.45) ? openToday() : todayFollow(null);
        end(); return;
      }
      let to = page;
      if(dx < -w * 0.18 || v < -0.45) to = page + 1;
      else if(dx > w * 0.18 || v > 0.45) to = page - 1;
      swipeClickBlock = Date.now() + 350;
      goPage(to);
    }
    end();
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  // Su Android tenere premuto genera anche il "contextmenu" del browser:
  // lo gestisco gia' io sopra, quindi quello nativo va ignorato.
  window.addEventListener('pointerdown', e => { if(e.pointerType !== 'mouse') lastTouch = Date.now(); }, true);
  window.addEventListener('contextmenu', e => {
    if(Date.now() - lastTouch < 1500 && !e.target.closest('input, textarea')){
      e.preventDefault(); e.stopImmediatePropagation();
    }
  }, true);
})();

function beginDrag(el, item, ctx, ev){
  const r = el.getBoundingClientRect();
  const ghost = el.cloneNode(true);
  ghost.classList.add('drag-ghost');
  ghost.classList.remove('dragging');
  ghost.style.width = r.width + 'px';
  ghost.style.height = r.height + 'px';
  document.body.appendChild(ghost);
  el.classList.add('dragging');
  drag = { el, ghost, item, origin: ctx, mergeEl: null, mergeTimer: null, edgeTimer: null, originIndex: findEntry(item.id)?.index ?? 0 };
  moveDrag(ev);
}

function moveDrag(ev){
  if(!drag) return;
  const { ghost } = drag;
  ghost.style.left = ev.clientX + 'px';
  ghost.style.top  = ev.clientY + 'px';
  ghost.style.display = 'none';
  const under = document.elementFromPoint(ev.clientX, ev.clientY);
  ghost.style.display = '';
  if(!under) return;

  const dockEl   = under.closest('#dock');
  const folderEl = under.closest('#folder-grid');
  const target   = under.closest('.tile[data-id], .dock-item[data-id], .dock-divider[data-id]');

  // bordo schermo -> cambio pagina
  clearEdge();
  if(!folderOpenId){
    const w = window.innerWidth;
    if(ev.clientX < 70 && page > 0) drag.edgeTimer = setTimeout(()=> goPage(page - 1), 600);
    else if(ev.clientX > w - 70 && page < $('#pages').children.length - 1) drag.edgeTimer = setTimeout(()=> goPage(page + 1), 600);
  }

  // sto trascinando un'app fuori dal pannello della cartella aperta?
  drag.outside = !!(folderOpenId && !under.closest('.folder-panel'));

  // contenitore di destinazione
  let container = null;
  if(dockEl && drag.item.type !== 'folder') container = dockEl;
  else if(folderEl) container = folderEl;
  else if(!folderOpenId) container = $('#pages').children[page];
  else container = null;
  if(container && container.classList.contains('wpage')) container = null;

  drag.ghost.classList.toggle('leaving', !!drag.outside);

  $('#dock').classList.toggle('drop-hot', container === $('#dock'));
  if(!container){ clearMerge(); return; }

  // unione in cartella (solo griglia e cartella, mai nella dock)
  const canMerge = container !== $('#dock') && drag.item.type !== 'folder' && target && target !== drag.el
                   && target.classList.contains('tile');
  if(canMerge){
    const tr = target.querySelector('.app-icon').getBoundingClientRect();
    const inCenter = Math.abs(ev.clientX - (tr.left + tr.width/2)) < tr.width * 0.3 &&
                     Math.abs(ev.clientY - (tr.top  + tr.height/2)) < tr.height * 0.35;
    if(inCenter){
      if(drag.mergeEl !== target){ clearMerge(); drag.mergeEl = target; target.classList.add('merge-target'); }
      return;                                  // in modalita' unione non riordino
    }
  }
  clearMerge();

  // riordino: inserisco l'elemento trascinato nella posizione corretta
  if(drag.el.parentElement !== container || target){
    const kids = Array.from(container.children).filter(c => c !== drag.el && c.dataset && c.dataset.id);
    let before = null;
    for(const k of kids){
      const kr = k.getBoundingClientRect();
      const horizontal = container === $('#dock');
      const mid = horizontal ? kr.left + kr.width/2 : kr.top + kr.height/2;
      const pos = horizontal ? ev.clientX : ev.clientY;
      if(horizontal ? pos < mid : (pos < mid && ev.clientX < kr.right)){ before = k; break; }
      if(!horizontal && pos < kr.bottom && ev.clientX < kr.left + kr.width/2){ before = k; break; }
    }
    // non oltrepassare il pulsante "aggiungi" ne' i pulsanti fissi della dock
    if(!before) before = container.querySelector('.dock-divider.fixed');
    container.insertBefore(drag.el, before);
  }
}
function clearMerge(){
  if(drag && drag.mergeEl){ drag.mergeEl.classList.remove('merge-target'); drag.mergeEl = null; }
}
function clearEdge(){ if(drag && drag.edgeTimer){ clearTimeout(drag.edgeTimer); drag.edgeTimer = null; } }

function endDrag(ev){
  if(!drag) return;
  const d = drag;
  clearEdge();
  d.ghost.remove();
  d.el.classList.remove('dragging');
  $('#dock').classList.remove('drop-hot');
  drag = null;

  // 1) unione in cartella
  if(d.mergeEl){
    const targetId = d.mergeEl.dataset.id;
    d.mergeEl.classList.remove('merge-target');
    mergeInto(d.item.id, targetId);
    return;
  }

  const finalDock   = !!d.el.closest('#dock');
  const finalFolder = !!d.el.closest('#folder-grid');

  // 2) uscita da una cartella verso la scrivania
  if(d.origin === 'folder' && (d.outside || !finalFolder)){
    const it = removeById(d.item.id);
    if(it){ state.items.push(it); toast(`"${it.name}" spostata sulla scrivania`); }
    save(); render(); return;
  }

  // 3) dalla griglia alla dock -> copia
  if(d.origin === 'grid' && finalDock){
    const order = Array.from($('#dock').children).map(c => c.dataset.id).filter(Boolean);
    const copy = { ...JSON.parse(JSON.stringify(d.item)), id: uid() };
    const newDock = [];
    order.forEach(id => {
      if(id === d.item.id) newDock.push(copy);
      else { const e = findEntry(id); if(e && e.where === 'dock') newDock.push(e.item); }
    });
    state.dock = newDock;
    toast(`"${d.item.name}" aggiunta alla dock`);
    save(); render(); return;
  }

  // 4) dalla dock alla scrivania -> spostamento
  if(d.origin === 'dock' && !finalDock){
    if(d.item.type === 'divider' || d.item.action){ removeById(d.item.id); toast('Rimosso dalla dock'); }
    else{
      const it = removeById(d.item.id);
      const pg = d.el.closest('.page');
      if(pg){
        const ids = Array.from(pg.children).map(c => c.dataset.id);
        const at  = ids.indexOf(d.item.id);
        const per = pageSize();
        const base = Array.from($('#pages').children).indexOf(pg) * per;
        state.items.splice(clamp(base + (at < 0 ? ids.length : at), 0, state.items.length), 0, it);
      }else state.items.push(it);
      toast(`"${it.name}" spostata sulla scrivania`);
    }
    save(); render(); return;
  }

  // 5) riordino all'interno dello stesso contenitore
  if(finalDock){
    state.dock = Array.from($('#dock').children).map(c => findEntry(c.dataset.id)).filter(e => e && e.where === 'dock').map(e => e.item);
  }else if(finalFolder){
    const f = state.items.find(i => i.id === folderOpenId);
    if(f) f.items = Array.from($('#folder-grid').children).map(c => findEntry(c.dataset.id)).filter(Boolean).map(e => e.item);
  }else{
    const ids = [];
    $$('#pages .page').forEach(pg => Array.from(pg.children).forEach(c => { if(c.dataset.id) ids.push(c.dataset.id); }));
    const map = new Map(state.items.map(i => [i.id, i]));
    const next = ids.map(id => map.get(id)).filter(Boolean);
    state.items.forEach(i => { if(!next.includes(i)) next.push(i); });
    state.items = next;
  }
  save(); render();
}

function mergeInto(sourceId, targetId){
  const src = findEntry(sourceId), tgt = findEntry(targetId);
  if(!src || !tgt || sourceId === targetId){ render(); return; }
  const item = src.item;
  if(tgt.item.type === 'folder'){
    removeById(sourceId);
    tgt.item.items.push(item);
    toast(`"${item.name}" spostata in "${tgt.item.name}"`);
  }else{
    const a = tgt.item;
    removeById(sourceId);
    const t2 = findEntry(targetId);
    const folder = { id: uid(), type:'folder', name:'Cartella', items:[a, item] };
    t2.list.splice(t2.index, 1, folder);
    toast('Cartella creata');
  }
  save(); render();
}

/* ============================================================
   Cartelle
   ============================================================ */
let folderOpenId = null;

function openFolder(f){
  folderOpenId = f.id;
  renderFolder(f);
  $('#folder-overlay').classList.remove('hidden');
}
function renderFolder(f){
  $('#folder-name').value = f.name;
  $('#folder-name').style.width = Math.max(6, f.name.length + 1) + 'ch';
  const g = $('#folder-grid');
  g.innerHTML = '';
  f.items.forEach(a => g.appendChild(tileEl(a, 'folder')));
  if(!f.items.length){
    const p = document.createElement('div');
    p.style.cssText = 'color:rgba(255,255,255,.6);font-size:13px;padding:20px';
    p.textContent = 'Cartella vuota';
    g.appendChild(p);
  }
}
function closeFolder(){
  const f = state.items.find(i => i.id === folderOpenId);
  folderOpenId = null;
  $('#folder-overlay').classList.add('hidden');
  // una cartella con una sola app (o vuota) si dissolve, come su macOS
  if(f){
    if(f.items.length === 0) removeById(f.id);
    else if(f.items.length === 1){ const e = findEntry(f.id); e.list.splice(e.index, 1, f.items[0]); }
    save(); render();
  }
}
$('#folder-overlay').addEventListener('pointerdown', e => { if(e.target.id === 'folder-overlay') closeFolder(); });
$('#folder-name').addEventListener('input', e => {
  const f = state.items.find(i => i.id === folderOpenId);
  if(!f) return;
  f.name = e.target.value;
  e.target.style.width = Math.max(6, f.name.length + 1) + 'ch';
  save();
});
$('#folder-name').addEventListener('keydown', e => { if(e.key === 'Enter') e.target.blur(); });

/* ============================================================
   Menu contestuale
   ============================================================ */
/* Inserisce un separatore subito dopo l'elemento indicato (o in fondo) */
function addDivider(afterId){
  const e = afterId ? findEntry(afterId) : null;
  const at = e && e.where === 'dock' ? e.index + 1 : state.dock.length;
  state.dock.splice(at, 0, { id: uid(), type:'divider' });
  save(); render();
}

function openCtx(ev, item, ctx){
  const m = $('#ctx');
  const inDock = ctx === 'dock';
  const rows = [];
  if(item){
    if(item.type === 'divider'){
      rows.push(['head', 'Stile di questo separatore']);
      DIVIDER_STYLES.forEach(([id, nome]) => {
        const attivo = dividerStyleOf(item) === id;
        rows.push([(attivo ? '\u2713  ' : '\u2003 ') + nome, () => {
          if(id === (state.ui.dividerStyle || 'line')) delete item.style; else item.style = id;
          save(); render();
        }]);
      });
      rows.push(['sep']);
      rows.push(['Aggiungi un altro separatore', () => addDivider(item.id)]);
      rows.push(['Aggiungi elemento alla dock...', () => openEditor(null, {dock:true})]);
      rows.push(['sep']);
      rows.push(['Rimuovi separatore', () => { removeById(item.id); save(); render(); }, 'danger']);
    }else{
      if(item.type === 'folder') rows.push(['Apri cartella', () => openFolder(item)]);
      else rows.push(['Apri', () => activate(item)]);
      if(item.type !== 'folder' && !item.action) rows.push(['Apri in una nuova scheda', () => window.open(normalizeUrl(item.url), '_blank', 'noopener,noreferrer')]);
      rows.push(['sep']);
      rows.push([item.type === 'folder' ? 'Rinomina cartella' : 'Modifica...', () => item.type === 'folder' ? openFolder(item) : openEditor(item)]);
      if(item.type !== 'folder'){
        rows.push(['Duplica', () => {
          const e = findEntry(item.id);
          e.list.splice(e.index + 1, 0, { ...JSON.parse(JSON.stringify(item)), id: uid(), name: item.name + ' copia' });
          save(); render();
        }]);
        if(!inDock) rows.push(['Aggiungi alla dock', () => {
          state.dock.push({ ...JSON.parse(JSON.stringify(item)), id: uid() });
          save(); render(); toast('Aggiunta alla dock');
        }]);
      }
      if(item.type === 'folder') rows.push(['Sciogli cartella', () => {
        const e = findEntry(item.id);
        e.list.splice(e.index, 1, ...item.items);
        save(); render();
      }]);
      if(inDock) rows.push(['Aggiungi separatore qui', () => addDivider(item.id)]);
      rows.push(['sep']);
      // da qui non si elimina nulla per sempre: le app restano nella Libreria app
      rows.push([inDock ? (item.action ? 'Rimuovi dalla dock' : 'Togli dalla dock') : item.type === 'folder' ? 'Elimina cartella' : 'Togli dalla Home', () => {
        if(item.type === 'folder' && item.items.length && !confirm(`Eliminare la cartella "${item.name}"? Le ${item.items.length} app che contiene restano nella Libreria app.`)) return;
        retire(item.id);
      }, 'danger']);
    }
  }else if(ctx === 'dock'){
    rows.push(['Aggiungi elemento alla dock...', () => openEditor(null, {dock:true})]);
    rows.push(['Aggiungi separatore', () => addDivider(null)]);
    rows.push(['sep']);
    rows.push([editing ? 'Esci dalla modifica' : 'Modifica icone', () => setEditing(!editing)]);
    rows.push(['Impostazioni della dock...', () => { openSettings(); setTimeout(()=> $('#s-dockadd').scrollIntoView({behavior:'smooth', block:'center'}), 120); }]);
  }else{
    rows.push(['Aggiungi app...', () => openEditor(null)]);
    rows.push(['Nuova cartella', () => { state.items.push({ id: uid(), type:'folder', name:'Cartella', items:[] }); save(); render(); }]);
    rows.push(['sep']);
    rows.push([editing ? 'Esci dalla modifica' : 'Modifica icone', () => setEditing(!editing)]);
    rows.push(['Cambia sfondo...', () => { openSettings(); $('#wall-presets').scrollIntoView({behavior:'smooth', block:'center'}); }]);
    rows.push(['Impostazioni...', () => openSettings()]);
  }

  showMenu(ev, rows);
}
/* Disegna un menu (righe come sopra) nella posizione del clic */
function showMenu(ev, rows){
  const m = $('#ctx');
  m.innerHTML = '';
  rows.forEach(r => {
    if(r[0] === 'sep'){ const s = document.createElement('div'); s.className = 'sep'; m.appendChild(s); return; }
    if(r[0] === 'head'){ const h = document.createElement('div'); h.className = 'ctx-head'; h.textContent = r[1]; m.appendChild(h); return; }
    const b = document.createElement('button');
    b.textContent = r[0];
    if(r[2]) b.className = r[2];
    b.addEventListener('click', () => { closeCtx(); r[1](); });
    m.appendChild(b);
  });
  m.classList.remove('hidden');
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = clamp(ev.clientX, 8, window.innerWidth - w - 8) + 'px';
  m.style.top  = clamp(ev.clientY, 8, window.innerHeight - h - 8) + 'px';
}
function closeCtx(){ $('#ctx').classList.add('hidden'); }
window.addEventListener('pointerdown', e => { const t = e.target; if(!t || typeof t.closest !== 'function' || !t.closest('#ctx')) closeCtx(); });
window.addEventListener('scroll', closeCtx, true);
$('#dock').addEventListener('contextmenu', e => {
  if(e.target.closest('.dock-item, .dock-divider')) return;   // gestiti dai singoli elementi
  e.preventDefault(); e.stopPropagation();
  openCtx(e, null, 'dock');
});
document.addEventListener('contextmenu', e => {
  if(e.target.closest('.tile, .dock-item, .dock-divider, #dock, .modal-box, .drawer-panel, .palette-box, #ctx, #today, #library, .wpage')) return;
  e.preventDefault();
  openCtx(e, null, 'desktop');
});

/* ============================================================
   Modalita' modifica
   ============================================================ */
function setEditing(v){
  editing = v;
  document.body.classList.toggle('editing', v);
  $('#edit-bar').classList.toggle('hidden', !v);
}
$('#edit-done').addEventListener('click', () => setEditing(false));

/* ------------------------------------------------------------
   Menu dei colori per lo sfondo delle icone.
   Si apre sotto al pulsantino colorato, sia nella scheda della
   singola app sia nelle impostazioni generali.
   ------------------------------------------------------------ */
let swatchTarget = null;      // funzione da chiamare quando si sceglie un colore

function swatchMenu(){
  let m = $('#swatch-menu');
  if(m) return m;
  m = document.createElement('div');
  m.id = 'swatch-menu';
  m.className = 'swatch-menu hidden';
  m.innerHTML =
    '<div class="sw-head">Colore dello sfondo</div>' +
    '<div class="sw-grid">' +
      PLATE_COLORS.map(c =>
        '<button type="button" class="sw" data-c="' + c + '" style="background:' + c + '" title="' + c + '"></button>'
      ).join('') +
    '</div>' +
    '<div class="sw-foot">' +
      '<label class="sw-custom">Altro colore<input type="color" id="sw-any"></label>' +
      '<button type="button" class="link" id="sw-auto">Torna all automatico</button>' +
    '</div>';
  document.body.appendChild(m);

  m.addEventListener('click', e => {
    const b = e.target.closest('.sw');
    if(!b) return;
    pickSwatch(b.dataset.c);
  });
  $('#sw-any', m).addEventListener('input', e => pickSwatch(e.target.value, true));
  $('#sw-auto', m).addEventListener('click', () => pickSwatch('auto'));
  return m;
}
function pickSwatch(colore, resta){
  if(swatchTarget) swatchTarget(colore);
  if(!resta) closeSwatch();
}
function closeSwatch(){
  const m = $('#swatch-menu');
  if(m) m.classList.add('hidden');
  swatchTarget = null;
}
function openSwatch(anchor, corrente, onPick){
  const m = swatchMenu();
  swatchTarget = onPick;
  $$('.sw', m).forEach(b => b.classList.toggle('on', b.dataset.c === corrente));
  if(corrente && corrente.charAt(0) === '#') $('#sw-any', m).value = corrente;
  m.classList.remove('hidden');

  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  let top = r.bottom + 8;
  if(top + h > window.innerHeight - 10) top = Math.max(10, r.top - h - 8);
  m.style.left = clamp(r.left, 10, window.innerWidth - w - 10) + 'px';
  m.style.top = top + 'px';
}
document.addEventListener('pointerdown', e => {
  const t = e.target;
  if(!t || typeof t.closest !== 'function') return closeSwatch();
  if(!t.closest('#swatch-menu') && !t.closest('.swatch-btn')) closeSwatch();
}, true);

/* Collega una coppia menu a tendina + pulsantino colorato.
   get() legge il valore attuale, set(v) lo scrive. */
function bindPlatePicker(selectId, swatchId, get, set){
  const sel = $(selectId), sw = $(swatchId);
  const refresh = () => {
    const v = get() || '';
    const hex = v.charAt(0) === '#';
    sel.value = hex ? 'custom' : v;
    sw.classList.toggle('hidden', !hex);
    if(hex) sw.style.background = v;
  };
  sel.addEventListener('change', e => {
    if(e.target.value === 'custom'){
      const attuale = get();
      openSwatch(sel, attuale && attuale.charAt(0) === '#' ? attuale : '', c => {
        set(c === 'auto' ? 'auto' : c);
        refresh();
      });
      return;
    }
    set(e.target.value);
    refresh();
  });
  sw.addEventListener('click', () => openSwatch(sw, get(), c => { set(c === 'auto' ? 'auto' : c); refresh(); }));
  return refresh;
}

/* ============================================================
   Editor app (modale)
   ============================================================ */
let editTarget = null;      // item in modifica, null = nuovo
let editDraft  = null;      // {name, url, newTab, icon}
let editDockMode = false;

let editLibraryMode = false;
function openEditor(item, opts = {}){
  editTarget = item;
  editDockMode = !!opts.dock;
  editLibraryMode = !!opts.library;
  $('#f-cat').innerHTML = '<option value="">Nessuna</option>' + libFolders().map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('');
  $('#f-cat').value = (item && item.lf && libFolder(item.lf)) ? item.lf : '';
  editDraft = item
    ? JSON.parse(JSON.stringify({ name:item.name, url:item.url || '', newTab:item.newTab !== false, icon:item.icon || null }))
    : { name:'', url:'', newTab:true, icon:null };
  editDraft.plate = (editDraft.icon && editDraft.icon.plate) || '';
  editDraft.fill  = (editDraft.icon && editDraft.icon.fill) || 0;

  $('#modal-title').textContent = item ? 'Modifica app' : (editDockMode ? 'Nuovo elemento della dock' : editLibraryMode ? 'Nuova app nella Libreria' : 'Nuova app');
  $('#f-name').value = editDraft.name;
  $('#f-url').value  = editDraft.url;
  $('#f-newtab').checked = editDraft.newTab;
  $('#f-dock').closest('.check').classList.toggle('hidden', !!item || editDockMode || editLibraryMode);
  $('#f-home').closest('.check').classList.toggle('hidden', !!item || !editLibraryMode);
  $('#f-home').checked = true;
  $('#f-dock').checked = false;
  $('#btn-delete').classList.toggle('hidden', !item);
  if(item){
    const e = findEntry(item.id);
    $('#btn-delete').textContent = !e || e.where === 'library' ? 'Elimina per sempre' : e.where === 'dock' ? 'Togli dalla dock' : item.type === 'folder' ? 'Elimina cartella' : 'Togli dalla Home';
  }
  $('#f-icontext').value = editDraft.icon?.kind === 'text' ? editDraft.icon.text : '';
  $('#f-iconcolor').value = editDraft.icon?.kind === 'text' ? editDraft.icon.color : autoColor(editDraft.name || 'a');
  $('#f-iconurl').value = editDraft.icon?.kind === 'url' ? editDraft.icon.src : '';
  $('#lib-q').value = '';
  refreshPlatePicker();
  syncFill();
  switchTab(editDraft.icon?.kind === 'text' ? 'text' : editDraft.icon?.kind === 'url' ? 'url' : 'lib');
  renderLib(editDraft.name || '');
  updatePreview();
  $('#modal').classList.remove('hidden');
  setTimeout(() => $('#f-name').focus(), 60);
}
function closeModal(){ $('#modal').classList.add('hidden'); editTarget = null; editDraft = null; }
$$('[data-close-modal]').forEach(b => b.addEventListener('click', closeModal));
$('#modal').addEventListener('pointerdown', e => { if(e.target.id === 'modal') closeModal(); });

function draftIcon(){
  if(!editDraft.icon) return null;
  const ic = { ...editDraft.icon };
  if(editDraft.plate) ic.plate = editDraft.plate; else delete ic.plate;
  if(editDraft.fill)  ic.fill  = editDraft.fill;  else delete ic.fill;
  return ic;
}
/* Il cursore parte dal valore generale finche' non lo si tocca */
function syncFill(){
  const gen = !editDraft.fill;
  $('#f-fill').value = editDraft.fill || state.ui.logoFill;
  $('#v-fill').textContent = (editDraft.fill || state.ui.logoFill) + '%';
  $('#f-fill-reset').classList.toggle('hidden', gen);
  $('#v-fill').title = gen ? 'Valore preso dalle impostazioni generali' : 'Valore solo per questa app';
  $('#v-fill').style.opacity = gen ? '.6' : '1';
}
function updatePreview(){
  paintIcon($('#pv-icon'), { name: editDraft.name || '?', icon: draftIcon(), url: editDraft.url });
  fillNote();
}
/* Il cursore agisce solo se dietro al logo c'e' un riquadro colorato */
function fillNote(){
  const pv = $('#pv-icon');
  const attivo = pv.classList.contains('plated');
  $('#f-fill-note').classList.toggle('hidden', attivo);
  $('#f-fill').disabled = !attivo;
  $('#f-fill').style.opacity = attivo ? '' : '.45';
}
$('#f-name').addEventListener('input', e => {
  editDraft.name = e.target.value; updatePreview();
  if(!editDraft.icon) renderLib(e.target.value);
});
$('#f-url').addEventListener('input', e => { editDraft.url = e.target.value; });
$('#f-newtab').addEventListener('change', e => { editDraft.newTab = e.target.checked; });
const refreshPlatePicker = bindPlatePicker('#f-plate', '#f-plate-swatch',
  () => editDraft && editDraft.plate,
  v => { editDraft.plate = v; updatePreview(); });
$('#f-fill').addEventListener('input', e => {
  editDraft.fill = Number(e.target.value);
  syncFill(); updatePreview();
});
$('#f-fill-reset').addEventListener('click', () => {
  editDraft.fill = 0;
  syncFill(); updatePreview();
});

/* --- schede dell'editor icona --- */
function switchTab(name){
  $$('#icon-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  $$('.tab-pane').forEach(p => p.classList.toggle('active', p.dataset.pane === name));
}
$$('#icon-tabs .tab').forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));

/* --- libreria icone: selfh.st/icons + homarr-labs/dashboard-icons --- */
let libEntries  = ICON_FALLBACK.map(n => ({ n, label:n, s:'homarr' }));
let libSource   = 'all';
let libVariant  = '';
const libLoaded = { selfhst:false, homarr:false };
const libRaw    = { selfhst:[], homarr:[] };
const CACHE_TTL = 7 * 24 * 3600 * 1000;
/* la versione fa parte della chiave: cambiando il formato dell'indice
   le cache vecchie vengono semplicemente ignorate */
const CK_SELFHST = 'dashboard.icons.selfhst.v2';
const CK_HOMARR  = 'dashboard.icons.homarr.v2';

const normKey = v => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const yes = v => v === 'Y' || v === 'Yes' || v === true;

function cacheGet(k){
  try{
    const c = JSON.parse(localStorage.getItem(k) || 'null');
    if(c && Date.now() - c.t < CACHE_TTL && c.v && c.v.length) return c.v;
  }catch(e){}
  return null;
}
function cacheSet(k, v){ try{ localStorage.setItem(k, JSON.stringify({ t:Date.now(), v })); }catch(e){} }

/* selfh.st/icons - indice consolidato:
   [Nome, riferimento, SVG, PNG, WebP, Chiara, Scura, Categoria, Tag, ...] */
async function loadSelfhst(){
  let v = cacheGet(CK_SELFHST);
  if(!v){
    try{
      const r = await fetch(SELFHST_INDEX_URL, { cache:'force-cache' });
      const j = await r.json();
      v = (Array.isArray(j) ? j : []).map(row => Array.isArray(row)
        ? [row[1], row[0], yes(row[2]) ? 1 : 0, yes(row[5]) ? 1 : 0, yes(row[6]) ? 1 : 0, [row[7], row[8]].filter(Boolean).join(' ')]
        : [row.Reference, row.Name, yes(row.SVG) ? 1 : 0, yes(row.Light) ? 1 : 0, yes(row.Dark) ? 1 : 0, [row.Category, row.Tags].filter(Boolean).join(' ')]
      ).filter(x => x[0]);
      if(v.length > 50) cacheSet(CK_SELFHST, v);
    }catch(e){ v = null; }
  }
  if(v && v.length){
    libRaw.selfhst = v.map(x => ({ n:x[0], label:x[1] || x[0], s:'selfhst', svg:!!x[2], light:!!x[3], dark:!!x[4], tags:x[5] || '' }));
    libLoaded.selfhst = true;
  }
}

/* homarr-labs/dashboard-icons - metadata.json: nome -> formato, alias,
   categorie e nomi dei file per le varianti chiara e scura */
async function loadHomarr(){
  let v = cacheGet(CK_HOMARR);
  if(!v){
    try{
      const r = await fetch(ICON_INDEX_URL, { cache:'force-cache' });
      const j = await r.json();
      v = Object.entries(j || {}).map(([n, m]) => [
        n,
        m.base === 'svg' ? 1 : 0,
        (m.colors && m.colors.light) || '',
        (m.colors && m.colors.dark) || '',
        [].concat(m.aliases || [], m.categories || []).join(' ')
      ]);
      if(v.length > 50) cacheSet(CK_HOMARR, v);
    }catch(e){ v = null; }
  }
  if(v && v.length){
    libRaw.homarr = v.map(x => ({
      n:x[0], label:x[0].replace(/-/g, ' '), s:'homarr',
      svg:!!x[1], lightName:x[2] || '', darkName:x[3] || '', tags:x[4] || ''
    }));
    libLoaded.homarr = true;
  }
}

/* Unione delle due sorgenti: se un'icona esiste su selfh.st,
   la copia omonima di Homarr non viene mostrata nell'elenco "Tutte". */
function rebuildLib(){
  const sel = libLoaded.selfhst ? libRaw.selfhst : [];
  const hom = libLoaded.homarr ? libRaw.homarr : ICON_FALLBACK.map(n => ({ n, label:n.replace(/-/g,' '), s:'homarr' }));
  const seen = new Set(sel.map(e => normKey(e.n)));
  hom.forEach(e => { e.dup = seen.has(normKey(e.n)); });
  libEntries = sel.concat(hom);
}

async function loadIconIndex(){
  ['dashboard.iconindex','dashboard.icons.selfhst','dashboard.icons.homarr']
    .forEach(k => { try{ localStorage.removeItem(k); }catch(e){} });
  await Promise.all([loadSelfhst(), loadHomarr()]);
  rebuildLib();
  if(!$('#modal').classList.contains('hidden')) renderLib($('#lib-q').value || (editDraft && editDraft.name) || '');
}

/* URL di anteprima e oggetto icona da salvare */
function entryVariant(e){
  if(e.s !== 'selfhst' || !libVariant) return '';
  if(libVariant === 'light' && e.light) return 'light';
  if(libVariant === 'dark'  && e.dark)  return 'dark';
  return '';
}
/* Su Homarr il nome del file della variante e' indicato nei metadati */
function homarrName(e){
  if(libVariant === 'light' && e.lightName) return e.lightName;
  if(libVariant === 'dark'  && e.darkName)  return e.darkName;
  return e.n;
}
function entryFmt(e){ return e.svg ? 'svg' : 'png'; }
function entryUrl(e){
  return e.s === 'selfhst'
    ? selfhstUrl(e.n, entryFmt(e), entryVariant(e))
    : iconLibUrl(homarrName(e), entryFmt(e));
}
function entryIcon(e){
  return e.s === 'selfhst'
    ? { kind:'lib', src:'selfhst', name:e.n, fmt:entryFmt(e), variant:entryVariant(e) }
    : { kind:'lib', name:homarrName(e), fmt:entryFmt(e) };
}

let libShown = [];
function renderLib(query){
  const q = normKey(query);
  const g = $('#lib-grid');
  let list = libSource === 'all' ? libEntries.filter(e => !e.dup) : libEntries.filter(e => e.s === libSource);
  const total = list.length;

  if(q){
    const score = e => {
      const k = normKey(e.n), l = normKey(e.label);
      if(k === q || l === q) return 0;
      if(k.startsWith(q) || l.startsWith(q)) return 1;
      if(k.includes(q) || l.includes(q)) return 2;
      if(e.tags && normKey(e.tags).includes(q)) return 3;
      return 9;
    };
    list = list.map(e => [score(e), e]).filter(x => x[0] < 9)
               .sort((a,b) => a[0] - b[0] || a[1].n.length - b[1].n.length).map(x => x[1]);
  }

  const sources = [];
  if(libLoaded.selfhst) sources.push('selfh.st ' + libRaw.selfhst.length);
  sources.push('Homarr ' + (libLoaded.homarr ? libRaw.homarr.length : ICON_FALLBACK.length + ' offline'));
  $('#lib-count').textContent = q ? list.length + ' risultati' : total + ' icone (' + sources.join(' + ') + ')';

  libShown = list.slice(0, 150);
  const cur = editDraft && editDraft.icon && editDraft.icon.kind === 'lib' ? editDraft.icon : null;
  g.classList.toggle('on-dark', libVariant === 'dark');
  g.innerHTML = libShown.map((e, i) => {
    const on = cur && (cur.src === 'selfhst') === (e.s === 'selfhst') && cur.name === (e.s === 'selfhst' ? e.n : homarrName(e));
    return '<button class="lib-item' + (on ? ' sel' : '') + '" data-i="' + i + '" data-s="' + e.s + '"' +
           ' title="' + esc(e.label) + ' - ' + (e.s === 'selfhst' ? 'selfh.st' : 'Homarr') + '">' +
           '<img src="' + esc(entryUrl(e)) + '" alt="" loading="lazy" onerror="this.parentElement.style.display=\'none\'"></button>';
  }).join('') || '<div class="p-empty" style="grid-column:1/-1">Nessuna icona trovata' +
      (libLoaded.selfhst || libLoaded.homarr ? '' : ' (elenco locale ridotto: nessuna connessione)') + '</div>';

  $$('.lib-item', g).forEach(b => b.addEventListener('click', () => {
    const e = libShown[+b.dataset.i];
    editDraft.icon = entryIcon(e);
    if(!$('#f-name').value.trim() && e.s === 'selfhst'){
      $('#f-name').value = e.label; editDraft.name = e.label;
    }
    $$('.lib-item', g).forEach(x => x.classList.remove('sel'));
    b.classList.add('sel');
    updatePreview();
  }));
}
let libTimer;
$('#lib-q').addEventListener('input', e => { clearTimeout(libTimer); libTimer = setTimeout(()=> renderLib(e.target.value), 140); });
$$('.lib-chips .chip').forEach(c => c.addEventListener('click', () => {
  libSource = c.dataset.src;
  $$('.lib-chips .chip').forEach(x => x.classList.toggle('active', x === c));
  renderLib($('#lib-q').value);
}));
$('#lib-variant').addEventListener('change', ev => {
  libVariant = ev.target.value;
  const ic = editDraft && editDraft.icon;
  if(ic && ic.kind === 'lib' && ic.src === 'selfhst'){
    const e2 = libEntries.find(x => x.s === 'selfhst' && x.n === ic.name);
    if(e2){ editDraft.icon = entryIcon(e2); updatePreview(); }
  }
  renderLib($('#lib-q').value);
});

/* --- icona da file --- */
async function fileToIcon(file){
  if(!file || !file.type.startsWith('image')) return;
  const dataUrl = await shrinkImage(file, 256);
  const key = 'icon_' + uid();
  await store.set(key, dataUrl);
  blobCache[key] = dataUrl;
  editDraft.icon = { kind:'file', key };
  updatePreview();
  toast('Icona caricata');
}
function shrinkImage(file, max){
  return new Promise(res => {
    const fr = new FileReader();
    fr.onload = () => {
      if(file.type === 'image/svg+xml'){ res(fr.result); return; }
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/png'));
      };
      img.onerror = () => res(fr.result);
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
$('#icon-browse').addEventListener('click', () => $('#f-iconfile').click());
$('#f-iconfile').addEventListener('change', e => { fileToIcon(e.target.files[0]); e.target.value = ''; });
const dz = $('#icon-drop');
['dragenter','dragover'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.add('hot'); }));
['dragleave','drop'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.remove('hot'); }));
dz.addEventListener('drop', e => fileToIcon(e.dataTransfer.files[0]));

/* --- icona da URL / favicon --- */
$('#f-iconurl').addEventListener('input', e => {
  const v = e.target.value.trim();
  editDraft.icon = v ? { kind:'url', src:v } : null;
  updatePreview();
});
$('#btn-favicon').addEventListener('click', () => {
  const u = editDraft.url || $('#f-url').value;
  if(!u) return toast('Inserisci prima l\'indirizzo dell\'app');
  try{
    const o = new URL(normalizeUrl(u));
    const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(o.hostname) || o.hostname.endsWith('.local');
    const candidates = local
      ? [o.origin + '/favicon.ico', o.origin + '/favicon.png']
      : [o.origin + '/favicon.ico', `https://icons.duckduckgo.com/ip3/${o.hostname}.ico`];
    tryFavicons(candidates, 0);
  }catch(e){ toast('Indirizzo non valido'); }
});
function tryFavicons(list, i){
  if(i >= list.length){ toast('Nessuna favicon trovata: scegli un\'icona dalla libreria'); return; }
  const img = new Image();
  img.onload = () => {
    editDraft.icon = { kind:'url', src:list[i] };
    $('#f-iconurl').value = list[i];
    updatePreview(); toast('Favicon trovata');
  };
  img.onerror = () => tryFavicons(list, i + 1);
  img.src = list[i];
}

/* --- icona testuale --- */
function setTextIcon(){
  const t = $('#f-icontext').value.trim();
  if(!t){ if(editDraft.icon?.kind === 'text') editDraft.icon = null; updatePreview(); return; }
  editDraft.icon = { kind:'text', text: t.slice(0,2), color: $('#f-iconcolor').value };
  updatePreview();
}
$('#f-icontext').addEventListener('input', setTextIcon);
$('#f-iconcolor').addEventListener('input', setTextIcon);
$('#swatches').innerHTML = LETTER_COLORS.map(c => `<button style="background:${c}" data-c="${c}"></button>`).join('');
$$('#swatches button').forEach(b => b.addEventListener('click', () => {
  $('#f-iconcolor').value = b.dataset.c;
  if(!$('#f-icontext').value) $('#f-icontext').value = (editDraft.name || 'A').slice(0,1).toUpperCase();
  setTextIcon(); switchTab('text');
}));

/* --- salvataggio --- */
$('#btn-save').addEventListener('click', () => {
  const name = $('#f-name').value.trim();
  const url  = $('#f-url').value.trim();
  if(!name) return toast('Serve almeno un nome');
  editDraft.name = name; editDraft.url = url;

  const lf = $('#f-cat').value;
  if(editTarget){
    const copie = isApp(editTarget) ? copiesOf(editTarget) : [];
    Object.assign(editTarget, { name, url, newTab: editDraft.newTab, icon: draftIcon() });
    copie.forEach(c => { if(lf) c.item.lf = lf; else delete c.item.lf; });
    delete editTarget.cat;
  }else{
    const item = { id: uid(), type:'app', name, url, newTab: editDraft.newTab, icon: draftIcon(), added: Date.now() };
    if(lf) item.lf = lf;
    if(editDockMode) state.dock.push(item);
    else if(editLibraryMode) ($('#f-home').checked ? state.items : state.library).push(item);
    else{
      if(folderOpenId){ const f = state.items.find(i => i.id === folderOpenId); f ? f.items.push(item) : state.items.push(item); }
      else state.items.push(item);
      if($('#f-dock').checked) state.dock.push({ ...JSON.parse(JSON.stringify(item)), id: uid() });
    }
  }
  save(); closeModal(); render(); if(libraryIsOpen()) renderLibrary(); toast('Salvato');
});
$('#btn-delete').addEventListener('click', () => {
  if(!editTarget) return;
  const e = findEntry(editTarget.id);
  if(!e) return closeModal();
  // solo dalla Libreria si elimina per sempre; da Home e dock l'app resta nella Libreria
  if(e.where === 'library'){ const it = editTarget; closeModal(); deleteForever(it); return; }
  closeModal(); retire(editTarget.id);
});

/* ============================================================
   Impostazioni
   ============================================================ */
function openSettings(){
  const u = state.ui;
  $('#s-name').value = state.user.name || '';
  const bind = (id, val) => { $(id).checked = !!val; };
  bind('#s-greeting', u.greeting); bind('#s-logo', u.logo); bind('#s-clock', u.clock);
  bind('#s-labels', u.labels); bind('#s-searchbar', u.searchbar);
  bind('#s-widgets', u.widgets); bind('#s-todaypin', u.todayPin); bind('#s-statusdots', u.statusDots);
  bind('#s-pagecal', u.pageCal); bind('#s-pagemail', u.pageMail); bind('#s-pagerss', u.pageRss);
  $('#s-statusdots').disabled = !store.remote;
  bind('#s-dockshow', u.dockShow); bind('#s-docklabels', u.dockLabels); bind('#s-dockmagnify', u.dockMagnify);
  bind('#s-dockborder', u.dockBorder); bind('#s-dockshadow', u.dockShadow); bind('#s-dockdots', u.dockDots);
  $('#s-divstyle').value = u.dividerStyle;
  $('#s-divw').value = u.dividerWidth;
  $('#s-dockcolor').value = u.dockColor;
  $('#s-dockopacity').value = u.dockOpacity;
  $('#s-dockblur').value = u.dockBlur;
  $('#s-dockradius').value = u.dockRadius;
  $('#s-dockicon').value = u.dockIcon;
  $('#s-engine').value = u.engine || '';
  $('#s-where').textContent = store.remote
    ? 'Configurazione salvata sul server: e\' la stessa su tutti i dispositivi che aprono questo indirizzo.'
    : 'Configurazione salvata solo in questo browser. Aprendo la dashboard da un altro dispositivo (o da un altro indirizzo) la ritroverai vuota: usa Esporta e Importa.';
  renderDockPresets();
  $('#s-blur').value = u.blur; $('#s-dim').value = u.dim;
  $('#s-size').value = u.iconSize; $('#s-cols').value = u.cols; $('#s-rows').value = u.rows;
  $('#s-autogrid').checked = !!u.autoGrid;
  refreshPlateSetting();
  $('#s-shape').value = u.shape;
  $('#s-logofill').value = u.logoFill;
  $('#s-docksize').value = u.dockSize;
  $('#s-dockgap').value = u.dockGap;
  syncLabels();
  renderWallPresets();
  $('#settings').classList.remove('hidden');
}
function closeSettings(){ $('#settings').classList.add('hidden'); }
$$('[data-close-settings]').forEach(b => b.addEventListener('click', closeSettings));

function syncLabels(){
  const u = state.ui;
  $('#v-blur').textContent = u.blur + 'px';
  $('#v-dim').textContent  = u.dim + '%';
  const m = gridMetrics();
  $('#v-size').textContent = m.icon + 'px' + (m.icon !== u.iconSize ? ' (ridotta)' : '');
  $('#v-cols').textContent = u.autoGrid ? m.cols : u.cols;
  $('#v-rows').textContent = u.autoGrid ? m.rows : u.rows;
  $('#grid-manual').classList.toggle('off', !!u.autoGrid);
  const per = m.cols * m.rows;
  const pg = Math.max(1, Math.ceil(state.items.length / per));
  $('#grid-info').textContent = u.autoGrid
    ? m.cols + ' x ' + m.rows + ' = ' + per + ' app per pagina (' + pg + (pg === 1 ? ' pagina)' : ' pagine)')
    : 'Nella finestra attuale ci stanno al massimo ' + m.fitCols + ' colonne e ' + m.fitRows + ' righe.';
  $('#v-docksize').textContent = u.dockSize + 'px';
  $('#v-dockgap').textContent = u.dockGap + 'px';
  $('#v-divw').textContent = u.dividerWidth + 'px';
  $('#v-dockopacity').textContent = u.dockOpacity + '%';
  $('#v-dockblur').textContent = u.dockBlur + 'px';
  $('#v-dockradius').textContent = u.dockRadius + 'px';
  $('#v-dockicon').textContent = u.dockIcon + '%';
  $('#v-logofill').textContent = u.logoFill + '%';
}
let uiRenderTimer;
function scheduleRender(){ clearTimeout(uiRenderTimer); uiRenderTimer = setTimeout(render, 50); }
function onUi(id, key, transform = v => v, live = true){
  $(id).addEventListener('input', e => {
    state.ui[key] = transform(e.target.type === 'checkbox' ? e.target.checked : e.target.value);
    if(key.startsWith('dock') && key !== 'dockShow' && key !== 'dockGap' && key !== 'dockSize'){
      state.ui.dockStyle = ''; $$('#dock-presets button').forEach(b => b.classList.remove('sel'));
    }
    syncLabels(); save();
    live ? scheduleRender() : applyUI();
  });
}
onUi('#s-greeting','greeting'); onUi('#s-logo','logo'); onUi('#s-clock','clock');
onUi('#s-labels','labels'); onUi('#s-searchbar','searchbar');
onUi('#s-widgets','widgets'); onUi('#s-todaypin','todayPin'); onUi('#s-statusdots','statusDots');
onUi('#s-pagecal','pageCal'); onUi('#s-pagemail','pageMail'); onUi('#s-pagerss','pageRss');
$('#s-widgetmgr').addEventListener('click', () => { closeSettings(); openWidgetManager(); });
onUi('#s-dockshow','dockShow'); onUi('#s-docklabels','dockLabels'); onUi('#s-dockmagnify','dockMagnify');
onUi('#s-blur','blur', Number, false); onUi('#s-dim','dim', Number, false);
onUi('#s-size','iconSize', Number); onUi('#s-docksize','dockSize', Number);
onUi('#s-dockgap','dockGap', Number, false);
onUi('#s-divw','dividerWidth', Number, false);
$('#s-divstyle').addEventListener('change', e => { state.ui.dividerStyle = e.target.value; save(); render(); });
onUi('#s-dockopacity','dockOpacity', Number, false); onUi('#s-dockblur','dockBlur', Number, false);
onUi('#s-dockradius','dockRadius', Number, false); onUi('#s-dockicon','dockIcon', Number, false);
onUi('#s-dockcolor','dockColor', String, false);
onUi('#s-dockborder','dockBorder'); onUi('#s-dockshadow','dockShadow'); onUi('#s-dockdots','dockDots');
$('#s-engine').addEventListener('change', e => { state.ui.engine = e.target.value; save(); });

/* Stili predefiniti della dock */
const DOCK_STYLES = [
  { id:'ipad',   name:'iPadOS', sw:'rgba(255,255,255,.55)', swb:'1px solid rgba(255,255,255,.6)',
    v:{ dockColor:'#ffffff', dockOpacity:36, dockBlur:36, dockRadius:30, dockIcon:23, dockBorder:true,  dockShadow:true  } },
  { id:'glass',  name:'Vetro',   sw:'rgba(255,255,255,.22)', swb:'1px solid rgba(255,255,255,.4)',
    v:{ dockColor:'#ffffff', dockOpacity:13, dockBlur:28, dockRadius:26, dockBorder:true,  dockShadow:true  } },
  { id:'dark',   name:'Scuro',   sw:'rgba(12,14,20,.85)',    swb:'1px solid rgba(255,255,255,.25)',
    v:{ dockColor:'#0c0e14', dockOpacity:62, dockBlur:20, dockRadius:20, dockBorder:true,  dockShadow:true  } },
  { id:'light',  name:'Chiaro',  sw:'rgba(255,255,255,.8)',  swb:'1px solid rgba(0,0,0,.15)',
    v:{ dockColor:'#ffffff', dockOpacity:72, dockBlur:18, dockRadius:22, dockBorder:false, dockShadow:true  } },
  { id:'none',   name:'Nessuno', sw:'transparent',           swb:'1px dashed rgba(255,255,255,.3)',
    v:{ dockColor:'#ffffff', dockOpacity:0,  dockBlur:0,  dockRadius:26, dockBorder:false, dockShadow:false } }
];
function renderDockPresets(){
  const c = $('#dock-presets');
  c.innerHTML = DOCK_STYLES.map(p =>
    '<button data-id="' + p.id + '" style="--sw:' + p.sw + ';--swb:' + p.swb + '"' +
    (state.ui.dockStyle === p.id ? ' class="sel"' : '') + '>' + p.name + '</button>').join('');
  $$('button', c).forEach(b => b.addEventListener('click', () => {
    const p = DOCK_STYLES.find(x => x.id === b.dataset.id);
    Object.assign(state.ui, p.v, { dockStyle:p.id });
    save(); applyUI(); openSettings();
  }));
}
onUi('#s-cols','cols', Number); onUi('#s-rows','rows', Number); onUi('#s-autogrid','autoGrid');
onUi('#s-logofill','logoFill', Number, false);
const refreshPlateSetting = bindPlatePicker('#s-plate', '#s-plate-swatch',
  () => state.ui.plate,
  v => { state.ui.plate = v; save(); render(); });
$('#s-shape').addEventListener('change', e => { state.ui.shape = e.target.value; save(); applyUI(); });
$('#s-name').addEventListener('input', e => { state.user.name = e.target.value; renderGreeting(); save(); });

function renderWallPresets(){
  const c = $('#wall-presets');
  c.innerHTML = WALLPAPERS.map(w =>
    `<button data-id="${w.id}" style="background-image:${w.css}" class="${!state.wallpaper.image && state.wallpaper.preset === w.id ? 'sel' : ''}" title="${w.id}"></button>`
  ).join('');
  $$('button', c).forEach(b => b.addEventListener('click', () => {
    state.wallpaper.preset = b.dataset.id;
    state.wallpaper.image = null;
    save(); applyWallpaper(); renderWallPresets();
  }));
}
$('#s-wallbrowse').addEventListener('click', () => $('#s-wallfile').click());
$('#s-wallfile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if(!f) return;
  toast('Carico lo sfondo...');
  const dataUrl = await shrinkImage(f, 2560);
  const key = 'wall_' + uid();
  try{
    await store.set(key, dataUrl);
    if(state.wallpaper.image) await store.del(state.wallpaper.image);
    blobCache[key] = dataUrl;
    state.wallpaper.image = key;
    save(); applyWallpaper(); renderWallPresets();
    toast(volatile
      ? 'Sfondo applicato, ma non potra' + String.fromCharCode(39) + ' essere salvato: apri la dashboard da un server (http://) invece che da file://'
      : 'Sfondo aggiornato');
  }catch(err){ toast('Impossibile caricare questa immagine'); }
});
$('#s-wallclear').addEventListener('click', async () => {
  if(state.wallpaper.image){ await store.del(state.wallpaper.image); delete blobCache[state.wallpaper.image]; }
  state.wallpaper.image = null; save(); applyWallpaper(); renderWallPresets();
});

$('#s-dockadd').addEventListener('click', () => { closeSettings(); openEditor(null, {dock:true}); });
$('#s-dockdiv').addEventListener('click', () => { state.dock.push({ id: uid(), type:'divider' }); save(); render(); });

/* --- backup --- */
$('#s-export').addEventListener('click', async () => {
  const files = await store.all();
  const blob = new Blob([JSON.stringify({ ...state, _files: files }, null, 2)], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'dashboard-backup.json';
  a.click();
  setTimeout(()=> URL.revokeObjectURL(a.href), 4000);
});
$('#s-import').addEventListener('click', () => $('#s-importfile').click());
$('#s-importfile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if(!f) return;
  try{
    const data = JSON.parse(await f.text());
    const files = data._files || {};
    delete data._files;
    for(const [k, v] of Object.entries(files)){ await store.set(k, v); blobCache[k] = v; }
    state = Object.assign(DEFAULTS(), data);
    state.ui = Object.assign(DEFAULTS().ui, data.ui || {});
    save(); render(); closeSettings(); toast('Configurazione importata');
  }catch(err){ toast('File non valido'); }
});
$('#s-demo').addEventListener('click', () => {
  if(!confirm('Aggiungere di nuovo le app di esempio? Quelle attuali restano al loro posto.')) return;
  DEMO_APPS.forEach(a => state.items.push({ id: uid(), type:'app', newTab:true, ...a }));
  save(); render();
});
$('#s-reset').addEventListener('click', async () => {
  if(!confirm('Azzerare tutto? App, cartelle, dock e sfondo verranno eliminati.')) return;
  localStorage.removeItem(LS_KEY);
  for(const k of Object.keys(await store.all())) await store.del(k);
  location.reload();
});

/* ============================================================
   Ricerca
   ============================================================ */
const searchEl    = $('#search');
const searchInput = $('#search-input');
const searchBox   = $('#search-results');
let  resList = [], resIndex = 0, searchForced = false;

/* Tutto cio' che si puo' cercare: app, cartelle e voci solo-dock */
function searchIndex(){
  const out = [];
  const seen = new Set();
  const key = i => (i.name || '') + '|' + (i.url || '');
  state.items.forEach(it => {
    if(it.type === 'folder'){
      out.push({ item:it, sub:'Cartella - ' + it.items.length + ' app' });
      it.items.forEach(a => { out.push({ item:a, sub:'in ' + it.name }); seen.add(key(a)); });
    }else{
      out.push({ item:it, sub:it.url || '' });
      seen.add(key(it));
    }
  });
  state.dock.forEach(it => {
    if(it.type === 'divider' || it.action || seen.has(key(it))) return;
    out.push({ item:it, sub:'Dock' });
    seen.add(key(it));
  });
  state.library.forEach(it => {
    if(seen.has(key(it))) return;
    out.push({ item:it, sub:'Libreria app' + (it.url ? ' - ' + it.url : '') });
  });
  return out;
}

/* Punteggio: esatto > inizio > inizio di parola > contenuto > lettere sparse */
function fuzzy(text, q){
  const t = String(text || '').toLowerCase();
  if(!t) return null;
  const i = t.indexOf(q);
  if(i === 0) return { score: t.length === q.length ? 120 : 100, marks: span(0, q.length) };
  if(i > 0){
    const wordStart = /[\s\-_.\/:]/.test(t[i-1]);
    return { score: wordStart ? 82 : 62, marks: span(i, q.length) };
  }
  let k = 0, marks = [], gaps = 0, last = -2;
  for(let c = 0; c < t.length && k < q.length; c++){
    if(t[c] === q[k]){
      if(last >= 0 && c !== last + 1) gaps++;
      marks.push(c); last = c; k++;
    }
  }
  if(k < q.length) return null;
  return { score: Math.max(8, 46 - gaps * 4 - Math.min(marks[0], 10)), marks };
}
const span = (from, len) => Array.from({length:len}, (_, i) => from + i);

function markUp(text, marks){
  if(!marks || !marks.length) return esc(text);
  const set = new Set(marks);
  let out = '', open = false;
  for(let i = 0; i < text.length; i++){
    const on = set.has(i);
    if(on && !open){ out += '<b>'; open = true; }
    if(!on && open){ out += '</b>'; open = false; }
    out += esc(text[i]);
  }
  return out + (open ? '</b>' : '');
}

function looksLikeUrl(q){
  return /^https?:\/\//i.test(q) || /^[\w.-]+\.[a-z]{2,}(\/|$|:)/i.test(q) || /^[\w.-]+:\d{2,5}(\/|$)/.test(q);
}

function runSearch(raw){
  const q = String(raw || '').trim().toLowerCase();
  searchEl.classList.toggle('open', document.activeElement === searchInput || !!q);
  $('#search-clear').classList.toggle('hidden', !q);

  const rows = [];
  if(!q){
    const recent = searchIndex()
      .filter(e => e.item.last)
      .sort((a, b) => b.item.last - a.item.last)
      .slice(0, 6);
    if(recent.length) rows.push({ head:'Aperte di recente' }, ...recent);
    else rows.push({ empty:'Scrivi per cercare tra le tue app, o incolla un indirizzo' });
  }else{
    const hits = [];
    searchIndex().forEach(e => {
      const byName = fuzzy(e.item.name, q);
      const byUrl  = e.item.url ? fuzzy(e.item.url, q) : null;
      const best = !byName ? null : byName;
      const score = Math.max(best ? best.score : 0, byUrl ? byUrl.score * 0.55 : 0);
      if(!score) return;
      hits.push({ ...e, score: score + Math.min((e.item.used || 0) * 2, 14), marks: best ? best.marks : [] });
    });
    hits.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
    if(hits.length) rows.push({ head:'App' }, ...hits.slice(0, 8));

    const extra = [];
    if(looksLikeUrl(q)) extra.push({ action:'url', q });
    if(state.ui.engine) extra.push({ action:'web', q });
    if(extra.length) rows.push({ head: hits.length ? 'Altro' : 'Nessuna app corrisponde' }, ...extra);
    if(!hits.length && !extra.length) rows.push({ empty:'Nessun risultato per "' + q + '"' });
  }

  resList = rows.filter(r => !r.head && !r.empty);
  resIndex = 0;
  paintResults(rows, q);
  searchBox.classList.toggle('hidden', !rows.length || (!q && document.activeElement !== searchInput));
}

function paintResults(rows, q){
  searchBox.innerHTML = '';
  let idx = 0;
  rows.forEach(r => {
    if(r.head){
      const h = document.createElement('div');
      h.className = 'res-head'; h.textContent = r.head;
      searchBox.appendChild(h);
      return;
    }
    if(r.empty){
      const e = document.createElement('div');
      e.className = 'res-empty'; e.textContent = r.empty;
      searchBox.appendChild(e);
      return;
    }
    const i = idx++;
    const el = document.createElement('div');
    el.className = 'res' + (i === 0 ? ' sel' : '');
    el.dataset.i = i;

    if(r.action){
      const isWeb = r.action === 'web';
      const engine = isWeb ? engineName(state.ui.engine) : '';
      el.innerHTML =
        '<div class="app-icon" style="background:rgba(255,255,255,.14)"><span class="letter">' +
        (isWeb ? '&#9906;' : '&#8599;') + '</span></div>' +
        '<div class="col"><span class="t">' + (isWeb ? 'Cerca "' + esc(r.q) + '"' : 'Apri ' + esc(r.q)) + '</span>' +
        '<span class="s">' + (isWeb ? 'su ' + esc(engine) : 'indirizzo web') + '</span></div>' +
        '<span class="go">Invio</span>';
    }else{
      el.innerHTML = '<div class="app-icon"></div><div class="col">' +
        '<span class="t">' + markUp(r.item.name || '', r.marks) + '</span>' +
        '<span class="s">' + esc(r.sub || '') + '</span></div>' +
        '<span class="go">Invio</span>';
      const ic = el.querySelector('.app-icon');
      if(r.item.type === 'folder'){
        ic.style.background = 'rgba(255,255,255,.16)';
        ic.innerHTML = '<span class="letter">&#128193;</span>';
      }else paintIcon(ic, r.item);
    }
    el.addEventListener('click', () => openResult(i));
    el.addEventListener('pointerenter', () => { resIndex = i; markSel(); });
    searchBox.appendChild(el);
  });
  void q;
}
function engineName(url){
  if(url.includes('duckduckgo')) return 'DuckDuckGo';
  if(url.includes('google')) return 'Google';
  if(url.includes('bing')) return 'Bing';
  if(url.includes('brave')) return 'Brave Search';
  return 'web';
}
function markSel(){ $$('.res', searchBox).forEach((el, i) => el.classList.toggle('sel', i === resIndex)); }

function openResult(i, forceNewTab){
  const r = resList[i];
  if(!r) return;
  if(r.action === 'web'){
    window.open(state.ui.engine + encodeURIComponent(r.q), '_blank', 'noopener,noreferrer');
  }else if(r.action === 'url'){
    window.open(normalizeUrl(r.q), '_blank', 'noopener,noreferrer');
  }else if(r.item.type === 'folder'){
    closeSearch(true); openFolder(r.item); return;
  }else{
    activate(forceNewTab ? { ...r.item, newTab:true } : r.item);
  }
  closeSearch(true);
}

function focusSearch(){
  if(!state.ui.searchbar){ searchForced = true; searchEl.classList.remove('hidden'); }
  searchInput.focus(); searchInput.select();
  runSearch(searchInput.value);
}
function closeSearch(clear){
  if(clear) searchInput.value = '';
  searchInput.blur();
  searchEl.classList.remove('open');
  searchBox.classList.add('hidden');
  $('#search-clear').classList.add('hidden');
  if(searchForced && !state.ui.searchbar){ searchEl.classList.add('hidden'); searchForced = false; }
}

searchInput.addEventListener('input', e => runSearch(e.target.value));
searchInput.addEventListener('focus', () => runSearch(searchInput.value));
searchInput.addEventListener('keydown', e => {
  if(e.key === 'ArrowDown'){ e.preventDefault(); resIndex = clamp(resIndex + 1, 0, resList.length - 1); markSel(); scrollSel(); }
  else if(e.key === 'ArrowUp'){ e.preventDefault(); resIndex = clamp(resIndex - 1, 0, resList.length - 1); markSel(); scrollSel(); }
  else if(e.key === 'Enter'){ e.preventDefault(); openResult(resIndex, e.shiftKey); }
  else if(e.key === 'Escape'){ e.preventDefault(); searchInput.value ? (searchInput.value = '', runSearch('')) : closeSearch(true); }
});
function scrollSel(){
  const el = $$('.res', searchBox)[resIndex];
  if(el) el.scrollIntoView({ block:'nearest' });
}
$('#search-box').addEventListener('click', e => { if(e.target.id !== 'search-clear') searchInput.focus(); });
$('#search-clear').addEventListener('click', () => { searchInput.value = ''; runSearch(''); searchInput.focus(); });
document.addEventListener('pointerdown', e => {
  const t = e.target;
  if(!t || typeof t.closest !== 'function' || !t.closest('#search')) closeSearch(false);
});

/* ============================================================
   Dock: effetto ingrandimento
   ============================================================ */
const dockEl = $('#dock');
dockEl.addEventListener('pointermove', e => {
  if(!state.ui.dockMagnify || drag || e.pointerType !== 'mouse') return;
  const items = $$('.dock-item', dockEl);
  items.forEach(it => {
    const r = it.getBoundingClientRect();
    const d = Math.abs(e.clientX - (r.left + r.width/2));
    const f = Math.max(0, 1 - d / 150);
    const s = 1 + f * f * 0.45;
    it.style.transform = `scale(${s.toFixed(3)}) translateY(${(-8 * f * f).toFixed(1)}px)`;
    it.style.transformOrigin = 'bottom center';
  });
});
dockEl.addEventListener('pointerleave', () => $$('.dock-item', dockEl).forEach(it => it.style.transform = ''));

/* ============================================================
   Tastiera e avvio
   ============================================================ */
window.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
  if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'){ e.preventDefault(); focusSearch(); return; }
  if(e.key === 'Escape'){
    if(!$('#modal').classList.contains('hidden'))  return closeModal();
    if(!$('#settings').classList.contains('hidden')) return closeSettings();
    if(closeWidgetDialogs()) return;
    if(libraryIsOpen()) return libraryBack();
    if(folderOpenId) return closeFolder();
    if(todayIsOpen()) return closeToday();
    if(editing) return setEditing(false);
    closeCtx();
    return;
  }
  if(typing) return;
  if(e.key === 'ArrowRight' && todayIsOpen()) return closeToday();
  if(e.key === 'ArrowRight') goPage(page + 1);
  if(e.key === 'ArrowLeft')  goPage(page - 1);
  if(e.key === '/' ){ e.preventDefault(); focusSearch(); }
  if(e.key.toLowerCase() === 'n' && (e.ctrlKey || e.metaKey)){ e.preventDefault(); openEditor(null); }
});
$('#page-prev').addEventListener('click', () => goPage(page - 1));
$('#page-next').addEventListener('click', () => goPage(page + 1));

// rotella / trackpad per cambiare pagina
let wheelLock = 0;
$('#stage').addEventListener('wheel', e => {
  if(Math.abs(e.deltaX) < 24 && Math.abs(e.deltaY) < 24) return;
  // nelle pagine Calendario e Notizie la rotella scorre il contenuto
  if(e.target.closest('.wpage-in') && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) return;
  const now = Date.now();
  if(now - wheelLock < 420) return;
  wheelLock = now;
  goPage(page + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? Math.sign(e.deltaX) : Math.sign(e.deltaY)));
}, {passive:true});

async function boot(){
  store.remote = await probeRemote();
  if(store.remote){
    const cfg = await getRemote();
    if(cfg){
      adopt(cfg);                       // il server e' la fonte: vince sul browser
      try{ localStorage.setItem(LS_KEY, JSON.stringify(state)); }catch(e){}
    }else{
      // primo avvio nel container: porto sul server cio' che c'era nel browser
      if(!load()) seedDemo();
      await pushConfig(true);
    }
  }else{
    if(!load()){ seedDemo(); save(); }
  }
  // carico le immagini salvate
  try{ Object.assign(blobCache, await store.all()); }catch(e){}
  initWidgets();
  initLibrary();
  render();
  setInterval(() => { renderClock(); renderGreeting(); }, 30000);
  loadIconIndex();
  let rsz;
  window.addEventListener('resize', () => {
    clearTimeout(rsz);
    rsz = setTimeout(() => { applyUI(); renderToday(); renderGrid(); }, 150);
    goPage(page, false);
  });
}
boot();
