/* ============================================================
   Dashboard - Libreria app (come quella di iPadOS)

   Tutte le app stanno nella Libreria; sulla Home restano solo quelle
   che scegli. "Rimuovi dalla Home" sposta un'app in state.library
   invece di cancellarla, e dalla Libreria la si rimette sulla Home.

   Categorie, in ordine di precedenza:
     1. quella scelta a mano nell'editor dell'app (item.cat)
     2. il nome della cartella della Home che la contiene
     3. riconoscimento automatico per le app self-hosted piu' comuni
     4. "Altre"

   Caricato prima di app.js: definisce solo funzioni.
   ============================================================ */
'use strict';

const AUTO_CAT = [
  ['Media', ['jellyfin', 'plex', 'emby', 'navidrome', 'audiobookshelf', 'kavita', 'komga', 'calibre', 'jellyseerr', 'overseerr', 'ombi', 'tautulli', 'stremio', 'youtube', 'netflix', 'spotify', 'funkwhale', 'tubearchivist', 'invidious', 'peertube', 'airsonic', 'lyrion', 'music']],
  ['Download', ['sonarr', 'radarr', 'lidarr', 'readarr', 'prowlarr', 'bazarr', 'jackett', 'transmission', 'qbittorrent', 'deluge', 'sabnzbd', 'nzbget', 'aria2', 'flaresolverr', 'autobrr', 'pinchflat', 'metube']],
  ['Foto e file', ['immich', 'photoprism', 'nextcloud', 'owncloud', 'syncthing', 'seafile', 'filebrowser', 'paperless', 'pingvin', 'piwigo', 'lychee', 'filerun', 'cloudreve', 'resilio', 'duplicati', 'kopia', 'restic', 'backrest', 'urbackup']],
  ['Rete', ['pi-hole', 'pihole', 'adguard', 'tailscale', 'wireguard', 'wg-easy', 'headscale', 'nginx', 'traefik', 'caddy', 'unifi', 'opnsense', 'pfsense', 'openwrt', 'cloudflare', 'router', 'technitium', 'unbound', 'netbird', 'zerotier', 'speedtest', 'mikrotik', 'fritz']],
  ['Sistema', ['portainer', 'proxmox', 'uptime', 'grafana', 'prometheus', 'netdata', 'glances', 'dockge', 'truenas', 'unraid', 'cockpit', 'webmin', 'yacht', 'dozzle', 'beszel', 'scrutiny', 'watchtower', 'whatsupdocker', 'gotify', 'ntfy', 'healthchecks', 'casaos', 'openmediavault', 'synology', 'qnap', 'pve', 'esxi']],
  ['Casa', ['home-assistant', 'homeassistant', 'home assistant', 'homebridge', 'node-red', 'zigbee', 'mosquitto', 'frigate', 'esphome', 'scrypted', 'openhab', 'domoticz', 'hubitat', 'shelly', 'tasmota', 'valetudo']],
  ['Produttivita\'', ['vaultwarden', 'bitwarden', 'obsidian', 'bookstack', 'wiki', 'outline', 'joplin', 'mealie', 'tandoor', 'firefly', 'actual', 'gitea', 'forgejo', 'gitlab', 'github', 'code-server', 'vscode', 'n8n', 'vikunja', 'planka', 'wekan', 'trilium', 'memos', 'linkwarden', 'karakeep', 'hoarder', 'wallabag', 'freshrss', 'miniflux', 'stirling', 'onlyoffice', 'collabora', 'excalidraw', 'docmost', 'affine', 'calendar', 'radicale', 'baikal', 'mail', 'roundcube', 'notion', 'todo', 'tracker', 'budget']],
  ['AI', ['ollama', 'open-webui', 'openwebui', 'librechat', 'anythingllm', 'localai', 'comfyui', 'stable-diffusion', 'automatic1111', 'invokeai', 'whisper', 'lm studio', 'chatgpt', 'claude']],
  ['Giochi', ['minecraft', 'crafty', 'pterodactyl', 'pelican', 'amp', 'romm', 'steam', 'sunshine', 'moonlight', 'retro', 'pokemon', 'pkvault', 'playnite']],
  ['Finanza', ['bitcoin', 'btcpay', 'mempool', 'electrs', 'lnd', 'lightning', 'ghostfolio', 'wallos', 'maybe']]
];
function autoCategory(app){
  const ic = app.icon || {};
  const hay = ((ic.name || '') + ' ' + (app.name || '')).toLowerCase();      // l'indirizzo no: tante app stanno sullo stesso host
  for(const [cat, keys] of AUTO_CAT) if(keys.some(k => hay.includes(k))) return cat;
  return null;
}

