/* ============================================================
   Dashboard - Libreria app

   Qui ci sono TUTTE le app, come icone in ordine alfabetico.
   - Togliere un'app dalla Home o dalla dock non la cancella: resta qui.
     Solo dalla Libreria si elimina un'app per sempre.
   - Le cartelle della Libreria le crei tu (nessuna categoria automatica):
     state.libFolders = [{ id, name }], e ogni app ricorda la sua in app.lf.
     Sono indipendenti dalle cartelle della Home.

   Caricato prima di app.js: definisce solo funzioni.
   ============================================================ */
'use strict';

const appKey = a => (a.name || '').toLowerCase() + '|' + (a.url || '').toLowerCase();
const isApp = a => a && a.type !== 'divider' && a.type !== 'folder' && !a.action;

/* tutte le app, una volta sola: Home (anche dentro le cartelle), poi dock, poi solo-Libreria */
function libraryApps(){
  const out = [], seen = new Map();
  const add = (app, where) => {
    if(!isApp(app)) return;
    const k = appKey(app);
    const x = seen.get(k);
    if(x){ x[where] = true; if(!x.app.lf && app.lf) x.app = app; return; }
    const n = { app, home: false, dock: false, lib: false };
    n[where] = true;
    seen.set(k, n); out.push(n);
  };
  state.items.forEach(it => {
    if(it.type === 'folder') (it.items || []).forEach(a => add(a, 'home'));
    else add(it, 'home');
  });
  state.dock.forEach(a => add(a, 'dock'));
  state.library.forEach(a => add(a, 'lib'));
  return out;
}
const libFolders = () => (state.libFolders = Array.isArray(state.libFolders) ? state.libFolders : []);
const libFolder = id => libFolders().find(f => f.id === id) || null;
/* tutte le copie della stessa app (Home, cartelle, dock, Libreria) */
const copiesOf = app => allEntries().filter(e => isApp(e.item) && appKey(e.item) === appKey(app));

/* ---------- spostamenti Home/dock -> Libreria ---------- */
/* Toglie un elemento dalla Home o dalla dock. Le app non spariscono:
   se non ne resta un'altra copia altrove, finiscono nella Libreria.
   Una cartella della Home si scioglie nella Libreria. */
function retire(id, quiet){
  const e = findEntry(id);
  if(!e || e.where === 'library') return;
  e.list.splice(e.index, 1);
  const salva = it => {
    if(!isApp(it)) return 0;
    if(copiesOf(it).length) return 0;            // c'e' ancora (es. sulla Home e nella dock)
    state.library.push(it);
    return 1;
  };
  let n = 0;
  if(e.item.type === 'folder') (e.item.items || []).forEach(a => { n += salva(a); });
  else n = salva(e.item);
  save(); render();
  if(libraryIsOpen()) renderLibrary();
  if(quiet) return;
  if(e.item.type === 'folder') toast(`Cartella "${e.item.name}" eliminata: le app restano nella Libreria app`);
  else if(isApp(e.item)) toast(`"${e.item.name}" tolta dalla ${e.where === 'dock' ? 'dock' : 'Home'}: resta nella Libreria app`);
}
const toLibrary = id => retire(id);

function toHome(id){
  const e = findEntry(id);
  if(!e) return;
  if(e.where === 'library'){
    e.list.splice(e.index, 1);
    state.items.push(e.item);
  }else{
    const giaHome = copiesOf(e.item).some(x => x.where === 'grid' || x.where === 'folder');
    if(giaHome){ toast(`"${e.item.name}" e' gia' sulla Home`); return; }
    state.items.push({ ...JSON.parse(JSON.stringify(e.item)), id: uid() });
  }
  save(); render();
  if(libraryIsOpen()) renderLibrary();
  toast(`"${e.item.name}" aggiunta alla Home`);
}
/* eliminazione definitiva: solo dalla Libreria, e toglie tutte le copie */
function deleteForever(app){
  if(!confirm(`Eliminare "${app.name}" per sempre? Sparira' dalla Libreria, dalla Home e dalla dock.`)) return;
  copiesOf(app).reverse().forEach(e => {
    const x = findEntry(e.item.id);
    if(x) x.list.splice(x.index, 1);
  });
  // cartelle della Home rimaste vuote
  state.items = state.items.filter(it => it.type !== 'folder' || (it.items || []).length);
  save(); render(); renderLibrary();
  toast(`"${app.name}" eliminata`);
}