/* tutte le app, una volta sola: Home (anche dentro le cartelle), poi dock, poi solo-Libreria */
function libraryApps(){
  const out = [], seen = new Set();
  const key = a => (a.name || '').toLowerCase() + '|' + (a.url || '').toLowerCase();
  const add = (app, extra) => {
    if(!app || app.type === 'divider' || app.type === 'folder' || app.action) return;
    const k = key(app);
    if(seen.has(k)) return;
    seen.add(k);
    out.push({ app, ...extra });
  };
  state.items.forEach(it => {
    if(it.type === 'folder') (it.items || []).forEach(a => add(a, { home: true, folder: it.name }));
    else add(it, { home: true });
  });
  state.dock.forEach(a => add(a, { home: true, dockOnly: true }));
  state.library.forEach(a => add(a, { home: false }));
  return out;
}
const catOf = x => (x.app.cat && x.app.cat.trim()) || x.folder || autoCategory(x.app) || 'Altre';
function libraryCategoryNames(){
  const s = new Set(libraryApps().map(catOf));
  AUTO_CAT.forEach(([c]) => s.add(c));
  return [...s].sort((a, b) => a.localeCompare(b, 'it'));
}

/* ---------- spostamenti Home <-> Libreria ---------- */
function toLibrary(id){
  const e = findEntry(id);
  if(!e || (e.where !== 'grid' && e.where !== 'folder')) return;
  e.list.splice(e.index, 1);
  if(e.where === 'folder' && e.folder && !e.item.cat) e.item.cat = e.folder.name;   // non perde il gruppo
  state.library.push(e.item);
  save(); render();
  if(libraryIsOpen()) renderLibrary();
  toast(`"${e.item.name}" ora e' solo nella Libreria app`);
}
function toHome(id){
  const e = findEntry(id);
  if(!e || e.where !== 'library') return;
  e.list.splice(e.index, 1);
  state.items.push(e.item);
  save(); render();
  if(libraryIsOpen()) renderLibrary();
  toast(`"${e.item.name}" aggiunta alla Home`);
}

/* ---------- apertura ---------- */
let libCat = null;            // categoria aperta (null = vista a gruppi)
const libraryIsOpen = () => !$('#library').classList.contains('hidden');
function openLibrary(){
  libCat = null;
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
/* Esc: prima esce dalla categoria o dalla ricerca, poi chiude */
function libraryBack(){
  if(libCat){ libCat = null; renderLibrary(); return; }
  if($('#library-q').value){ $('#library-q').value = ''; renderLibrary(); return; }
  closeLibrary();
}

/* ---------- disegno ---------- */
function libIcon(app, cls = 'lib-ic', onlyLib = false){
  const b = document.createElement('div');
  b.className = cls;
  b.dataset.k = app.id;
  b.title = app.name || '';
  b.setAttribute('role', 'button');
  b.innerHTML = '<div class="app-icon"></div>';
  paintIcon(b.querySelector('.app-icon'), app);
  if(onlyLib){
    const plus = document.createElement('button');
    plus.className = 'lib-plus';
    plus.dataset.home = app.id;
    plus.title = 'Aggiungi alla Home';
    plus.setAttribute('aria-label', `Aggiungi ${app.name} alla Home`);
    plus.textContent = '+';
    b.appendChild(plus);
  }
  return b;
}
/* le quattro miniature dell'icona della Libreria nella dock */
function libraryDockApps(){
  const solo = state.library.slice().reverse();
  const resto = libraryApps().map(x => x.app).filter(a => !solo.includes(a));
  return solo.concat(resto).slice(0, 4);
}
function libGroups(){
  const apps = libraryApps();
  const groups = [];
  const score = a => (a.used || 0) + (a.last ? Math.max(0, 30 - (Date.now() - a.last) / 864e5) : 0);
  const sugg = apps.filter(x => x.app.used).sort((a, b) => score(b.app) - score(a.app)).slice(0, 8);
  if(sugg.length) groups.push({ name: 'Suggerimenti', apps: sugg, special: true });
  const nuove = apps.filter(x => x.app.added && Date.now() - x.app.added < 45 * 864e5).sort((a, b) => b.app.added - a.app.added).slice(0, 8);
  if(nuove.length) groups.push({ name: 'Aggiunte di recente', apps: nuove, special: true });
  const per = new Map();
  apps.forEach(x => { const c = catOf(x); if(!per.has(c)) per.set(c, []); per.get(c).push(x); });
  [...per.keys()].sort((a, b) => (a === 'Altre') - (b === 'Altre') || a.localeCompare(b, 'it'))
    .forEach(c => groups.push({ name: c, apps: per.get(c).sort((a, b) => score(b.app) - score(a.app) || (a.app.name || '').localeCompare(b.app.name || '', 'it')) }));
  return groups;
}

function renderLibrary(){
  const body = $('#library-body');
  const q = $('#library-q').value.trim().toLowerCase();
  body.innerHTML = '';
  const apps = libraryApps();

  if(!apps.length){
    body.innerHTML = '<div class="lib-empty"><strong>La Libreria e\' vuota</strong><span>Aggiungi la prima app con il pulsante + in alto.</span></div>';
    return;
  }

  // ricerca: elenco alfabetico, come su iPad
  if(q){
    const hit = apps.filter(x => [x.app.name, x.app.url, catOf(x)].some(v => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => (a.app.name || '').localeCompare(b.app.name || '', 'it'));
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
      row.querySelector('.s').textContent = catOf(x) + (x.app.url ? ' · ' + x.app.url : '');
      const tag = row.querySelector('.lib-tag');
      if(x.home) tag.textContent = 'Sulla Home';
      else{ tag.outerHTML = `<button class="lib-tohome" data-home="${esc(x.app.id)}">Aggiungi alla Home</button>`; }
      list.appendChild(row);
    });
    body.appendChild(list);
    return;
  }

  // una categoria aperta: tutte le sue app
  if(libCat){
    const g = libGroups().find(x => x.name === libCat);
    if(!g){ libCat = null; return renderLibrary(); }
    const wrap = document.createElement('div');
    wrap.className = 'lib-open';
    wrap.innerHTML = '<div class="lib-open-head"><button class="lib-back" aria-label="Indietro">&#8249;</button><h2></h2></div><div class="lib-open-grid"></div>';
    wrap.querySelector('h2').textContent = g.name;
    wrap.querySelector('.lib-back').addEventListener('click', libraryBack);
    const grid = wrap.querySelector('.lib-open-grid');
    g.apps.forEach(x => {
      const t = libIcon(x.app, 'lib-app', !x.home);
      const l = document.createElement('span'); l.textContent = x.app.name;
      t.appendChild(l);
      if(!x.home) t.classList.add('only-lib');
      grid.appendChild(t);
    });
    body.appendChild(wrap);
    return;
  }

  // vista a gruppi
  const grid = document.createElement('div');
  grid.className = 'lib-grid-cats';
  libGroups().forEach(g => {
    const cell = document.createElement('div');
    cell.className = 'lib-cat';
    const card = document.createElement('div');
    card.className = 'lib-card';
    const big = g.apps.length <= 4 ? g.apps.slice(0, 4) : g.apps.slice(0, 3);
    big.forEach(x => card.appendChild(libIcon(x.app, 'lib-ic', !x.home)));
    if(g.apps.length > 4){
      const more = document.createElement('button');
      more.className = 'lib-more';
      more.dataset.cat = g.name;
      more.setAttribute('aria-label', `Tutte le app di ${g.name}`);
      g.apps.slice(3, 7).forEach(x => {
        const m = document.createElement('div'); m.className = 'app-icon';
        paintIcon(m, x.app); more.appendChild(m);
      });
      card.appendChild(more);
    }
    const name = document.createElement('button');
    name.className = 'lib-name';
    name.dataset.cat = g.name;
    name.textContent = g.name;
    cell.appendChild(card); cell.appendChild(name);
    grid.appendChild(cell);
  });
  body.appendChild(grid);
}