/* ---------- cartelle della Libreria (solo quelle create a mano) ---------- */
function setFolder(app, fid){
  copiesOf(app).forEach(e => { if(fid) e.item.lf = fid; else delete e.item.lf; });
  save(); renderLibrary();
}
function folderApps(fid){ return libraryApps().filter(x => x.app.lf === fid); }

/* scegliere le app di una cartella (nuova o esistente) */
function folderDialog(folder, preselect){
  const tutte = libraryApps().sort((a, b) => (a.app.name || '').localeCompare(b.app.name || '', 'it'));
  const dentro = new Set(folder ? folderApps(folder.id).map(x => appKey(x.app)) : []);
  if(preselect) dentro.add(appKey(preselect));
  const o = dialog(folder ? `Cartella "${folder.name}"` : 'Nuova cartella',
    `<label class="field"><span>Nome</span><input id="lf-name" value="${esc(folder ? folder.name : '')}" placeholder="Es. Media" spellcheck="false"></label>
     <div class="field"><span>App nella cartella</span><div class="lf-pick">${tutte.map(x => {
        const altrove = x.app.lf && (!folder || x.app.lf !== folder.id) ? libFolder(x.app.lf) : null;
        return `<label class="lf-item"><input type="checkbox" value="${esc(appKey(x.app))}" ${dentro.has(appKey(x.app)) ? 'checked' : ''}>
          <span class="app-icon" data-ic="${esc(x.app.id)}"></span><span class="lf-n">${esc(x.app.name)}${altrove ? `<em>ora in "${esc(altrove.name)}"</em>` : ''}</span></label>`;
      }).join('')}</div></div>`,
    `${folder ? '<button class="btn danger ghost" data-del>Elimina cartella</button>' : ''}<div class="spacer"></div>
     <button class="btn ghost" data-cancel>Annulla</button><button class="btn primary" data-ok>${folder ? 'Salva' : 'Crea'}</button>`);
  o.classList.add('lib-dlg');
  o.querySelectorAll('[data-ic]').forEach(el => { const x = tutte.find(t => t.app.id === el.dataset.ic); if(x) paintIcon(el, x.app); });
  const nome = o.querySelector('#lf-name');
  setTimeout(() => nome.focus(), 50);
  o.querySelector('[data-cancel]').addEventListener('click', closeWidgetDialogs);
  const del = o.querySelector('[data-del]');
  if(del) del.addEventListener('click', () => { closeWidgetDialogs(); removeFolder(folder); });
  const ok = () => {
    const n = nome.value.trim();
    if(!n){ toast('Dai un nome alla cartella'); nome.focus(); return; }
    let f = folder;
    if(!f){ f = { id: uid(), name: n }; libFolders().push(f); }
    else f.name = n;
    const scelte = new Set([...o.querySelectorAll('.lf-pick input:checked')].map(i => i.value));
    tutte.forEach(x => {
      const k = appKey(x.app);
      if(scelte.has(k)) copiesOf(x.app).forEach(e => { e.item.lf = f.id; });
      else if(x.app.lf === f.id) copiesOf(x.app).forEach(e => { delete e.item.lf; });
    });
    save(); closeWidgetDialogs();
    libOpen = f.id; renderLibrary();
  };
  o.querySelector('[data-ok]').addEventListener('click', ok);
  nome.addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); ok(); } });
}
function removeFolder(f){
  if(!f) return;
  const n = folderApps(f.id).length;
  if(n && !confirm(`Eliminare la cartella "${f.name}"? Le ${n} app restano nella Libreria.`)) return;
  allEntries().forEach(e => { if(e.item.lf === f.id) delete e.item.lf; });
  state.libFolders = libFolders().filter(x => x.id !== f.id);
  if(libOpen === f.id) libOpen = null;
  save(); renderLibrary();
}
function renameFolder(f){
  const n = prompt('Nome della cartella', f.name);
  if(n && n.trim()){ f.name = n.trim(); save(); renderLibrary(); }
}
/* "Sposta in cartella...": elenco delle cartelle + nuova */
function moveDialog(app){
  const fs = libFolders();
  const o = dialog(`Sposta "${app.name}"`,
    `<div class="lf-move">${fs.map(f => `<button class="${app.lf === f.id ? 'on' : ''}" data-f="${esc(f.id)}"><span class="lf-ico"></span>${esc(f.name)}${app.lf === f.id ? ' <em>(attuale)</em>' : ''}</button>`).join('')}
      <button data-new>+ Nuova cartella...</button>
      ${app.lf ? '<button data-f="">Nessuna cartella</button>' : ''}</div>`);
  o.classList.add('lib-dlg');
  o.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { closeWidgetDialogs(); setFolder(app, b.dataset.f); toast(b.dataset.f ? `Spostata in "${libFolder(b.dataset.f).name}"` : 'Tolta dalla cartella'); }));
  o.querySelector('[data-new]').addEventListener('click', () => folderDialog(null, app));
}

/* ---------- apertura ---------- */
let libOpen = null;           // cartella della Libreria aperta
let libFilter = 'all';        // 'all' | 'off' (solo quelle non sulla Home)
const libraryIsOpen = () => !$('#library').classList.contains('hidden');
function openLibrary(){
  libOpen = null;
  $('#library-q').value = '';
  if(typeof closeToday === 'function') closeToday();
  $('#library').classList.remove('hidden');
  document.body.classList.add('library-open');
  renderLibrary();
  $('#library-body').scrollTop = 0;
  if(matchMedia('(hover:hover)').matches) setTimeout(() => $('#library-q').focus(), 60);
}
function closeLibrary(){
  $('#library').classList.add('hidden');
  document.body.classList.remove('library-open');
  $('#library-q').blur();
}
/* Esc: prima esce dalla cartella o dalla ricerca, poi chiude */
function libraryBack(){
  if(libOpen){ libOpen = null; renderLibrary(); return; }
  if($('#library-q').value){ $('#library-q').value = ''; renderLibrary(); return; }
  closeLibrary();
}

/* ---------- disegno ---------- */
function libTile(x){
  const b = document.createElement('div');
  b.className = 'lib-app' + (x.home ? '' : ' off-home');
  b.dataset.k = x.app.id;
  b.title = x.app.name + (x.home ? '' : ' (non e\' sulla Home)');
  b.setAttribute('role', 'button');
  b.innerHTML = '<div class="lib-ic"><div class="app-icon"></div></div><span></span>';
  paintIcon(b.querySelector('.app-icon'), x.app);
  b.querySelector(':scope > span').textContent = x.app.name || String(x.app.url || '').replace(/^https?:\/\//, '').split(/[/:]/)[0];
  if(!x.home){
    const plus = document.createElement('button');
    plus.className = 'lib-plus';
    plus.dataset.home = x.app.id;
    plus.title = 'Aggiungi alla Home';
    plus.setAttribute('aria-label', `Aggiungi ${x.app.name} alla Home`);
    plus.textContent = '+';
    b.querySelector('.lib-ic').appendChild(plus);
  }
  return b;
}
function folderTile(f){
  const apps = folderApps(f.id);
  const b = document.createElement('div');
  b.className = 'lib-app lib-fold';
  b.dataset.f = f.id;
  b.setAttribute('role', 'button');
  b.innerHTML = '<div class="lib-ic"><div class="lib-fbox"></div></div><span></span>';
  const box = b.querySelector('.lib-fbox');
  apps.slice(0, 9).forEach(x => { const m = document.createElement('div'); m.className = 'app-icon'; paintIcon(m, x.app); box.appendChild(m); });
  b.querySelector(':scope > span').textContent = f.name;
  return b;
}
/* le quattro miniature dell'icona della Libreria nella dock */
function libraryDockApps(){
  const solo = state.library.slice().reverse();
  const resto = libraryApps().map(x => x.app).filter(a => !solo.includes(a));
  return solo.concat(resto).slice(0, 4);
}
const byName = (a, b) => (a.app.name || '').localeCompare(b.app.name || '', 'it');

function renderLibrary(){
  const body = $('#library-body');
  const q = $('#library-q').value.trim().toLowerCase();
  body.innerHTML = '';
  const apps = libraryApps();
  if(libOpen && !libFolder(libOpen)) libOpen = null;

  if(!apps.length){
    body.innerHTML = '<div class="lib-empty"><strong>La Libreria e\' vuota</strong><span>Aggiungi la prima app con il pulsante + in alto.</span></div>';
    return;
  }

  // ricerca: elenco alfabetico
  if(q){
    const hit = apps.filter(x => [x.app.name, x.app.url].some(v => String(v || '').toLowerCase().includes(q))).sort(byName);
    const list = document.createElement('div');
    list.className = 'lib-list';
    if(!hit.length) list.innerHTML = '<div class="lib-empty"><span>Nessuna app trovata</span></div>';
    hit.forEach(x => {
      const row = document.createElement('div');
      row.className = 'lib-row';
      row.dataset.k = x.app.id;
      row.innerHTML = '<div class="app-icon"></div><div class="col"><div class="t"></div><div class="s"></div></div><span class="lib-tag"></span>';
      paintIcon(row.querySelector('.app-icon'), x.app);
      row.querySelector('.t').textContent = x.app.name;
      const f = x.app.lf && libFolder(x.app.lf);
      row.querySelector('.s').textContent = [f ? f.name : '', x.app.url || ''].filter(Boolean).join(' · ');
      const tag = row.querySelector('.lib-tag');
      if(x.home) tag.textContent = 'Sulla Home';
      else tag.outerHTML = `<button class="lib-tohome" data-home="${esc(x.app.id)}">Aggiungi alla Home</button>`;
      list.appendChild(row);
    });
    body.appendChild(list);
    return;
  }

  const filtra = l => libFilter === 'off' ? l.filter(x => !x.home) : l;

  // una cartella aperta
  if(libOpen){
    const f = libFolder(libOpen);
    const wrap = document.createElement('div');
    wrap.className = 'lib-open';
    wrap.innerHTML = `<div class="lib-open-head"><button class="lib-back" aria-label="Indietro">&#8249;</button><h2></h2>
      <button class="lib-pill" data-fedit>Modifica</button></div><div class="al-grid"></div>`;
    wrap.querySelector('h2').textContent = f.name;
    wrap.querySelector('.lib-back').addEventListener('click', libraryBack);
    wrap.querySelector('[data-fedit]').addEventListener('click', () => folderDialog(f));
    const grid = wrap.querySelector('.al-grid');
    const dentro = folderApps(f.id).sort(byName);
    dentro.forEach(x => grid.appendChild(libTile(x)));
    if(!dentro.length) grid.outerHTML = '<div class="lib-empty"><span>Cartella vuota: tocca "Modifica" per scegliere le app, oppure tasto destro su un\'app → "Sposta in cartella".</span></div>';
    body.appendChild(wrap);
    return;
  }

  // vista principale: filtro, cartelle create a mano, poi tutte le altre app A-Z
  const fuori = apps.filter(x => !x.app.lf || !libFolder(x.app.lf));
  const nonHome = apps.filter(x => !x.home).length;
  const bar = document.createElement('div');
  bar.className = 'lib-bar';
  bar.innerHTML = `<div class="lib-seg"><button data-filter="all" class="${libFilter === 'all' ? 'on' : ''}">Tutte <em>${apps.length}</em></button>
    <button data-filter="off" class="${libFilter === 'off' ? 'on' : ''}">Non sulla Home <em>${nonHome}</em></button></div>
    <button class="lib-pill" data-newfolder>+ Nuova cartella</button>`;
  body.appendChild(bar);

  const grid = document.createElement('div');
  grid.className = 'al-grid';
  if(libFilter === 'all') libFolders().forEach(f => grid.appendChild(folderTile(f)));
  filtra(fuori).sort(byName).forEach(x => grid.appendChild(libTile(x)));
  if(libFilter === 'off') filtra(apps.filter(x => x.app.lf && libFolder(x.app.lf))).sort(byName).forEach(x => grid.appendChild(libTile(x)));
  if(grid.children.length) body.appendChild(grid);
  else body.insertAdjacentHTML('beforeend', '<div class="lib-empty"><span>Tutte le app sono gia\' sulla Home.</span></div>');
}

/* menu di un'app della Libreria */
function libMenu(ev, app){
  const e = findEntry(app.id);
  if(!e) return;
  const x = libraryApps().find(y => appKey(y.app) === appKey(app)) || {};
  const rows = [['head', app.name], ['Apri', () => activate(app)]];
  if(app.url) rows.push(['Apri in una nuova scheda', () => window.open(normalizeUrl(app.url), '_blank', 'noopener,noreferrer')]);
  rows.push(['sep']);
  if(!x.home) rows.push(['Aggiungi alla Home', () => toHome(app.id)]);
  else rows.push(['Rimuovi dalla Home', () => {
    copiesOf(app).filter(c => c.where === 'grid' || c.where === 'folder').forEach(c => retire(c.item.id, true));
    toast(`"${app.name}" tolta dalla Home: resta nella Libreria app`);
  }]);
  if(!x.dock) rows.push(['Aggiungi alla dock', () => { state.dock.push({ ...JSON.parse(JSON.stringify(app)), id: uid() }); save(); render(); renderLibrary(); toast('Aggiunta alla dock'); }]);
  rows.push(['sep']);
  rows.push([libFolders().length ? 'Sposta in cartella...' : 'Metti in una nuova cartella...', () => libFolders().length ? moveDialog(app) : folderDialog(null, app)]);
  if(app.lf && libFolder(app.lf)) rows.push([`Togli da "${libFolder(app.lf).name}"`, () => setFolder(app, '')]);
  rows.push(['Modifica...', () => openEditor(app)]);
  rows.push(['sep']);
  rows.push(['Elimina per sempre', () => deleteForever(app), 'danger']);
  showMenu(ev, rows);
}
function folderMenu(ev, f){
  showMenu(ev, [['head', f.name], ['Apri', () => { libOpen = f.id; renderLibrary(); }],
    ['Scegli le app...', () => folderDialog(f)], ['Rinomina...', () => renameFolder(f)], ['sep'],
    ['Elimina cartella', () => removeFolder(f), 'danger']]);
}

/* ---------- eventi (agganciati una volta sola, all'avvio) ---------- */
function initLibrary(){
  const lib = $('#library'), body = $('#library-body');
  $('#library-q').addEventListener('input', () => { libOpen = null; renderLibrary(); });
  $('#library-q').addEventListener('keydown', e => {
    if(e.key === 'Enter'){ const first = body.querySelector('[data-k]'); if(first){ const en = findEntry(first.dataset.k); if(en) activate(en.item); } }
  });
  $('#library-close').addEventListener('click', closeLibrary);
  $('#library-add').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    showMenu({ clientX: r.left - 120, clientY: r.bottom + 8 }, [['Nuova app (link)...', () => openEditor(null, { library: true })], ['Nuova cartella...', () => folderDialog(null)]]);
  });
  $('#library-settings').addEventListener('click', () => { closeLibrary(); openSettings(); });

  const appOf = el => { const k = el && el.closest('[data-k]'); const en = k && findEntry(k.dataset.k); return en && en.item; };
  const foldOf = el => { const k = el && el.closest('[data-f]'); return k && k.classList.contains('lib-fold') ? libFolder(k.dataset.f) : null; };
  let pressed = 0;
  body.addEventListener('click', e => {
    if(Date.now() - pressed < 600) return;          // era una pressione lunga: c'e' gia' il menu
    const h = e.target.closest('[data-home]');
    if(h){ e.stopPropagation(); toHome(h.dataset.home); return; }
    const fl = e.target.closest('[data-filter]');
    if(fl){ libFilter = fl.dataset.filter; renderLibrary(); return; }
    if(e.target.closest('[data-newfolder]')){ folderDialog(null); return; }
    const f = foldOf(e.target);
    if(f){ libOpen = f.id; renderLibrary(); body.scrollTop = 0; return; }
    const app = appOf(e.target);
    if(app){ activate(app); return; }
    // tocco sullo spazio vuoto: chiude, come toccare fuori da una cartella
    if(e.target === body || e.target.classList.contains('al-grid')) closeLibrary();
  });
  const menuAt = (ev, target) => {
    const f = foldOf(target);
    if(f){ folderMenu(ev, f); return true; }
    const app = appOf(target);
    if(app){ libMenu(ev, app); return true; }
    return false;
  };
  body.addEventListener('contextmenu', e => {
    if(e.target.closest('input')) return;
    e.preventDefault(); e.stopPropagation();
    if(!menuAt(e, e.target)) showMenu(e, [['Nuova app (link)...', () => openEditor(null, { library: true })], ['Nuova cartella...', () => folderDialog(null)]]);
  });
  // dito: tenere premuto apre lo stesso menu
  body.addEventListener('pointerdown', e => {
    if(e.pointerType === 'mouse') return;
    if(!appOf(e.target) && !foldOf(e.target)) return;
    const x = e.clientX, y = e.clientY, tg = e.target;
    const t = setTimeout(() => { pressed = Date.now(); buzz(); menuAt({ clientX: x, clientY: y + 14 }, tg); }, 480);
    const stop = () => { clearTimeout(t); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); window.removeEventListener('pointermove', mv); };
    const mv = ev => { if(Math.hypot(ev.clientX - x, ev.clientY - y) > 8) stop(); };
    window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop); window.addEventListener('pointermove', mv);
  });
  lib.addEventListener('contextmenu', e => { if(!e.target.closest('[data-k], input, #library-body')) e.preventDefault(); });
}