/* menu di un'app della Libreria */
function libMenu(ev, app){
  const e = findEntry(app.id);
  if(!e) return;
  const inHome = e.where === 'grid' || e.where === 'folder';
  const rows = [['head', app.name], ['Apri', () => activate(app)]];
  if(app.url) rows.push(['Apri in una nuova scheda', () => window.open(normalizeUrl(app.url), '_blank', 'noopener,noreferrer')]);
  rows.push(['Modifica...', () => openEditor(app)]);
  rows.push(['sep']);
  if(e.where === 'library') rows.push(['Aggiungi alla Home', () => toHome(app.id)]);
  if(inHome) rows.push(['Rimuovi dalla Home', () => toLibrary(app.id)]);
  rows.push(['Aggiungi alla dock', () => { state.dock.push({ ...JSON.parse(JSON.stringify(app)), id: uid() }); save(); render(); toast('Aggiunta alla dock'); }]);
  rows.push(['sep']);
  rows.push(['Elimina app', () => {
    if(!confirm(`Eliminare "${app.name}"? Sparira' dalla Home e dalla Libreria.`)) return;
    removeById(app.id); save(); render(); renderLibrary();
  }, 'danger']);
  showMenu(ev, rows);
}

/* ---------- eventi (agganciati una volta sola, all'avvio) ---------- */
function initLibrary(){
  const lib = $('#library'), body = $('#library-body');
  $('#library-q').addEventListener('input', () => { libCat = null; renderLibrary(); });
  $('#library-q').addEventListener('keydown', e => {
    if(e.key === 'Enter'){ const first = body.querySelector('[data-k]'); if(first){ const en = findEntry(first.dataset.k); if(en) activate(en.item); } }
  });
  $('#library-close').addEventListener('click', closeLibrary);
  $('#library-add').addEventListener('click', () => openEditor(null, { library: true }));
  $('#library-settings').addEventListener('click', () => { closeLibrary(); openSettings(); });

  const appOf = el => { const k = el && el.closest('[data-k]'); const en = k && findEntry(k.dataset.k); return en && en.item; };
  let pressed = 0;
  body.addEventListener('click', e => {
    if(Date.now() - pressed < 600) return;          // era una pressione lunga: c'e' gia' il menu
    const h = e.target.closest('[data-home]');
    if(h){ e.stopPropagation(); toHome(h.dataset.home); return; }
    const cat = e.target.closest('[data-cat]');
    if(cat){ libCat = cat.dataset.cat; renderLibrary(); body.scrollTop = 0; return; }
    const app = appOf(e.target);
    if(app){ activate(app); return; }
    // tocco sullo spazio vuoto: chiude, come toccare fuori da una cartella
    if(e.target === body || e.target.classList.contains('lib-grid-cats')) closeLibrary();
  });
  body.addEventListener('contextmenu', e => {
    const app = appOf(e.target);
    if(!app) return;
    e.preventDefault(); e.stopPropagation();
    libMenu(e, app);
  });
  // dito: tenere premuto apre lo stesso menu
  body.addEventListener('pointerdown', e => {
    if(e.pointerType === 'mouse') return;
    const app = appOf(e.target); if(!app) return;
    const x = e.clientX, y = e.clientY;
    const t = setTimeout(() => { pressed = Date.now(); buzz(); libMenu({ clientX: x, clientY: y + 14 }, app); }, 480);
    const stop = () => { clearTimeout(t); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); window.removeEventListener('pointermove', mv); };
    const mv = ev => { if(Math.hypot(ev.clientX - x, ev.clientY - y) > 8) stop(); };
    window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop); window.addEventListener('pointermove', mv);
  });
  lib.addEventListener('contextmenu', e => { if(!e.target.closest('[data-k], input')) e.preventDefault(); });
}
