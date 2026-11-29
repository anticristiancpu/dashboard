/* ============================================================
   Dashboard - widget (vista "Oggi" in stile iPadOS)

   Schermo largo: colonna fissa a sinistra, con l'ora grande in
   cima e i widget uno sotto l'altro; le icone occupano il resto.
   Telefono o finestra stretta: i widget sono una "pagina" a
   sinistra della prima, che si apre scorrendo verso destra.

   Ogni widget e' { id, type, title, expanded, opts:{}, secret:{} }.
   - opts:   impostazioni normali, salvate ovunque
   - secret: chiavi e password. Col server del container non restano
             nel browser: il server le tiene per se' e qui arriva solo
             "__keep__" (vedi withoutSecrets e widget-api.js).

   Questo file viene caricato PRIMA di app.js: al caricamento
   definisce soltanto funzioni, tutto parte da initWidgets().
   ============================================================ */
'use strict';

const WKEEP = '__keep__';
const WR = new Map();                 // id -> { data, error, t, busy }  (dati in memoria)
let statusData = null, statusT = 0, statusBusy = false;

/* ---------- utilita' ---------- */
function withoutSecrets(st){
  if(!Array.isArray(st.widgets) || !st.widgets.some(w => w && w.secret)) return st;
  return { ...st, widgets: st.widgets.map(w => !w.secret ? w : {
    ...w, secret: Object.fromEntries(Object.entries(w.secret).map(([k, v]) => [k, v ? WKEEP : '']))
  }) };
}
async function fetchJSON(url, ms = 10000){
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try{
    const r = await fetch(url, { signal: ctrl.signal, cache: 'no-store', referrerPolicy: 'no-referrer' });
    if(!r.ok) throw new Error('il servizio ha risposto ' + r.status);
    return await r.json();
  }catch(e){
    if(e.name === 'AbortError') throw new Error('nessuna risposta');
    throw e;
  }finally{ clearTimeout(t); }
}
async function serverData(w){
  const r = await fetch(API + 'widget/' + encodeURIComponent(w.id), { cache: 'no-store' });
  if(!r.ok) throw new Error('server: errore ' + r.status);
  const j = await r.json();
  if(!j.ok) throw new Error(j.error || 'errore sconosciuto');
  return j.data;
}
const hhmm = d => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const safeUrl = u => /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';
const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(Boolean);
function dayLabel(d){
  const oggi = new Date(), dom = new Date(Date.now() + 864e5);
  if(sameDay(d, oggi)) return 'Oggi';
  if(sameDay(d, dom)) return 'Domani';
  return d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
}
const openUrl = u => { const s = safeUrl(u); if(s) window.open(s, '_blank', 'noopener,noreferrer'); };
const isPrivateHost = h => /^(localhost|.*\.local|.*\.lan|.*\.home|.*\.internal|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|\[?::1|100\.)/i.test(h);

/* ============================================================
   Catalogo dei widget
   ============================================================ */
const F_URL = { k: 'url', label: 'Indirizzo del servizio', type: 'url', ph: 'http://192.168.1.10:8096', req: true };
const F_TLS = { k: 'insecure', label: 'Ignora il certificato HTTPS (autofirmato)', type: 'check' };
const F_USER = { k: 'username', label: 'Utente', type: 'text' };
const F_PASS = { k: 'password', label: 'Password', type: 'secret' };
const F_KEY = (label, help) => ({ k: 'key', label, type: 'secret', help, req: true });

const WT = {};

/* ---- locali: funzionano anche senza il container ---- */
WT.calendar = {
  name: 'Calendario', cat: 'base', icon: { emoji: '📅', bg: '#ff453a' }, expandable: true, refresh: 600,
  desc: 'Data, mese e prossimi impegni da Google, iCloud, Outlook, Nextcloud (iCal)',
  fields: [
    { k: 'urls', label: 'Indirizzi iCal, uno per riga (facoltativo, serve il container)', type: 'secretarea',
      ph: 'https://calendar.google.com/calendar/ical/.../basic.ics',
      help: 'Google Calendar: Impostazioni → il tuo calendario → "Indirizzo segreto in formato iCal". iCloud: condividi il calendario come "Calendario pubblico". Restano sul server, non nel browser.' },
    { k: 'days', label: 'Giorni di impegni da mostrare', type: 'number', def: 14 },
    { k: 'username', label: 'Utente (solo per calendari protetti)', type: 'text',
      help: 'Nextcloud, Radicale, Baikal... Con Nextcloud basta l\'indirizzo del tuo Nextcloud (es. https://tuo-cloud) piu\' utente e una "password per le app" (Impostazioni personali → Sicurezza): trovo io tutti i tuoi calendari.' },
    { k: 'password', label: 'Password (o password per le app)', type: 'secret' },
    { ...F_TLS, help: 'Serve per un calendario sul tuo server con un certificato autofirmato.' }
  ],
  load: async w => (store.remote && w.secret && w.secret.urls) ? serverData(w) : null,
  render: renderCalendar
};
WT.weather = {
  name: 'Meteo', cat: 'base', icon: { emoji: '⛅', bg: '#0a84ff' }, expandable: true, refresh: 900,
  desc: 'Condizioni attuali, prossime ore e prossimi giorni (Open-Meteo, senza chiave)',
  fields: [
    { k: 'city', label: 'Citta\'', type: 'text', ph: 'Roma', help: 'Oppure usa il pulsante qui sotto per la posizione attuale (funziona solo in https o su localhost).' },
    { k: '_geo', label: 'Usa la mia posizione', type: 'geo' },
    { k: 'units', label: 'Unita\'', type: 'select', opts: [['c', '°C, km/h'], ['f', '°F, mph']], def: 'c' }
  ],
  load: loadWeather, render: renderWeather
};
WT.favorites = {
  name: 'App preferite', cat: 'base', icon: { emoji: '⭐', bg: '#5e5ce6' },
  desc: 'Quattro app scelte da te, sempre a portata di mano',
  fields: [{ k: 'apps', label: 'Le app da mostrare', type: 'apps', count: 4 }],
  render: renderFavorites
};
WT.notes = {
  name: 'Note', cat: 'base', icon: { emoji: '📝', bg: '#ffd60a' },
  desc: 'Un foglietto sempre a portata di mano, salvato con la dashboard',
  fields: [], render: renderNotes
};
WT.todo = {
  name: 'Promemoria', cat: 'base', icon: { emoji: '☑️', bg: '#ff9f0a' }, expandable: true,
  desc: 'Lista di cose da fare con le spunte',
  fields: [{ k: 'hideDone', label: 'Nascondi quelli completati', type: 'check' }], render: renderTodo
};
WT.links = {
  name: 'Link', cat: 'base', icon: { emoji: '🔗', bg: '#30d158' }, expandable: true,
  desc: 'Segnalibri compatti, senza occupare la griglia',
  fields: [{ k: 'links', label: 'Un link per riga: Nome | indirizzo', type: 'textarea', ph: 'Router | http://192.168.1.1\nGitHub | https://github.com', req: true }],
  render: renderLinks
};
WT.worldclock = {
  name: 'Orologi', cat: 'base', icon: { emoji: '🕒', bg: '#1c1c1e' }, live: true,
  desc: 'L\'ora in altre citta\', con le lancette',
  fields: [{ k: 'zones', label: 'Una citta\' per riga: Nome | fuso orario', type: 'textarea',
    def: 'Roma | Europe/Rome\nLondra | Europe/London\nNew York | America/New_York\nTokyo | Asia/Tokyo',
    help: 'I fusi sono quelli standard (Europe/Rome, America/Los_Angeles, Asia/Kolkata...).' }],
  render: renderWorldClock
};
WT.countdown = {
  name: 'Conto alla rovescia', cat: 'base', icon: { emoji: '⏳', bg: '#bf5af2' }, live: true,
  desc: 'Quanti giorni mancano alle date che ti interessano',
  fields: [{ k: 'events', label: 'Una data per riga: Nome | AAAA-MM-GG', type: 'textarea', ph: 'Natale | 2026-12-25', req: true }],
  render: renderCountdown
};
WT.photos = {
  name: 'Foto', cat: 'base', icon: { emoji: '🖼️', bg: '#ff375f' },
  desc: 'Immagini a rotazione (dal tuo server o da internet)',
  fields: [
    { k: 'urls', label: 'Indirizzi delle immagini, uno per riga', type: 'textarea', req: true },
    { k: 'mode', label: 'Aspetto', type: 'select', opts: [['grid', 'Fila di miniature (come iPadOS)'], ['slide', 'Una grande, a rotazione']], def: 'grid' },
    { k: 'every', label: 'Cambia ogni (secondi, solo a rotazione)', type: 'number', def: 20 },
    { k: 'height', label: 'Altezza (px)', type: 'number', def: 170 }
  ],
  render: renderPhotos
};
WT.crypto = {
  name: 'Criptovalute', cat: 'base', icon: { emoji: '₿', bg: '#f7931a' }, expandable: true, refresh: 300,
  desc: 'Prezzi e andamento (CoinGecko, senza chiave)',
  fields: [
    { k: 'coins', label: 'Monete (id CoinGecko, separati da virgola)', type: 'text', def: 'bitcoin, ethereum' },
    { k: 'currency', label: 'Valuta', type: 'select', opts: [['eur', 'Euro'], ['usd', 'Dollaro'], ['chf', 'Franco svizzero'], ['gbp', 'Sterlina']], def: 'eur' }
  ],
  load: loadCrypto, render: renderCrypto
};
WT.embed = {
  name: 'Pagina web', cat: 'base', icon: { emoji: '🌐', bg: '#64d2ff' },
  desc: 'Una pagina dentro il widget (es. un pannello di Grafana)',
  fields: [
    { k: 'url', label: 'Indirizzo', type: 'url', req: true, help: 'Alcuni siti vietano di essere mostrati dentro un\'altra pagina: in quel caso resta bianco.' },
    { k: 'height', label: 'Altezza (px)', type: 'number', def: 220 }
  ],
  render: (el, w) => {
    const u = safeUrl(w.opts.url);
    el.innerHTML = u ? `<iframe class="wframe" src="${esc(u)}" style="height:${Math.max(80, +w.opts.height || 220)}px" referrerpolicy="no-referrer" loading="lazy"></iframe>` : hint('Imposta l\'indirizzo');
  }
};

/* ---- con il server del container ---- */
WT.status = {
  name: 'Stato dei servizi', cat: 'server', server: true, icon: { emoji: '🟢', bg: '#1f6f3b' }, expandable: true, refresh: 30,
  desc: 'Quali app rispondono e quali no, con i tempi di risposta',
  fields: [], load: async () => { await loadStatus(true); return statusData; }, render: renderStatus
};
WT.system = {
  name: 'Risorse del server', cat: 'server', server: true, icon: { emoji: '🖥️', bg: '#3a3a3c' }, expandable: true, refresh: 10,
  desc: 'CPU, RAM, disco e temperatura della macchina del container',
  fields: [], load: () => fetchJSON(API + 'system'), render: renderSystem
};
WT.rss = {
  name: 'Notizie (RSS)', cat: 'server', server: true, icon: { emoji: '📰', bg: '#ff6b00' }, expandable: true, refresh: 900,
  desc: 'Gli ultimi articoli dai tuoi feed RSS o Atom',
  fields: [
    { k: 'feeds', label: 'Indirizzi dei feed, uno per riga', type: 'textarea', ph: 'https://www.ansa.it/sito/ansait_rss.xml', req: true },
    { k: 'limit', label: 'Quanti articoli', type: 'number', def: 8 },
    { k: 'username', label: 'Utente (solo per feed protetti, es. FreshRSS)', type: 'text' },
    { k: 'password', label: 'Password', type: 'secret' },
    F_TLS
  ],
  load: serverData, render: (el, w, r) => renderStats(el, w, r, 3)
};

WT.mail = {
  name: 'Mail', cat: 'server', server: true, icon: { emoji: '✉️', bg: '#0a84ff' }, expandable: true, refresh: 180,
  desc: 'Le ultime mail di una casella (IMAP, in sola lettura). Aggiungine uno per ogni casella: la pagina Mail le unisce.',
  fields: [
    { k: 'provider', label: 'Provider', type: 'select', def: 'gmail', opts: [['gmail', 'Gmail'], ['outlook', 'Outlook / Hotmail'], ['icloud', 'iCloud'], ['yahoo', 'Yahoo'],
      ['libero', 'Libero'], ['aruba', 'Aruba'], ['tim', 'TIM'], ['gmx', 'GMX'], ['', 'Altro (scrivo io il server)']] },
    { k: '_google', label: 'Accedi con Google', type: 'google', showIf: ['provider', ['gmail']] },
    { k: 'username', label: 'Indirizzo email (utente)', type: 'text', ph: 'nome@gmail.com',
      help: 'Con "Accedi con Google" si compila da solo.' },
    { k: 'password', label: 'Password per le app', type: 'secret',
      help: 'Non serve se hai usato "Accedi con Google". Per gli altri provider: quasi tutti vogliono una "password per le app" al posto di quella normale. Resta sul server, non nel browser. La casella e\' letta in sola lettura: nulla viene segnato come letto.' },
    { k: 'host', label: 'Server IMAP', type: 'text', ph: 'imap.tuodominio.it', showIf: ['provider', ['']] },
    { k: 'security', label: 'Sicurezza', type: 'select', def: 'ssl', opts: [['ssl', 'SSL/TLS (porta 993)'], ['starttls', 'STARTTLS (porta 143)'], ['none', 'Nessuna (solo rete di casa)']], showIf: ['provider', ['']] },
    { k: 'port', label: 'Porta (vuoto = predefinita)', type: 'number', showIf: ['provider', ['']] },
    { k: 'mailbox', label: 'Cartella', type: 'text', def: 'INBOX' },
    { k: 'web', label: 'Webmail da aprire toccando una mail (facoltativo)', type: 'url', ph: 'https://webmail.tuodominio.it',
      help: 'Per i provider dell\'elenco c\'e\' gia\'. Con Gmail si apre direttamente la mail toccata.' },
    { k: 'limit', label: 'Quante mail nella colonna', type: 'number', def: 5 },
    { k: 'inColumn', label: 'Mostra anche nella colonna dei widget', type: 'check', def: true },
    F_TLS
  ],
  load: serverData, render: renderMail
};

/* ---- integrazioni con le app self-hosted (tutte tramite il server) ---- */
const INTEG = [
  ['jellyfin', 'Jellyfin', 'Cosa si sta guardando, film e serie in libreria', 'jellyfin',
    [F_KEY('Chiave API', 'Pannello di controllo → Chiavi API → +')]],
  ['emby', 'Emby', 'Cosa si sta guardando, film e serie in libreria', 'emby',
    [F_KEY('Chiave API', 'Impostazioni → Chiavi API')]],
  ['plex', 'Plex', 'Stream attivi e dimensione della libreria', 'plex',
    [{ k: 'token', label: 'Token Plex', type: 'secret', req: true, help: 'Cerca "Finding an authentication token" nella guida di Plex.' }]],
  ['pihole', 'Pi-hole', 'Query e blocchi di oggi (v5 e v6)', 'pi-hole',
    [{ k: 'password', label: 'Password o "app password" (v6), token API (v5)', type: 'secret', help: 'In Pi-hole v6 conviene creare una app password: Impostazioni → Web interface / API.' }]],
  ['adguard', 'AdGuard Home', 'Query, blocchi e domini piu\' bloccati', 'adguard-home', [F_USER, F_PASS]],
  ['uptimekuma', 'Uptime Kuma', 'Lo stato dei monitor di una pagina di stato', 'uptime-kuma',
    [{ k: 'slug', label: 'Slug della pagina di stato', type: 'text', ph: 'casa', req: true, help: 'Crea una Status Page in Uptime Kuma: lo slug e\' la parte finale dell\'indirizzo (…/status/casa).' }]],
  ['transmission', 'Transmission', 'Velocita\' e torrent in download', 'transmission',
    [F_USER, F_PASS, { k: 'rpcPath', label: 'Percorso RPC', type: 'text', def: '/transmission/rpc' }]],
  ['qbittorrent', 'qBittorrent', 'Velocita\' e torrent in download', 'qbittorrent',
    [{ ...F_USER, help: 'Vuoto se hai attivato "salta l\'autenticazione per i client in LAN".' }, F_PASS]],
  ['homeassistant', 'Home Assistant', 'Sensori e dispositivi che scegli tu', 'home-assistant',
    [{ k: 'token', label: 'Token di accesso a lunga durata', type: 'secret', req: true, help: 'Il tuo profilo → Sicurezza → Token di accesso a lunga durata.' },
     { k: 'entities', label: 'Entita\', una per riga', type: 'textarea', ph: 'sensor.temperatura_salotto\nlight.cucina' }]],
  ['proxmox', 'Proxmox VE', 'Nodi, VM e container LXC, CPU e RAM', 'proxmox',
    [{ k: 'tokenId', label: 'ID del token', type: 'text', ph: 'root@pam!dashboard', req: true, help: 'Datacenter → Permessi → Token API. Basta il ruolo PVEAuditor, senza separazione dei privilegi.' },
     { k: 'secret', label: 'Segreto del token', type: 'secret', req: true }], { insecure: true }],
  ['portainer', 'Portainer', 'Container attivi e fermi', 'portainer',
    [F_KEY('Chiave API', 'Il tuo account → Access tokens → Add access token'),
     { k: 'endpoint', label: 'ID dell\'ambiente (vuoto = il primo)', type: 'text' }]],
  ['immich', 'Immich', 'Foto, video e spazio occupato', 'immich',
    [F_KEY('Chiave API (di un amministratore)', 'Impostazioni account → Chiavi API → Nuova chiave')]],
  ['sonarr', 'Sonarr', 'Episodi in arrivo e coda di download', 'sonarr', [F_KEY('Chiave API', 'Settings → General → API Key')], { app: 'sonarr' }, 'arr'],
  ['radarr', 'Radarr', 'Film in arrivo e coda di download', 'radarr', [F_KEY('Chiave API', 'Settings → General → API Key')], { app: 'radarr' }, 'arr'],
  ['lidarr', 'Lidarr', 'Album in arrivo e coda di download', 'lidarr', [F_KEY('Chiave API', 'Settings → General → API Key')], { app: 'lidarr' }, 'arr'],
  ['readarr', 'Readarr', 'Libri in arrivo e coda di download', 'readarr', [F_KEY('Chiave API', 'Settings → General → API Key')], { app: 'readarr' }, 'arr'],
  ['nextcloud', 'Nextcloud', 'Utenti attivi, numero di file e spazio libero', 'nextcloud',
    [F_USER, { k: 'password', label: 'Password per le app (di un amministratore)', type: 'secret' },
     { k: 'token', label: 'Oppure: token di "Server info"', type: 'secret', help: 'Lascia vuoto utente e password se usi il token (occ config:app:set serverinfo token --value ...).' }]],
  ['json', 'API personalizzata', 'Qualsiasi servizio con un\'API JSON: scegli tu i campi', '',
    [{ ...F_URL, label: 'Indirizzo dell\'API (risposta JSON)' },
     { k: 'header', label: 'Intestazione per l\'autenticazione (facoltativa)', type: 'text', ph: 'X-Api-Key' },
     { k: 'headerValue', label: 'Valore dell\'intestazione', type: 'secret' },
     { k: 'fields', label: 'Campi da mostrare, uno per riga: Etichetta = percorso | unita\'', type: 'textarea',
       ph: 'Utenti = data.users\nTemperatura = sensors[0].value | °C', req: true }]]
];
const GALLERY_INTEG = [];
for(const [id, name, desc, lib, fields, preset, type] of INTEG){
  const t = type || id;
  GALLERY_INTEG.push({ id, type: t, name, desc, lib, preset: preset || {} });
  if(WT[t]) continue;
  WT[t] = {
    name, desc, cat: 'integ', server: true, lib, expandable: true, refresh: 30,
    fields: id === 'json' ? [...fields, F_TLS] : [F_URL, ...fields, F_TLS],
    load: serverData, render: renderStats, link: w => w.opts.url
  };
}
WT.arr.name = 'Sonarr / Radarr';
WT.arr.fields = [F_URL, { k: 'app', label: 'Applicazione', type: 'select', opts: [['sonarr', 'Sonarr'], ['radarr', 'Radarr'], ['lidarr', 'Lidarr'], ['readarr', 'Readarr']] },
                 F_KEY('Chiave API', 'Settings → General → API Key'), F_TLS];
const wName = w => w.title || (w.type === 'arr' ? ({ sonarr: 'Sonarr', radarr: 'Radarr', lidarr: 'Lidarr', readarr: 'Readarr' }[w.opts.app] || 'Sonarr') : (WT[w.type] || {}).name || w.type);
const wLib  = w => w.type === 'arr' ? (w.opts.app || 'sonarr') : (WT[w.type] || {}).lib;

function iconHtml(w, def){
  const lib = w ? wLib(w) : def.lib;
  if(lib) return `<span class="wico lib"><img src="${esc(selfhstUrl(lib, 'svg'))}" alt="" onerror="this.parentNode.classList.add('broken')"></span>`;
  const ic = (def || WT[w.type]).icon || { emoji: '▫️', bg: '#444' };
  return `<span class="wico" style="background:${ic.bg}">${ic.emoji}</span>`;
}
const hint = (t, extra = '') => `<div class="whint">${esc(t)}${extra}</div>`;

/* "Suggerimenti" e' stato sostituito da "App preferite": tengo le 4 app piu' usate */
function migrateWidgets(){
  let cambiato = false;
  (state.widgets || []).forEach(w => {
    if(w.type === 'suggestions'){ w.type = 'favorites'; w.expanded = false; w.opts = { apps: topAppIds(4) }; cambiato = true; }
  });
  return cambiato;
}

/* Widget con cui si parte (anche aggiornando da una versione senza widget) */
function seedWidgets(){
  const w = (type, x = {}) => ({ id: uid(), type, expanded: false, opts: {}, secret: {}, ...x });
  const out = [w('calendar'), w('weather', { opts: { city: 'Roma', units: 'c' } }), w('favorites', { opts: { apps: topAppIds(4) } })];
  if(store.remote) out.push(w('status'), w('system'));
  out.push(w('notes', { opts: { text: '' } }));
  return out;
}

/* ============================================================
   Layout: colonna fissa o pagina a sinistra
   ============================================================ */
const todayPinned  = () => !!state.ui.widgets && !!state.ui.todayPin && window.innerWidth >= 900 && window.innerHeight >= 520;
const todayOverlay = () => !!state.ui.widgets && !todayPinned();
const todayIsOpen  = () => document.body.classList.contains('today-open');

function todayLayout(){
  const on = !!state.ui.widgets, pin = todayPinned();
  document.body.classList.toggle('today-pinned', pin);
  document.body.classList.toggle('today-overlay', on && !pin);
  $('#today').classList.toggle('hidden', !on);
  if(!on || pin) document.body.classList.remove('today-open');
  // con la colonna fissa la barra di ricerca sale sotto la data, come nella vista Oggi;
  // altrimenti torna sopra la dock
  const s = $('#search'), slot = $('#today-search');
  if(pin && s.parentElement !== slot) slot.appendChild(s);
  else if(!pin && s.parentElement === slot) $('#desktop').appendChild(s);
}
function openToday(){
  if(!todayOverlay()) return;
  $('#today').style.transform = ''; $('#today').style.transition = '';
  document.body.classList.add('today-open');
  $('#today .today-scroll').scrollTop = 0;
}
function closeToday(){
  $('#today').style.transform = ''; $('#today').style.transition = '';
  document.body.classList.remove('today-open');
}
/* il pannello segue il dito mentre lo si tira fuori (dx in px; null = torna a posto) */
function todayFollow(dx){
  const t = $('#today');
  if(dx == null){ t.style.transition = ''; t.style.transform = ''; return; }
  t.style.transition = 'none';
  t.style.transform = `translateX(calc(-100% + ${Math.max(0, dx)}px))`;
}

/* ============================================================
   Disegno della colonna
   ============================================================ */
let todaySig = '';
function renderToday(){
  todayLayout();
  tickToday();
  if(!state.ui.widgets) return;
  const box = $('#widget-list');
  // render() della dashboard arriva spesso (ogni cursore delle impostazioni):
  // se i widget non sono cambiati non li ricostruisco, cosi' foto e pagine
  // incorporate non ripartono da capo
  const sig = JSON.stringify(state.widgets) + store.remote;
  if(sig === todaySig && box.children.length) return;
  // sto scrivendo in una nota o in un promemoria: non ridisegno sotto le dita
  const a = document.activeElement;
  if(a && box.contains(a) && /^(TEXTAREA|INPUT)$/.test(a.tagName)) return;
  todaySig = sig;
  box.innerHTML = '';
  const inCol = w => WT[w.type] && !(w.opts && w.opts.inColumn === false);
  state.widgets.forEach(w => { if(inCol(w)) box.appendChild(cardEl(w)); });
  if(!state.widgets.length){
    const e = document.createElement('div');
    e.className = 'wempty';
    e.innerHTML = '<strong>Nessun widget</strong><span>Meteo, calendario, stato dei servizi, Jellyfin, Pi-hole e molti altri.</span><button type="button">Aggiungi widget</button>';
    e.querySelector('button').addEventListener('click', openGallery);
    box.appendChild(e);
  }
  state.widgets.forEach(w => { if(inCol(w)){ paintWidget(w); wLoad(w); } });
}

function cardEl(w){
  const def = WT[w.type];
  const el = document.createElement('section');
  el.className = 'wcard' + (w.expanded ? ' expanded' : '');
  el.dataset.id = w.id;
  const link = def.link && safeUrl(def.link(w));
  el.innerHTML = `<header class="whead">${iconHtml(w, def)}
      <span class="wtitle${link ? ' linked' : ''}"></span>
      ${def.expandable ? `<button class="wmore" aria-label="${w.expanded ? 'Mostra meno' : 'Mostra di più'}" title="${w.expanded ? 'Mostra meno' : 'Mostra di più'}">&#8250;</button>` : ''}
    </header><div class="wbody"></div>`;
  el.querySelector('.wtitle').textContent = wName(w);
  if(link) el.querySelector('.wtitle').addEventListener('click', () => openUrl(link));
  const more = el.querySelector('.wmore');
  if(more) more.addEventListener('click', () => { w.expanded = !w.expanded; save(); renderToday(); });

  el.addEventListener('contextmenu', ev => {
    if(ev.target.closest('textarea, input')) return;
    ev.preventDefault(); ev.stopPropagation(); widgetMenu(ev, w);
  });
  // dito: tenere premuta l'intestazione apre lo stesso menu
  const head = el.querySelector('.whead');
  head.addEventListener('pointerdown', ev => {
    if(ev.pointerType === 'mouse') return;
    const x = ev.clientX, y = ev.clientY;
    const t = setTimeout(() => { buzz(); widgetMenu({ clientX: x, clientY: y + 12 }, w); }, 480);
    const stop = () => { clearTimeout(t); head.removeEventListener('pointerup', stop); head.removeEventListener('pointercancel', stop); head.removeEventListener('pointermove', mv); };
    const mv = e => { if(Math.hypot(e.clientX - x, e.clientY - y) > 8) stop(); };
    head.addEventListener('pointerup', stop); head.addEventListener('pointercancel', stop); head.addEventListener('pointermove', mv);
  });
  return el;
}

function paintWidget(w){
  const card = document.querySelector(`.wcard[data-id="${CSS.escape(w.id)}"]`);
  if(!card) return;
  const body = card.querySelector('.wbody');
  const def = WT[w.type];
  if(def.server && !store.remote){
    body.innerHTML = hint('Questo widget ha bisogno del server del container (Docker/Proxmox): da qui la dashboard non puo\' interrogare le app.');
    return;
  }
  const r = WR.get(w.id) || {};
  if(def.load && r.error && r.data == null){
    body.innerHTML = `<div class="werr"><b>Non riesco a leggere i dati.</b> ${esc(r.error)}</div>`;
    const b = document.createElement('button'); b.className = 'wlink'; b.textContent = 'Impostazioni del widget';
    b.addEventListener('click', () => openWidgetEditor(w));
    body.firstChild.appendChild(b);
    return;
  }
  if(def.load && r.data === undefined && def.render !== renderCalendar){ body.innerHTML = '<div class="wload"><i></i><i></i><i></i></div>'; return; }
  try{ def.render(body, w, r); }
  catch(e){ body.innerHTML = `<div class="werr">${esc(e.message)}</div>`; }
}

async function wLoad(w, force){
  const def = WT[w.type];
  if(!def || !def.load || (def.server && !store.remote)) return;
  let r = WR.get(w.id);
  if(!r){ r = {}; WR.set(w.id, r); }
  if(r.busy) return;
  if(!force && r.t && Date.now() - r.t < (def.refresh || 300) * 1000) return;
  r.busy = true;
  try{ r.data = await def.load(w); r.error = null; }
  catch(e){ r.error = e.message || String(e); }
  r.t = Date.now(); r.busy = false;
  paintWidget(w);
}

function tickToday(){
  const d = new Date();
  const t = $('#today-time'), dd = $('#today-date');
  if(t) t.textContent = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  if(dd) dd.textContent = d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
}

/* ============================================================
   Menu, gestione, galleria, editor
   ============================================================ */
function widgetMenu(ev, w){
  const def = WT[w.type];
  const i = state.widgets.indexOf(w);
  const rows = [['head', wName(w)]];
  if(def.fields.length || true) rows.push(['Modifica widget...', () => openWidgetEditor(w)]);
  if(def.expandable) rows.push([w.expanded ? 'Mostra meno' : 'Mostra di più', () => { w.expanded = !w.expanded; save(); renderToday(); }]);
  if(def.load) rows.push(['Aggiorna adesso', () => wLoad(w, true)]);
  rows.push(['sep']);
  if(i > 0) rows.push(['Sposta su', () => moveWidget(w, -1)]);
  if(i < state.widgets.length - 1) rows.push(['Sposta giù', () => moveWidget(w, 1)]);
  rows.push(['Aggiungi widget...', openGallery]);
  rows.push(['Gestisci i widget...', openWidgetManager]);
  rows.push(['sep']);
  rows.push(['Rimuovi widget', () => removeWidget(w), 'danger']);
  showMenu(ev, rows);
}
function moveWidget(w, d){
  const i = state.widgets.indexOf(w), j = i + d;
  if(i < 0 || j < 0 || j >= state.widgets.length) return;
  state.widgets.splice(i, 1); state.widgets.splice(j, 0, w);
  save(); renderToday();
}
function removeWidget(w){
  const i = state.widgets.indexOf(w);
  if(i < 0) return;
  state.widgets.splice(i, 1); WR.delete(w.id);
  save(); renderToday();
  toast(`Widget "${wName(w)}" rimosso`);
}

/* finestra di dialogo dei widget (gestione, galleria, editor): una alla volta */
function dialog(title, bodyHtml, footHtml){
  closeWidgetDialogs();
  const o = document.createElement('div');
  o.className = 'overlay wdlg';
  o.innerHTML = `<div class="modal-box"><div class="modal-head"><h2></h2>
      <button class="icon-btn" data-x aria-label="Chiudi">&#10005;</button></div>
      <div class="modal-body">${bodyHtml}</div>
      ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}</div>`;
  o.querySelector('h2').textContent = title;
  o.addEventListener('pointerdown', e => { if(e.target === o) closeWidgetDialogs(); });
  o.querySelector('[data-x]').addEventListener('click', closeWidgetDialogs);
  document.body.appendChild(o);
  return o;
}
function closeWidgetDialogs(){
  const d = document.querySelector('.wdlg');
  if(!d) return false;
  d.remove();
  return true;
}

function openWidgetManager(){
  const o = dialog('Widget', '<div class="wmgr"></div>',
    '<button class="btn ghost" data-add>Aggiungi widget</button><div class="spacer"></div><button class="btn primary" data-x2>Fine</button>');
  const list = o.querySelector('.wmgr');
  const draw = () => {
    list.innerHTML = '';
    if(!state.widgets.length) list.innerHTML = hint('Ancora nessun widget.');
    state.widgets.forEach((w, i) => {
      if(!WT[w.type]) return;
      const row = document.createElement('div');
      row.className = 'wmgr-row';
      row.innerHTML = `${iconHtml(w)}<div class="col"><div class="t"></div><div class="s"></div></div>
        <button class="icon-btn" data-a="up" aria-label="Sposta su" ${i ? '' : 'disabled'}>&#8593;</button>
        <button class="icon-btn" data-a="down" aria-label="Sposta giù" ${i < state.widgets.length - 1 ? '' : 'disabled'}>&#8595;</button>
        <button class="icon-btn" data-a="edit" aria-label="Modifica">&#9998;</button>
        <button class="icon-btn danger" data-a="del" aria-label="Rimuovi">&#10005;</button>`;
      row.querySelector('.t').textContent = wName(w);
      row.querySelector('.s').textContent = WT[w.type].desc;
      row.addEventListener('click', e => {
        const a = e.target.closest('[data-a]'); if(!a) return;
        if(a.dataset.a === 'up') moveWidget(w, -1);
        if(a.dataset.a === 'down') moveWidget(w, 1);
        if(a.dataset.a === 'del') removeWidget(w);
        if(a.dataset.a === 'edit') return openWidgetEditor(w, { back: openWidgetManager });
        draw();
      });
      list.appendChild(row);
    });
  };
  draw();
  o.querySelector('[data-add]').addEventListener('click', openGallery);
  o.querySelector('[data-x2]').addEventListener('click', closeWidgetDialogs);
}

function openGallery(){
  const sez = [
    ['Essenziali', Object.entries(WT).filter(([, d]) => d.cat === 'base').map(([type, d]) => ({ id: type, type, name: d.name, desc: d.desc }))],
    ['Dal tuo server', Object.entries(WT).filter(([, d]) => d.cat === 'server').map(([type, d]) => ({ id: type, type, name: d.name, desc: d.desc }))],
    ['App self-hosted', GALLERY_INTEG]
  ];
  const html = (store.remote ? '' : hint('Sei senza il server del container: i widget delle ultime due sezioni non possono leggere i dati.')) +
    sez.map(([titolo, voci]) => `<h3 class="wgal-h">${esc(titolo)}</h3><div class="wgal">` + voci.map(v => {
      const def = WT[v.type];
      const off = def.server && !store.remote;
      return `<button class="wgal-item${off ? ' off' : ''}" data-id="${esc(v.id)}">${iconHtml(null, { ...def, lib: v.lib || def.lib })}
        <span class="col"><span class="t">${esc(v.name)}</span><span class="s">${esc(v.desc)}</span></span></button>`;
    }).join('') + '</div>').join('');
  const o = dialog('Aggiungi un widget', html);
  o.querySelector('.modal-box').classList.add('wide');
  o.addEventListener('click', e => {
    const b = e.target.closest('.wgal-item'); if(!b) return;
    const v = sez.flatMap(s => s[1]).find(x => x.id === b.dataset.id);
    addWidget(v);
  });
}
function addWidget(v){
  const def = WT[v.type];
  const w = { id: uid(), type: v.type, expanded: false, opts: { ...(v.preset || {}) }, secret: {} };
  def.fields.forEach(f => { if(f.def !== undefined && w.opts[f.k] === undefined) w.opts[f.k] = f.def; });
  if(def.fields.some(f => f.req)){
    openWidgetEditor(w, { isNew: true });          // prima chiedo i dati che servono
    return;
  }
  state.widgets.push(w);
  save(); closeWidgetDialogs(); renderToday(); renderGrid();
  if(todayOverlay()) openToday();
  toast(`Widget "${wName(w)}" aggiunto`);
}

function openWidgetEditor(w, cfg = {}){
  const def = WT[w.type];
  const apps = allEntries().filter(e => e.item.url && e.item.type !== 'folder').map(e => e.item);
  const campi = [{ k: '_title', label: 'Titolo del widget', type: 'text', ph: wName({ ...w, title: '' }) }, ...def.fields];
  const html = `<form class="wform" autocomplete="off">` + campi.map(f => `<div class="wf-wrap" data-wk="${esc(f.k)}">${fieldHtml(f)}</div>`).join('') + `<datalist id="wf-apps">${apps.map(a => `<option value="${esc(a.url)}">${esc(a.name)}</option>`).join('')}</datalist></form>` +
    (def.server && !store.remote ? hint('Attenzione: senza il server del container questo widget non puo\' leggere i dati.') : '');
  function fieldHtml(f){
    const val = f.k === '_title' ? (w.title || '') : (w.opts[f.k] ?? f.def ?? '');
    const id = 'wf-' + f.k;
    const help = f.help ? `<span class="hint">${esc(f.help)}</span>` : '';
    if(f.type === 'check') return `<label class="check"><input type="checkbox" id="${id}" ${val ? 'checked' : ''}><span>${esc(f.label)}</span></label>${help}`;
    if(f.type === 'apps'){
      const tutte = libraryApps().map(x => x.app).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'it'));
      const scelte = Array.isArray(w.opts[f.k]) ? w.opts[f.k] : [];
      return `<div class="field"><span>${esc(f.label)}</span><div class="wf-apps">` +
        Array.from({ length: f.count || 4 }, (_, i) => `<select id="${id}-${i}"><option value="">—</option>` +
          tutte.map(a => `<option value="${esc(a.id)}" ${scelte[i] === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('') + '</select>').join('') +
        '</div></div>';
    }
    if(f.type === 'google') return googleFieldHtml(w);
    if(f.type === 'geo') return `<div class="field"><button type="button" class="btn ghost" id="${id}">📍 ${esc(f.label)}</button>
      <span class="hint" id="${id}-msg">${w.opts.lat ? 'Posizione salvata: ' + esc(w.opts.place || '') : ''}</span></div>`;
    let input;
    const ph = f.ph ? ` placeholder="${esc(f.ph)}"` : '';
    if(f.type === 'select') input = `<select id="${id}">${f.opts.map(([v, l]) => `<option value="${esc(v)}" ${String(val) === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    else if(f.type === 'textarea') input = `<textarea id="${id}" rows="4"${ph} spellcheck="false">${esc(val)}</textarea>`;
    else if(f.type === 'secret' || f.type === 'secretarea'){
      const s = (w.secret || {})[f.k];
      const ph2 = s ? (s === WKEEP ? 'Salvata sul server: lascia vuoto per non cambiarla' : 'Impostata: lascia vuoto per non cambiarla') : (f.ph || '');
      input = f.type === 'secretarea'
        ? `<textarea id="${id}" rows="3" placeholder="${esc(ph2)}" spellcheck="false"></textarea>`
        : `<input id="${id}" type="password" placeholder="${esc(ph2)}" autocomplete="new-password">`;
      if(s) input += `<button type="button" class="wlink" data-clear="${f.k}">Cancella quella salvata</button>`;
    }
    else if(f.type === 'number') input = `<input id="${id}" type="number" value="${esc(val)}"${ph}>`;
    else input = `<input id="${id}" value="${esc(val)}"${ph} spellcheck="false"${f.type === 'url' ? ' list="wf-apps" inputmode="url"' : ''}>`;
    return `<label class="field"><span>${esc(f.label)}${f.req ? ' *' : ''}</span>${input}${help}</label>`;
  }
  const o = dialog((cfg.isNew ? 'Nuovo widget: ' : '') + wName(w), html,
    `${cfg.isNew ? '' : '<button class="btn danger ghost" data-del>Rimuovi</button>'}<div class="spacer"></div>
     <button class="btn ghost" data-cancel>Annulla</button><button class="btn primary" data-save>${cfg.isNew ? 'Aggiungi' : 'Salva'}</button>`);
  const cleared = new Set();
  const dipendenze = () => campi.forEach(f => {
    if(!f.showIf) return;
    const [k, vals] = f.showIf, src = o.querySelector('#wf-' + k);
    const wrap = o.querySelector(`.wf-wrap[data-wk="${CSS.escape(f.k)}"]`);
    if(src && wrap) wrap.classList.toggle('hidden', !vals.includes(src.value));
  });
  dipendenze();
  o.querySelectorAll('select').forEach(sel => sel.addEventListener('change', dipendenze));
  const gbtn = o.querySelector('[data-glogin]');
  if(gbtn) gbtn.addEventListener('click', () => {
    if(!o.querySelector('#wf-gclient').value.trim()){ toast('Scrivi prima il Client ID di Google'); o.querySelector('#wf-gclient').focus(); return; }
    cfg.afterSave = googleLogin;
    o.querySelector('[data-save]').click();
  });
  const gout = o.querySelector('[data-glogout]');
  if(gout) gout.addEventListener('click', () => { cleared.add('grefresh'); gout.closest('.gstate').innerHTML = 'L\'accesso verra\' scollegato salvando.'; });
  o.querySelectorAll('[data-clear]').forEach(b => b.addEventListener('click', () => {
    cleared.add(b.dataset.clear); b.textContent = 'Verra\' cancellata salvando'; b.disabled = true;
    const inp = o.querySelector('#wf-' + b.dataset.clear); if(inp) inp.placeholder = '';
  }));
  const geo = {};
  const gb = o.querySelector('#wf-_geo');
  if(gb) gb.addEventListener('click', () => {
    const msg = o.querySelector('#wf-_geo-msg');
    if(!navigator.geolocation || !window.isSecureContext){ msg.textContent = 'Il browser concede la posizione solo in https o su localhost: scrivi la citta\'.'; return; }
    msg.textContent = 'Cerco la posizione...';
    navigator.geolocation.getCurrentPosition(p => {
      geo.lat = +p.coords.latitude.toFixed(3); geo.lon = +p.coords.longitude.toFixed(3); geo.place = 'Posizione attuale';
      msg.textContent = 'Posizione trovata: verra\' usata al posto della citta\'.';
    }, e => { msg.textContent = 'Posizione non disponibile: ' + e.message; }, { timeout: 10000 });
  });
  o.querySelector('[data-cancel]').addEventListener('click', () => cfg.back ? cfg.back() : closeWidgetDialogs());
  const del = o.querySelector('[data-del]');
  if(del) del.addEventListener('click', () => { removeWidget(w); cfg.back ? cfg.back() : closeWidgetDialogs(); });
  o.querySelector('[data-save]').addEventListener('click', async () => {
    const next = { ...w.opts }, sec = { ...(w.secret || {}) };
    let manca = null;
    for(const f of campi){
      const el = o.querySelector('#wf-' + f.k);
      if(f.type === 'geo') continue;
      if(f.type === 'google'){
        next.gclient = o.querySelector('#wf-gclient').value.trim();
        const gs = o.querySelector('#wf-gsecret').value.trim();
        if(gs) sec.gsecret = gs;
        if(cleared.has('grefresh')){ sec.grefresh = ''; sec.gemail = ''; }
        continue;
      }
      if(f.type === 'apps'){
        next[f.k] = Array.from({ length: f.count || 4 }, (_, i) => o.querySelector(`#wf-${f.k}-${i}`).value).filter(Boolean);
        continue;
      }
      if(f.k === '_title'){ w.title = el.value.trim(); continue; }
      if(f.type === 'check'){ next[f.k] = el.checked; continue; }
      if(f.type === 'secret' || f.type === 'secretarea'){
        const v = el.value.trim();
        if(v) sec[f.k] = v; else if(cleared.has(f.k)) sec[f.k] = '';
        if(f.req && !sec[f.k]) manca = f;
        continue;
      }
      next[f.k] = f.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value.trim();
      if(f.req && !next[f.k]) manca = f;
    }
    if(manca){ toast(`Manca: ${manca.label}`); o.querySelector('#wf-' + manca.k).focus(); return; }
    if(geo.lat != null) Object.assign(next, geo);
    else if(w.type === 'weather' && next.city !== w.opts.city){ delete next.lat; delete next.lon; delete next.place; }
    w.opts = next; w.secret = sec;
    if(cfg.isNew) state.widgets.push(w);
    WR.delete(w.id); WR.delete('full:' + w.id);
    save();
    if(store.remote) await pushConfig(true);         // il server deve avere le chiavi prima di chiedergli i dati
    cfg.back ? cfg.back() : closeWidgetDialogs();
    renderToday(); renderGrid();
    if(cfg.afterSave){ const fn = cfg.afterSave; cfg.afterSave = null; return fn(w); }
    if(cfg.isNew){ if(todayOverlay()) openToday(); toast(`Widget "${wName(w)}" aggiunto`); }
  });
}

/* ============================================================
   Stato delle app (pallini sulle icone + widget)
   ============================================================ */
/* una sola richiesta alla volta: chi arriva mentre e' in corso aspetta quella */
function loadStatus(force){
  if(!store.remote) return Promise.resolve();
  if(statusBusy) return statusBusy;
  if(!force && Date.now() - statusT < 30000) return Promise.resolve();
  statusBusy = (async () => {
    try{ statusData = await fetchJSON(API + 'status', 20000); statusT = Date.now(); }
    catch(e){ /* al prossimo giro */ }
    statusBusy = false;
    applyStatusDots();
    state.widgets.filter(w => w.type === 'status').forEach(paintWidget);
  })();
  return statusBusy;
}
function statusOf(item){
  if(!statusData) return null;
  if(item.type === 'folder'){
    const s = (item.items || []).map(a => statusData[a.id]).filter(Boolean);
    if(!s.length) return null;
    return s.some(x => !x.ok) ? { ok: false, error: 'un\'app della cartella non risponde' } : { ok: true };
  }
  return statusData[item.id] || null;
}
function applyStatusDots(){
  $$('.sdot').forEach(d => d.remove());
  if(!store.remote || !state.ui.statusDots || !statusData) return;
  $$('#pages .tile[data-id], #folder-grid .tile[data-id], #dock .dock-item[data-id]').forEach(el => {
    const e = findEntry(el.dataset.id); if(!e) return;
    const s = statusOf(e.item); if(!s) return;
    const d = document.createElement('i');
    d.className = 'sdot ' + (s.ok ? 'up' : 'down');
    d.title = s.ok ? `Online${s.ms != null ? ' · ' + s.ms + ' ms' : ''}` : 'Non risponde' + (s.error ? ': ' + s.error : '');
    (el.querySelector('.icon-wrap') || el).appendChild(d);
  });
}

/* ============================================================
   Disegno dei singoli widget
   ============================================================ */

/* ---- statistiche + elenco (tutte le integrazioni, RSS) ---- */
function renderStats(el, w, r, compactList = 2){
  const d = r.data || {};
  const stats = d.stats || [], list = d.list || [];
  const nList = w.expanded ? list.length : (stats.length ? 0 : compactList);
  let h = '';
  if(stats.length) h += `<div class="wstats n${Math.min(stats.length, 4)}">` + stats.slice(0, w.expanded ? 12 : 4).map(s =>
    `<div class="wstat"><b>${esc(s.value)}</b><span>${esc(s.label)}</span></div>`).join('') + '</div>';
  if(list.length && nList) h += '<div class="wlist">' + list.slice(0, nList).map((x, i) => {
    const link = safeUrl(x.link);
    return `<div class="wrow${link ? ' go' : ''}" data-i="${i}">
      ${x.status ? `<i class="dot ${x.status === 'up' ? 'up' : x.status === 'down' ? 'down' : 'warn'}"></i>` : ''}
      <div class="col"><div class="t">${esc(x.title)}</div>${x.sub ? `<div class="s">${esc(x.sub)}</div>` : ''}
      ${x.progress != null ? `<div class="bar"><i style="width:${Math.round(Math.max(0, Math.min(1, x.progress)) * 100)}%"></i></div>` : ''}</div></div>`;
  }).join('') + '</div>';
  if(!w.expanded && list.length > nList && stats.length) h += `<div class="wfoot">${list.length} ${list.length === 1 ? 'elemento' : 'elementi'} · Mostra di più</div>`;
  if(d.note) h += `<div class="wnote">${esc(d.note)}</div>`;
  if(!h) h = hint('Nessun dato');
  if(r.error) h += `<div class="wnote warn">Ultimo aggiornamento non riuscito: ${esc(r.error)}</div>`;
  el.innerHTML = h;
  el.querySelectorAll('.wrow.go').forEach(row => row.addEventListener('click', () => openUrl(list[+row.dataset.i].link)));
  const f = el.querySelector('.wfoot');
  if(f) f.addEventListener('click', () => { w.expanded = true; save(); renderToday(); });
}

/* ---- calendario ---- */
function evDate(e){
  if(!e.allDay) return new Date(e.start);
  const u = new Date(e.start);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
}
function renderCalendar(el, w, r){
  const now = new Date();
  const oggi = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const evs = ((r.data && r.data.events) || []).map(e => ({ ...e, d: evDate(e), fine: e.allDay ? null : new Date(e.end) }))
    .filter(e => e.allDay ? e.d >= oggi || (e.d.getTime() + (e.end - e.start)) > oggi.getTime() : e.fine > now)
    .sort((a, b) => a.d - b.d);
  const COL = ['#bf5af2', '#0a84ff', '#30d158', '#ff9f0a', '#bf5af2', '#64d2ff'];
  let conGiorno = true;                  // nei gruppi Oggi/Domani il giorno e' gia' nel titolo
  const riga = e => `<div class="wev"><i style="background:${COL[e.cal % COL.length]}"></i><div class="col">
      <div class="t">${esc(e.title)}</div>
      <div class="s">${conGiorno && !sameDay(e.d, now) ? esc(dayLabel(e.d)) + ' · ' : ''}${e.allDay ? 'Tutto il giorno' : esc(hhmm(e.d)) + (e.fine && e.fine - e.d > 0 ? '–' + esc(hhmm(e.fine)) : '')}${e.where ? ' · ' + esc(e.where) : ''}</div></div></div>`;
  const nessuno = !(w.secret && w.secret.urls)
    ? `<div class="s">${store.remote ? 'Collega un calendario dalle impostazioni del widget' : 'Nessun calendario collegato'}</div>`
    : (r.error ? `<div class="s warn">${esc(r.error)}</div>` : `<div class="s">${r.data ? 'Nessun impegno in arrivo' : 'Caricamento...'}</div>`);

  // impegni di oggi e di domani, divisi per giorno (un evento di piu' giorni gia' iniziato conta per oggi)
  const domani = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() + 1);
  const giornoDi = e => e.d < oggi ? oggi : new Date(e.d.getFullYear(), e.d.getMonth(), e.d.getDate());
  const diOggi = evs.filter(e => sameDay(giornoDi(e), oggi)), diDomani = evs.filter(e => sameDay(giornoDi(e), domani));
  const gruppi = max => {
    conGiorno = false;
    let out = '', n = 0;
    [['Oggi', diOggi], ['Domani', diDomani]].forEach(([nome, lista]) => {
      if(n >= max) return;
      const vis = lista.slice(0, max - n);
      n += vis.length;
      out += `<div class="wcal-gh">${nome}</div>` + (vis.length ? vis.map(riga).join('') : '<div class="s">Nessun impegno</div>');
      if(lista.length > vis.length) out += `<div class="s">+${lista.length - vis.length} altri</div>`;
    });
    conGiorno = true;
    return out;
  };

  // compatto: oggi e domani; se sono liberi entrambi, i prossimi impegni
  let h = '';
  if(!w.expanded){
    const altri = evs.filter(e => giornoDi(e) > domani);
    h = `<div class="wcal-next">${diOggi.length || diDomani.length ? gruppi(5)
      : evs.length ? '<div class="wcal-gh">Prossimi</div>' + altri.slice(0, 2).map(riga).join('') : nessuno}</div>`;
  }
  else{
    h = `<div class="wcal-top"><div class="wcal-day"><span>${esc(now.toLocaleDateString('it-IT', { weekday: 'long' }))}</span><b>${now.getDate()}</b></div>
      <div class="wcal-next">${evs.length ? '' : nessuno}</div></div>`;
    const y = now.getFullYear(), m = now.getMonth();
    const primo = (new Date(y, m, 1).getDay() + 6) % 7, giorni = new Date(y, m + 1, 0).getDate();
    const conEventi = new Set(evs.filter(e => e.d.getMonth() === m && e.d.getFullYear() === y).map(e => e.d.getDate()));
    let g = `<div class="wcal-month"><div class="wcal-mname">${esc(now.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }))}</div><div class="wcal-grid">` +
      ['L', 'M', 'M', 'G', 'V', 'S', 'D'].map(x => `<span class="h">${x}</span>`).join('') + '<span></span>'.repeat(primo);
    for(let d = 1; d <= giorni; d++) g += `<span class="${d === now.getDate() ? 'on' : ''}${conEventi.has(d) ? ' ev' : ''}">${d}</span>`;
    h += g + '</div></div>';
    if(evs.length){
      const dopo = evs.filter(e => giornoDi(e) > domani).slice(0, 8);
      h += '<div class="wcal-list">' + gruppi(12) + (dopo.length ? '<div class="wcal-gh">Prossimi giorni</div>' + dopo.map(riga).join('') : '') + '</div>';
    }
  }
  el.innerHTML = h;
}

/* ---- meteo ---- */
const WMO = {
  0: ['Sereno', '☀️', '🌙'], 1: ['Poco nuvoloso', '🌤️', '🌙'], 2: ['Parzialmente nuvoloso', '⛅', '☁️'], 3: ['Coperto', '☁️'],
  45: ['Nebbia', '🌫️'], 48: ['Nebbia con brina', '🌫️'], 51: ['Pioviggine leggera', '🌦️'], 53: ['Pioviggine', '🌦️'], 55: ['Pioviggine intensa', '🌧️'],
  56: ['Pioviggine gelata', '🌧️'], 57: ['Pioviggine gelata', '🌧️'], 61: ['Pioggia leggera', '🌦️'], 63: ['Pioggia', '🌧️'], 65: ['Pioggia forte', '🌧️'],
  66: ['Pioggia gelata', '🌧️'], 67: ['Pioggia gelata', '🌧️'], 71: ['Neve leggera', '🌨️'], 73: ['Neve', '🌨️'], 75: ['Neve forte', '❄️'], 77: ['Nevischio', '🌨️'],
  80: ['Rovesci', '🌦️'], 81: ['Rovesci', '🌧️'], 82: ['Rovesci violenti', '⛈️'], 85: ['Rovesci di neve', '🌨️'], 86: ['Rovesci di neve', '❄️'],
  95: ['Temporale', '⛈️'], 96: ['Temporale con grandine', '⛈️'], 99: ['Temporale con grandine', '⛈️']
};
const wmo = (c, day = 1) => { const x = WMO[c] || ['—', '🌡️']; return { t: x[0], i: !day && x[2] ? x[2] : x[1] }; };
const geoCache = new Map();
async function loadWeather(w){
  let geo;
  if(w.opts.lat != null && w.opts.lon != null && w.opts.lat !== '') geo = { lat: w.opts.lat, lon: w.opts.lon, name: w.opts.place || '' };
  else{
    const q = String(w.opts.city || '').trim();
    if(!q) throw new Error('scrivi la citta\' nelle impostazioni del widget');
    geo = geoCache.get(q);
    if(!geo){
      const g = await fetchJSON('https://geocoding-api.open-meteo.com/v1/search?count=1&language=it&format=json&name=' + encodeURIComponent(q));
      if(!g.results || !g.results.length) throw new Error(`citta' "${q}" non trovata`);
      geo = { lat: g.results[0].latitude, lon: g.results[0].longitude, name: g.results[0].name };
      geoCache.set(q, geo);
    }
  }
  const f = w.opts.units === 'f' ? '&temperature_unit=fahrenheit&wind_speed_unit=mph' : '';
  const d = await fetchJSON(`https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}` +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day' +
    '&hourly=temperature_2m,weather_code,is_day,precipitation_probability' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset' +
    '&timezone=auto&forecast_days=6' + f);
  return { geo, d };
}
function renderWeather(el, w, r){
  const { geo, d } = r.data, c = d.current, dl = d.daily;
  const now = wmo(c.weather_code, c.is_day);
  const T = v => Math.round(v) + '°';
  const pioggia = dl.precipitation_probability_max ? dl.precipitation_probability_max[0] : null;
  let h = `<div class="wwx"><div class="wwx-ico">${now.i}</div><div class="col">
      <div class="t">${esc(geo.name || w.opts.city || '')}</div><div class="s">${esc(now.t)}</div>
      ${pioggia != null ? `<div class="s">Pioggia: ${pioggia}%</div>` : ''}</div>
    <div class="wwx-temp"><b>${T(c.temperature_2m)}</b><span>${T(dl.temperature_2m_max[0])} / ${T(dl.temperature_2m_min[0])}</span></div></div>`;
  if(w.expanded){
    const k = d.hourly.time.indexOf(c.time.slice(0, 13) + ':00');
    const start = k < 0 ? 0 : k;
    h += '<div class="wwx-hours">' + d.hourly.time.slice(start, start + 6).map((t, i) => {
      const j = start + i, x = wmo(d.hourly.weather_code[j], d.hourly.is_day[j]);
      return `<div><span>${i ? esc(t.slice(11, 13)) : 'Ora'}</span><em>${x.i}</em><b>${T(d.hourly.temperature_2m[j])}</b></div>`;
    }).join('') + '</div>';
    h += '<div class="wwx-days">' + dl.time.slice(1, 6).map((t, i) => {
      const j = i + 1, x = wmo(dl.weather_code[j]);
      const giorno = new Date(t + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long' });
      const p = dl.precipitation_probability_max && dl.precipitation_probability_max[j];
      return `<div><span>${esc(giorno)}</span><em>${x.i}</em><i>${p ? p + '%' : ''}</i><b>${T(dl.temperature_2m_max[j])}</b><b class="lo">${T(dl.temperature_2m_min[j])}</b></div>`;
    }).join('') + '</div>';
    h += `<div class="wnote">Percepita ${T(c.apparent_temperature)} · Umidita' ${c.relative_humidity_2m}% · Vento ${Math.round(c.wind_speed_10m)} ${w.opts.units === 'f' ? 'mph' : 'km/h'}</div>`;
  }
  el.innerHTML = h;
}

/* ---- app preferite: le sceglie l'utente ---- */
function topAppIds(n){
  const score = a => (a.used || 0) + (a.last ? Math.max(0, 30 - (Date.now() - a.last) / 864e5) : 0);
  return libraryApps().map(x => x.app).sort((a, b) => score(b) - score(a)).slice(0, n).map(a => a.id);
}
function renderFavorites(el, w){
  const top = (Array.isArray(w.opts.apps) ? w.opts.apps : []).map(id => { const e = findEntry(id); return e && e.item; }).filter(Boolean).slice(0, 4);
  if(!top.length){
    el.innerHTML = hint('Scegli le quattro app da tenere qui.') + '<button class="wlink">Scegli le app</button>';
    el.querySelector('.wlink').addEventListener('click', () => openWidgetEditor(w));
    return;
  }
  el.innerHTML = '<div class="wapps"></div>';
  const box = el.firstChild;
  top.forEach(a => {
    const b = document.createElement('button');
    b.className = 'wapp';
    // solo l'icona: il nome resta come suggerimento al passaggio e per i lettori di schermo
    b.innerHTML = '<div class="app-icon"></div>';
    b.title = a.name;
    b.setAttribute('aria-label', a.name);
    paintIcon(b.querySelector('.app-icon'), a);
    b.addEventListener('click', () => activate(a));
    box.appendChild(b);
  });
}

/* ---- note ---- */
let noteTimer;
function renderNotes(el, w){
  el.innerHTML = '<textarea class="wnotes" placeholder="Scrivi una nota..." spellcheck="true"></textarea>';
  const t = el.firstChild;
  t.value = w.opts.text || '';
  const fit = () => { t.style.height = 'auto'; t.style.height = Math.min(420, Math.max(70, t.scrollHeight + 2)) + 'px'; };
  requestAnimationFrame(fit);
  t.addEventListener('input', () => { w.opts.text = t.value; fit(); clearTimeout(noteTimer); noteTimer = setTimeout(save, 600); });
  t.addEventListener('blur', () => { clearTimeout(noteTimer); save(); });
}

/* ---- promemoria ---- */
function renderTodo(el, w){
  const items = w.opts.items || (w.opts.items = []);
  const vis = items.filter(x => !(w.opts.hideDone && x.done));
  const lim = w.expanded ? vis.length : Math.min(vis.length, 5);
  el.innerHTML = '<div class="wtodo"></div><form class="wtodo-add"><input placeholder="Nuovo promemoria" enterkeyhint="done"></form>' +
    (vis.length > lim ? `<div class="wfoot">Altri ${vis.length - lim}</div>` : '');
  const box = el.firstChild;
  vis.slice(0, lim).forEach(x => {
    const row = document.createElement('div');
    row.className = 'wtodo-row' + (x.done ? ' done' : '');
    row.innerHTML = '<button class="tick" aria-label="Completa"></button><span></span><button class="del" aria-label="Elimina">&#10005;</button>';
    row.querySelector('span').textContent = x.t;
    row.querySelector('.tick').addEventListener('click', () => { x.done = !x.done; save(); renderTodo(el, w); });
    row.querySelector('.del').addEventListener('click', () => { items.splice(items.indexOf(x), 1); save(); renderTodo(el, w); });
    box.appendChild(row);
  });
  const f = el.querySelector('form');
  f.addEventListener('submit', e => {
    e.preventDefault();
    const v = f.firstChild.value.trim(); if(!v) return;
    items.push({ id: uid(), t: v, done: false }); save();
    renderTodo(el, w);
    el.querySelector('.wtodo-add input').focus();
  });
  const more = el.querySelector('.wfoot');
  if(more) more.addEventListener('click', () => { w.expanded = true; save(); renderToday(); });
}

/* ---- link ---- */
function renderLinks(el, w){
  const ls = lines(w.opts.links).map(l => {
    const [a, b] = l.includes('|') ? l.split('|') : ['', l];
    const url = normalizeUrl(b.trim());
    let host = '';
    try{ host = new URL(url).hostname; }catch(e){}
    return { name: (a || host || url).trim(), url, host };
  });
  if(!ls.length){ el.innerHTML = hint('Aggiungi i link dalle impostazioni del widget'); return; }
  const n = w.expanded ? ls.length : Math.min(ls.length, 6);
  el.innerHTML = '<div class="wlinks">' + ls.slice(0, n).map((l, i) => {
    const fav = l.host && !isPrivateHost(l.host) ? `<img src="https://icons.duckduckgo.com/ip3/${esc(l.host)}.ico" alt="" onerror="this.remove()">` : '';
    return `<button data-i="${i}" style="--c:${autoColor(l.name)}"><span class="fi">${esc(l.name.slice(0, 1).toUpperCase())}${fav}</span><span class="n">${esc(l.name)}</span></button>`;
  }).join('') + '</div>' + (ls.length > n ? `<div class="wfoot">Altri ${ls.length - n}</div>` : '');
  el.querySelectorAll('.wlinks button').forEach(b => b.addEventListener('click', () => {
    const u = ls[+b.dataset.i].url;
    window.open(u, '_blank', 'noopener,noreferrer');
  }));
  const more = el.querySelector('.wfoot');
  if(more) more.addEventListener('click', () => { w.expanded = true; save(); renderToday(); });
}

/* ---- orologi del mondo ---- */
function renderWorldClock(el, w){
  const zz = lines(w.opts.zones || WT.worldclock.fields[0].def).slice(0, 6).map(l => {
    const [n, z] = l.includes('|') ? l.split('|').map(s => s.trim()) : [l.split('/').pop().replace(/_/g, ' '), l];
    return { n, z };
  });
  const now = new Date();
  const mioOff = -now.getTimezoneOffset();
  el.innerHTML = '<div class="wclocks">' + zz.map(({ n, z }) => {
    let p;
    try{ p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(now).map(x => [x.type, x.value])); }
    catch(e){ return `<div class="wclock"><span class="n">${esc(n)}</span><span class="d warn">fuso?</span></div>`; }
    const h = +p.hour, m = +p.minute;
    const off = Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, h, m) - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours(), now.getUTCMinutes())) / 60000);
    const diff = Math.round((off - mioOff) / 60);
    const notte = h < 6 || h >= 20;
    const ah = (h % 12 + m / 60) * 30, am = m * 6;
    return `<div class="wclock${notte ? ' night' : ''}"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="47"/>
      ${Array.from({ length: 12 }, (_, i) => `<line x1="50" y1="8" x2="50" y2="${i % 3 ? 12 : 15}" transform="rotate(${i * 30} 50 50)"/>`).join('')}
      <line class="hh" x1="50" y1="50" x2="50" y2="27" transform="rotate(${ah} 50 50)"/>
      <line class="mm" x1="50" y1="50" x2="50" y2="15" transform="rotate(${am} 50 50)"/><circle class="c" cx="50" cy="50" r="3"/></svg>
      <span class="n">${esc(n)}</span><span class="d">${diff === 0 ? 'Stessa ora' : (diff > 0 ? '+' : '') + diff + ' h'}</span></div>`;
  }).join('') + '</div>';
}

/* ---- conto alla rovescia ---- */
function renderCountdown(el, w){
  const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
  const ev = lines(w.opts.events).map(l => {
    const [n, d] = l.split('|').map(s => s.trim());
    const t = new Date((d || '') + 'T00:00');
    return { n, t, g: Math.round((t - oggi) / 864e5) };
  }).filter(e => !isNaN(e.t)).sort((a, b) => (a.g < 0) - (b.g < 0) || Math.abs(a.g) - Math.abs(b.g));
  if(!ev.length){ el.innerHTML = hint('Aggiungi le date nel formato Nome | AAAA-MM-GG'); return; }
  el.innerHTML = '<div class="wcount">' + ev.slice(0, 6).map(e => `<div><b>${e.g === 0 ? 'Oggi' : Math.abs(e.g)}</b>
    <span class="col"><span class="t">${esc(e.n)}</span><span class="s">${e.g === 0 ? '' : e.g > 0 ? (e.g === 1 ? 'giorno' : 'giorni') + ' · ' : (e.g === -1 ? 'giorno fa' : 'giorni fa') + ' · '}${esc(e.t.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }))}</span></span></div>`).join('') + '</div>';
}

/* ---- foto ---- */
const photoTimers = new Map();
function renderPhotos(el, w){
  const urls = lines(w.opts.urls).map(safeUrl).filter(Boolean);
  if(!urls.length){ el.innerHTML = hint('Aggiungi gli indirizzi delle immagini'); return; }
  if((w.opts.mode || 'grid') === 'grid'){
    el.innerHTML = '<div class="wthumbs">' + urls.slice(0, 8).map((u, i) =>
      `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer"><img src="${esc(u)}" alt="" loading="lazy"></a>`).join('') + '</div>';
    return;
  }
  const hgt = Math.max(80, +w.opts.height || 170);
  el.innerHTML = `<div class="wphoto" style="height:${hgt}px"><img alt=""><img alt=""></div>`;
  const [a, b] = el.querySelectorAll('img');
  let i = Math.floor(Math.random() * urls.length), front = a;
  a.src = urls[i]; a.classList.add('on');
  clearInterval(photoTimers.get(w.id));
  if(urls.length < 2) return;
  photoTimers.set(w.id, setInterval(() => {
    if(!document.body.contains(el) || document.hidden) return;
    i = (i + 1) % urls.length;
    const back = front === a ? b : a;
    back.onload = () => { back.classList.add('on'); front.classList.remove('on'); front = back; };
    back.src = urls[i];
  }, Math.max(5, +w.opts.every || 20) * 1000));
}

/* ---- criptovalute ---- */
async function loadCrypto(w){
  const ids = String(w.opts.coins || 'bitcoin').split(',').map(s => s.trim().toLowerCase()).filter(Boolean).slice(0, 8);
  const cur = w.opts.currency || 'eur';
  return fetchJSON(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=${encodeURIComponent(cur)}&ids=${encodeURIComponent(ids.join(','))}&sparkline=true&price_change_percentage=24h`);
}
function spark(arr){
  if(!arr || arr.length < 2) return '';
  const mn = Math.min(...arr), mx = Math.max(...arr), W = 90, Hh = 28;
  const pts = arr.filter((_, i) => i % 3 === 0).map((v, i, a) => `${(i / (a.length - 1) * W).toFixed(1)},${(Hh - (v - mn) / (mx - mn || 1) * Hh).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none"><polyline points="${pts}"/></svg>`;
}
function renderCrypto(el, w, r){
  const cur = (w.opts.currency || 'eur').toUpperCase();
  const list = r.data || [];
  if(!list.length){ el.innerHTML = hint('Nessuna moneta trovata: controlla gli id (es. bitcoin, ethereum, solana)'); return; }
  el.innerHTML = '<div class="wcrypto">' + list.map(c => {
    const ch = c.price_change_percentage_24h || 0;
    const p = c.current_price < 1 ? c.current_price.toLocaleString('it-IT', { maximumSignificantDigits: 4 })
      : c.current_price.toLocaleString('it-IT', { style: 'currency', currency: cur, maximumFractionDigits: c.current_price < 100 ? 2 : 0 });
    return `<div class="${ch >= 0 ? 'up' : 'down'}"><img src="${esc(safeUrl(c.image))}" alt=""><span class="col"><span class="t">${esc(c.name)}</span>
      <span class="s">${esc(String(c.symbol).toUpperCase())}</span></span>${w.expanded ? spark(c.sparkline_in_7d && c.sparkline_in_7d.price) : ''}
      <span class="v"><b>${esc(p)}</b><em>${ch >= 0 ? '+' : ''}${ch.toFixed(2).replace('.', ',')}%</em></span></div>`;
  }).join('') + '</div>' + (w.expanded ? '<div class="wnote">Andamento degli ultimi 7 giorni</div>' : '');
}

/* ---- stato dei servizi ---- */
function renderStatus(el, w){
  if(!statusData){ el.innerHTML = '<div class="wload"><i></i><i></i><i></i></div>'; return; }
  const righe = Object.entries(statusData).map(([id, s]) => {
    const e = findEntry(id);
    return e ? { id, name: e.item.name, item: e.item, ...s } : null;
  }).filter(Boolean);
  const visti = new Set(), uniche = righe.filter(x => !visti.has(x.name) && visti.add(x.name));
  const giu = uniche.filter(x => !x.ok);
  let h = `<div class="wstatus-top ${giu.length ? 'bad' : 'good'}"><b>${giu.length ? giu.length + ' ' + (giu.length === 1 ? 'servizio non risponde' : 'servizi non rispondono') : 'Tutto funziona'}</b>
    <span>${uniche.length - giu.length} di ${uniche.length} online</span></div>`;
  const mostra = w.expanded ? giu.concat(uniche.filter(x => x.ok)) : giu.slice(0, 4);
  if(mostra.length) h += '<div class="wlist">' + mostra.map(x => `<div class="wrow go" data-id="${esc(x.id)}"><i class="dot ${x.ok ? 'up' : 'down'}"></i>
    <div class="col"><div class="t">${esc(x.name)}</div><div class="s">${x.ok ? x.ms + ' ms' + (x.code ? ' · HTTP ' + x.code : '') : esc(x.error || 'errore ' + x.code)}</div></div></div>`).join('') + '</div>';
  el.innerHTML = h;
  el.querySelectorAll('.wrow').forEach(row => row.addEventListener('click', () => { const e = findEntry(row.dataset.id); if(e) activate(e.item); }));
}

/* ---- risorse del server: anelli come il widget Batterie di iOS ---- */
function ring(v, label, sub, col){
  const p = Math.max(0, Math.min(100, v || 0)), C = 2 * Math.PI * 26;
  const c = col || (p > 90 ? '#ff453a' : p > 75 ? '#ff9f0a' : '#30d158');
  return `<div class="wring"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="26" class="bg"/>
    <circle cx="32" cy="32" r="26" class="fg" style="stroke:${c};stroke-dasharray:${(p / 100 * C).toFixed(1)} ${C.toFixed(1)}"/></svg>
    <b>${v == null ? '–' : Math.round(v) + (label === 'Temp.' ? '°' : '%')}</b><span>${esc(label)}</span>${sub ? `<em>${esc(sub)}</em>` : ''}</div>`;
}
function durata(s){
  const g = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return g ? `${g} g ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}
function renderSystem(el, w, r){
  const s = r.data;
  const disco = s.disks && s.disks[0];
  let h = '<div class="wrings">' + ring(s.cpu, 'CPU') + ring(s.mem.total ? s.mem.used / s.mem.total * 100 : null, 'RAM') +
    (disco ? ring(disco.used / disco.total * 100, 'Disco') : '') +
    (s.temp != null ? ring(s.temp, 'Temp.', '', s.temp > 80 ? '#ff453a' : s.temp > 65 ? '#ff9f0a' : '#64d2ff') : '') + '</div>';
  if(w.expanded){
    h += `<div class="wlist">
      <div class="wrow"><div class="col"><div class="t">RAM</div><div class="s">${esc(s.fmt.mem)}</div></div></div>
      ${(s.disks || []).map((d, i) => `<div class="wrow"><div class="col"><div class="t">Disco · ${esc(d.name)}</div><div class="s">${esc(s.fmt.disks[i])}</div>
        <div class="bar"><i style="width:${Math.round(d.used / d.total * 100)}%"></i></div></div></div>`).join('')}
      <div class="wrow"><div class="col"><div class="t">Carico medio</div><div class="s">${s.load.map(x => x.toFixed(2).replace('.', ',')).join(' · ')} su ${s.cores} core</div></div></div>
      <div class="wrow"><div class="col"><div class="t">Acceso da</div><div class="s">${esc(durata(s.uptime))} · ${esc(s.host)}</div></div></div></div>`;
  }
  el.innerHTML = h;
}

/* ============================================================
   Pagine "Calendario" e "Notizie"
   Stanno dopo le pagine delle app e mostrano, a tutto schermo, i dati
   del primo widget Calendario e del primo widget Notizie (RSS) della
   colonna, chiesti al server nella versione estesa (?full=1).
   ============================================================ */
/* le pagine dopo le app: quali mostrare (pageCal/pageMail/pageRss) e in che ordine (pageOrder) */
const PAGE_KINDS = [['calendar', 'pageCal', 'Calendario', '📅'], ['mail', 'pageMail', 'Mail', '✉️'], ['rss', 'pageRss', 'Notizie', '📰']];
function pageOrder(){
  const tutte = PAGE_KINDS.map(p => p[0]);
  const o = (Array.isArray(state.ui.pageOrder) ? state.ui.pageOrder : []).filter(k => tutte.includes(k));
  return [...new Set(o.concat(tutte))];
}
const extraPages = () => pageOrder().filter(k => state.ui[PAGE_KINDS.find(p => p[0] === k)[1]]);
/* impostazioni: elenco con spunta e frecce su/giu' */
function renderPagesSetting(){
  const box = $('#s-pages');
  if(!box) return;
  const ord = pageOrder();
  box.innerHTML = ord.map((k, i) => {
    const [, flag, nome, ico] = PAGE_KINDS.find(p => p[0] === k);
    return `<div class="pg-row${state.ui[flag] ? '' : ' off'}" data-k="${k}">
      <label class="check"><input type="checkbox" ${state.ui[flag] ? 'checked' : ''}><span><i>${ico}</i>${nome}</span></label>
      <button type="button" class="pg-mv" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Sposta ${nome} prima">&#8593;</button>
      <button type="button" class="pg-mv" data-d="1" ${i === ord.length - 1 ? 'disabled' : ''} aria-label="Sposta ${nome} dopo">&#8595;</button></div>`;
  }).join('');
  const applica = () => { save(); renderGrid(); renderPagesSetting(); };
  box.querySelectorAll('.pg-row').forEach(row => {
    const k = row.dataset.k, flag = PAGE_KINDS.find(p => p[0] === k)[1];
    row.querySelector('input').addEventListener('change', e => { state.ui[flag] = e.target.checked; applica(); });
    row.querySelectorAll('.pg-mv').forEach(b => b.addEventListener('click', () => {
      const o = pageOrder(), i = o.indexOf(k), j = i + Number(b.dataset.d);
      if(j < 0 || j >= o.length) return;
      [o[i], o[j]] = [o[j], o[i]];
      state.ui.pageOrder = o;
      applica();
      const btn = $('#s-pages').querySelector(`.pg-row[data-k="${k}"] .pg-mv[data-d="${b.dataset.d}"]`);
      if(btn && !btn.disabled) btn.focus();
    }));
  });
}
const pageWidget = kind => state.widgets.find(w => w.type === kind);
let calOffset = 0, calPick = null;            // mese mostrato (0 = corrente), giorno scelto

function appendExtraPages(wrap){
  extraPages().forEach(kind => {
    const pg = document.createElement('div');
    pg.className = 'page wpage';
    pg.dataset.kind = kind;
    pg.innerHTML = '<div class="wpage-in"></div>';
    wrap.appendChild(pg);
    paintPage(kind);
  });
}
async function pLoad(kind, force){
  if(kind === 'mail') return mailLoadAll(force);
  const w = pageWidget(kind);
  if(!w || !store.remote) return;
  if(kind === 'calendar' && !(w.secret && w.secret.urls)) return;
  const key = 'full:' + w.id;
  let r = WR.get(key);
  if(!r){ r = {}; WR.set(key, r); }
  if(r.busy) return;
  if(!force && r.t && Date.now() - r.t < (kind === 'rss' ? 900 : 600) * 1000) return;
  r.busy = true;
  try{
    const res = await fetch(API + 'widget/' + encodeURIComponent(w.id) + '?full=1', { cache: 'no-store' });
    const j = await res.json();
    if(!j.ok) throw new Error(j.error || 'errore');
    r.data = j.data; r.error = null;
  }catch(e){ r.error = e.message || String(e); }
  r.t = Date.now(); r.busy = false;
  paintPage(kind);
}
function paintPage(kind){
  const pg = document.querySelector(`.wpage[data-kind="${kind}"] .wpage-in`);
  if(!pg) return;
  // le pagine con intestazione fissa scorrono dentro .wp-body
  const scroller = () => pg.querySelector('.wp-body') || pg;
  const scroll = scroller().scrollTop;
  if(kind === 'mail'){ renderMailPage(pg); scroller().scrollTop = scroll; return; }
  const w = pageWidget(kind);
  const r = w ? (WR.get('full:' + w.id) || {}) : {};
  if(w && !r.t && !r.busy) setTimeout(() => pLoad(kind), 0);
  if(kind === 'calendar') renderCalPage(pg, w, r);
  else renderNewsPage(pg, w, r);
  scroller().scrollTop = scroll;
}
function pageHead(title, sub, w, extra = ''){
  return `<div class="wp-head"><div class="wp-title"><h2>${esc(title)}</h2>${sub ? `<span>${sub}</span>` : ''}</div>
    <div class="wp-tools">${extra}${w ? '<button class="wp-btn" data-act="reload" title="Aggiorna" aria-label="Aggiorna">&#8635;</button><button class="wp-btn" data-act="edit" title="Impostazioni" aria-label="Impostazioni">&#9881;</button>' : ''}</div></div>`;
}
function pageCta(kind, msg){
  return `<div class="wp-cta"><span>${esc(msg)}</span><button class="wp-btn big" data-act="add-${kind}">${kind === 'calendar' ? 'Collega un calendario' : 'Aggiungi i feed RSS'}</button></div>`;
}
function bindPage(el, kind, w){
  el.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const a = b.dataset.act;
    if(a === 'reload') pLoad(kind, true);
    if(a === 'edit' && w) openWidgetEditor(w);
    if(a.startsWith('add-')){
      if(w) return openWidgetEditor(w);
      const nw = { id: uid(), type: kind, expanded: false, opts: {}, secret: {} };
      WT[kind].fields.forEach(f => { if(f.def !== undefined) nw.opts[f.k] = f.def; });
      openWidgetEditor(nw, { isNew: true });
    }
    if(a === 'prev'){ calOffset--; calPick = null; paintPage('calendar'); }
    if(a === 'next'){ calOffset++; calPick = null; paintPage('calendar'); }
    if(a === 'today'){ calOffset = 0; calPick = null; paintPage('calendar'); }
  }));
}

/* ---- calendario a mese intero + prossimi eventi ---- */
function renderCalPage(el, w, r){
  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth() + calOffset, 1);
  const y = base.getFullYear(), m = base.getMonth();
  const COL = ['#bf5af2', '#0a84ff', '#30d158', '#ff9f0a', '#ff375f', '#64d2ff'];
  const evs = ((r.data && r.data.events) || []).map(e => {
    const d = evDate(e);
    const fine = e.allDay ? new Date(d.getTime() + Math.max(864e5, e.end - e.start) - 1) : new Date(e.end);
    return { ...e, d, fine, col: COL[(e.cal || 0) % COL.length] };
  });
  // eventi per giorno (anche quelli che durano piu' giorni)
  const perGiorno = new Map();
  const k = d => d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
  evs.forEach(e => {
    const g = new Date(e.d.getFullYear(), e.d.getMonth(), e.d.getDate());
    for(let i = 0; i < 40 && g <= e.fine; i++){
      if(!perGiorno.has(k(g))) perGiorno.set(k(g), []);
      perGiorno.get(k(g)).push(e);
      g.setDate(g.getDate() + 1);
    }
  });

  let stato = '';
  if(!w) stato = pageCta('calendar', 'Per vedere gli impegni serve un widget Calendario con un indirizzo iCal (Google, iCloud, Outlook, Nextcloud).');
  else if(!store.remote) stato = '<div class="wp-note">Gli impegni arrivano dal server del container: qui c\'e\' solo il calendario.</div>';
  else if(!(w.secret && w.secret.urls)) stato = pageCta('calendar', 'Nessun calendario collegato.');
  else if(r.error) stato = `<div class="wp-note warn">Non riesco a leggere il calendario: ${esc(r.error)}</div>`;

  const titolo = base.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  const nav = `<div class="wp-nav"><button class="wp-btn" data-act="prev" aria-label="Mese precedente">&#8249;</button>
    <button class="wp-btn txt" data-act="today">Oggi</button><button class="wp-btn" data-act="next" aria-label="Mese successivo">&#8250;</button></div>`;

  // griglia del mese, dal lunedi'
  const primo = (base.getDay() + 6) % 7;
  const start = new Date(y, m, 1 - primo);
  const settimane = Math.ceil((primo + new Date(y, m + 1, 0).getDate()) / 7);
  let g = '<div class="wp-month"><div class="wp-dow">' + ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'].map(x => `<span>${x}</span>`).join('') + '</div>';
  g += `<div class="wp-days" style="grid-template-rows:repeat(${settimane}, minmax(0, 1fr))">`;
  for(let i = 0; i < settimane * 7; i++){
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const lista = perGiorno.get(k(d)) || [];
    const cls = ['wp-day', d.getMonth() !== m ? 'out' : '', sameDay(d, now) ? 'today' : '', calPick && sameDay(d, calPick) ? 'pick' : '', (d.getDay() + 6) % 7 > 4 ? 'we' : ''].filter(Boolean).join(' ');
    g += `<button class="${cls}" data-day="${d.getFullYear()}-${d.getMonth()}-${d.getDate()}"><b>${d.getDate()}</b>` +
      lista.slice(0, 3).map(e => `<i style="--c:${e.col}" class="${e.allDay ? 'all' : ''}">${e.allDay ? '' : esc(hhmm(e.d)) + ' '}${esc(e.title)}</i>`).join('') +
      (lista.length > 3 ? `<em>+${lista.length - 3}</em>` : '') + (lista.length ? `<u>${lista.slice(0, 4).map(e => `<s style="background:${e.col}"></s>`).join('')}</u>` : '') + '</button>';
  }
  g += '</div></div>';

  // colonna degli eventi: il giorno scelto, oppure i prossimi
  const oggi0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let elenco, titoloElenco;
  if(calPick){
    elenco = perGiorno.get(k(calPick)) || [];
    titoloElenco = calPick.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  }else{
    elenco = evs.filter(e => e.fine >= (e.allDay ? oggi0 : now)).sort((a, b) => a.d - b.d).slice(0, 40);
    titoloElenco = 'Prossimi eventi';
  }
  let lst = `<aside class="wp-up"><h3>${esc(titoloElenco)}${calPick ? '<button class="wp-link" data-act="today">Tutti i prossimi</button>' : ''}</h3>`;
  if(!elenco.length) lst += `<div class="wp-note">${r.data ? (calPick ? 'Nessun impegno in questo giorno' : 'Nessun impegno in arrivo') : (r.error ? 'Non riesco a leggere il calendario: vedi il messaggio in alto.' : w && store.remote && w.secret && w.secret.urls ? 'Caricamento...' : 'Collega un calendario per vedere qui i tuoi impegni.')}</div>`;
  let ultimo = '';
  elenco.forEach(e => {
    const giorno = calPick ? '' : dayLabel(e.d < oggi0 ? oggi0 : e.d);
    if(giorno && giorno !== ultimo){ lst += `<div class="wp-dayhead">${esc(giorno)}</div>`; ultimo = giorno; }
    lst += `<div class="wp-ev" style="--c:${e.col}"><i></i><div class="col"><div class="t">${esc(e.title)}</div>
      <div class="s">${e.allDay ? 'Tutto il giorno' : esc(hhmm(e.d)) + (e.fine - e.d > 0 ? ' – ' + esc(hhmm(e.fine)) : '')}${e.where ? ' · ' + esc(e.where) : ''}</div></div></div>`;
  });
  lst += '</aside>';

  el.innerHTML = pageHead('Calendario', esc(titolo), w, nav) + stato + `<div class="wp-cal">${g}${lst}</div>`;
  bindPage(el, 'calendar', w);
  el.querySelectorAll('.wp-day').forEach(b => b.addEventListener('click', () => {
    const [yy, mm, dd] = b.dataset.day.split('-').map(Number);
    const d = new Date(yy, mm, dd);
    calPick = calPick && sameDay(calPick, d) ? null : d;
    paintPage('calendar');
  }));
}


/* ---- Mail: card nella colonna e pagina con tutte le caselle ---- */
const MAIL_COL = ['#0a84ff', '#ff9f0a', '#30d158', '#bf5af2', '#ff375f', '#64d2ff', '#ffd60a'];
const mailWidgets = () => state.widgets.filter(w => w.type === 'mail');
const mailColor = w => MAIL_COL[Math.max(0, mailWidgets().indexOf(w)) % MAIL_COL.length];
/* colore stabile per mittente (l'avatar con l'iniziale) */
function tint(s){
  let h = 0;
  for(const c of String(s || '')) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return `hsl(${h % 360} 55% 46%)`;
}
const initial = s => (String(s || '?').replace(/^[^\p{L}\p{N}]+/u, '')[0] || '?').toUpperCase();
function mailTime(t){
  if(!t) return '';
  const d = new Date(t), oggi = new Date();
  if(sameDay(d, oggi)) return hhmm(d);
  if(sameDay(d, new Date(Date.now() - 864e5))) return 'Ieri';
  if(Date.now() - t < 6 * 864e5) return d.toLocaleDateString('it-IT', { weekday: 'short' });
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}

function renderMail(el, w, r){
  const d = r.data;
  if(!d){ el.innerHTML = hint('Caricamento...'); return; }
  const n = Math.max(1, Math.min(15, +w.opts.limit || 5));
  const lst = d.mails.slice(0, w.expanded ? n * 2 : n);
  el.innerHTML = `<div class="wm-top"><b>${d.unseen}</b><span>${d.unseen === 1 ? 'non letta' : 'non lette'}</span><em>${esc(d.email)}</em></div>` +
    (lst.length ? '<div class="wm-list">' + lst.map(m => `<a class="wm-row${m.unread ? ' unread' : ''}" ${safeUrl(m.link) ? `href="${esc(m.link)}" target="_blank" rel="noopener noreferrer"` : ''}>
      <div class="wm-l1"><b>${esc(m.from)}</b><time>${esc(mailTime(m.time))}</time></div>
      <div class="wm-l2">${esc(m.subject)}</div>${w.expanded && m.preview ? `<div class="wm-l3">${esc(m.preview)}</div>` : ''}</a>`).join('') + '</div>'
      : hint('Nessuna mail in questa cartella'));
}

let mailAcct = '';                       // casella scelta nella pagina ('' = tutte)
async function mailLoadAll(force){
  if(!store.remote) return;
  await Promise.all(mailWidgets().map(async w => {
    const key = 'full:' + w.id;
    let r = WR.get(key);
    if(!r){ r = {}; WR.set(key, r); }
    if(r.busy || (!force && r.t && Date.now() - r.t < 180e3)) return;
    r.busy = true;
    if(force) paintPage('mail');
    try{
      const res = await fetch(API + 'widget/' + encodeURIComponent(w.id) + '?full=1', { cache: 'no-store' });
      const j = await res.json();
      if(!j.ok) throw new Error(j.error || 'errore');
      r.data = j.data; r.error = null;
      // la card nella colonna puo' usare gli stessi dati
      const c = WR.get(w.id);
      if(!c || !c.data){ WR.set(w.id, { data: j.data, t: Date.now() }); paintWidget(w); }
    }catch(e){ r.error = e.message || String(e); }
    r.t = Date.now(); r.busy = false;
  }));
  paintPage('mail');
}

function renderMailPage(el){
  const ws = mailWidgets();
  if(!ws.some(w => w.id === mailAcct)) mailAcct = '';
  const rs = ws.map(w => ({ w, r: WR.get('full:' + w.id) || {} }));
  if(ws.length && store.remote && rs.some(x => !x.r.t && !x.r.busy)) setTimeout(() => mailLoadAll(), 0);
  const busy = rs.some(x => x.r.busy);
  const unreadOnly = !!state.ui.mailUnread;
  const multi = ws.length > 1;

  // tutte le mail delle caselle scelte, dalla piu' recente
  let mails = [];
  rs.forEach(({ w, r }) => {
    if(mailAcct && w.id !== mailAcct) return;
    ((r.data && r.data.mails) || []).forEach(m => mails.push({ ...m, w }));
  });
  mails.sort((a, b) => b.time - a.time);
  const totUnread = rs.reduce((n, x) => n + ((x.r.data && x.r.data.unseen) || 0), 0);
  if(unreadOnly) mails = mails.filter(m => m.unread);

  const sel = mailAcct ? rs.find(x => x.w.id === mailAcct) : null;
  const sub = ws.length ? (totUnread ? `${totUnread} non ${totUnread === 1 ? 'letta' : 'lette'}` : 'Tutto letto') +
    (rs.some(x => x.r.t) ? ' · aggiornato alle ' + esc(hhmm(new Date(Math.max(...rs.map(x => x.r.t || 0))))) : '') : '';
  const seg = ws.length ? `<div class="wp-seg txt" role="tablist" aria-label="Filtro">
      <button class="${unreadOnly ? '' : 'on'}" data-unread="0"><span>Tutte</span></button>
      <button class="${unreadOnly ? 'on' : ''}" data-unread="1"><span>Non lette</span></button></div>` : '';
  const tools = `${seg}${ws.length ? `<button class="wp-btn${busy ? ' spin' : ''}" data-act="mreload" title="Aggiorna" aria-label="Aggiorna">&#8635;</button>` : ''}
      <button class="wp-btn" data-act="madd" title="Aggiungi una casella" aria-label="Aggiungi una casella">+</button>
      ${ws.length ? `<button class="wp-btn" data-act="medit" title="Impostazioni della casella" aria-label="Impostazioni">&#9881;</button>` : ''}`;
  let top = `<div class="wp-head"><div class="wp-title"><h2>Mail</h2>${sub ? `<span>${sub}</span>` : ''}</div><div class="wp-tools">${tools}</div></div>`;

  // caselle: barra laterale sugli schermi larghi, schede in alto sul telefono
  let side = '';
  if(multi){
    side = '<nav class="ml-accts">' + [{ id: '', name: 'Tutte le caselle', n: totUnread, col: '#8e8e93' }].concat(rs.map(({ w, r }) => ({
      id: w.id, name: wName(w) === 'Mail' ? ((r.data && r.data.email) || w.opts.username || 'Casella') : wName(w),
      n: (r.data && r.data.unseen) || 0, col: mailColor(w), err: r.error && !r.data
    }))).map(a => `<button class="${a.id === mailAcct ? 'on' : ''}" data-acct="${esc(a.id)}" style="--c:${a.col}"><i></i><span>${esc(a.name)}</span>${a.err ? '<em class="err" title="Errore">!</em>' : a.n ? `<em>${a.n}</em>` : ''}</button>`).join('') + '</nav>';
  }

  // avvisi
  let note = '';
  if(!store.remote) note = '<div class="wp-note">La posta arriva dal server del container.</div>';
  else if(!ws.length) note = `<div class="wp-cta"><span>Collega una o piu' caselle (Gmail, Outlook, iCloud, il tuo server...): la dashboard le legge in sola lettura.</span><button class="wp-btn big" data-act="madd">Aggiungi una casella</button></div>`;
  rs.forEach(({ w, r }) => {
    if(r.error && (!mailAcct || w.id === mailAcct))
      note += `<div class="wp-note warn"><b>${esc(wName(w) === 'Mail' ? (w.opts.username || 'Casella') : wName(w))}:</b> ${esc(r.error)} <button class="wp-link" data-fix="${esc(w.id)}">Impostazioni</button></div>`;
  });

  let body = '';
  if(ws.length && store.remote){
    if(!mails.length){
      const loading = rs.some(x => !x.r.t || x.r.busy) && !rs.some(x => x.r.data);
      body = loading ? '<div class="wload"><i></i><i></i><i></i></div>'
        : `<div class="ml-empty"><b>${unreadOnly ? 'Nessuna mail da leggere' : 'Nessuna mail'}</b><span>${unreadOnly ? 'Hai letto tutto.' : ''}</span></div>`;
    }else{
      let gruppo = '';
      body = '<div class="ml-list">';
      mails.forEach(m => {
        const g = timeBucket(m.time);
        if(g !== gruppo){ body += `${gruppo ? '</div>' : ''}<h3 class="nl-h">${esc(g)}</h3><div class="nl-box">`; gruppo = g; }
        const l = safeUrl(m.link);
        body += `<a class="ml-row${m.unread ? ' unread' : ''}" ${l ? `href="${esc(l)}" target="_blank" rel="noopener noreferrer"` : ''} title="${esc(m.email)}">
          <span class="ml-dot"></span>
          <span class="ml-av" style="background:${tint(m.email || m.from)}">${esc(initial(m.from))}</span>
          <div class="ml-tx"><div class="ml-l1"><b>${esc(m.from)}</b>${m.flagged ? '<i class="ml-flag" title="Contrassegnata">⚑</i>' : ''}${m.attach ? '<i class="ml-att" title="Allegati">📎</i>' : ''}<time>${esc(mailTime(m.time))}</time></div>
            <div class="ml-l2">${esc(m.subject)}</div>${m.preview ? `<div class="ml-l3">${esc(m.preview)}</div>` : ''}
            ${multi && !mailAcct ? `<span class="ml-acct" style="--c:${mailColor(m.w)}">${esc(wName(m.w) === 'Mail' ? m.w.opts.username : wName(m.w))}</span>` : ''}</div></a>`;
      });
      body += (gruppo ? '</div>' : '') + '</div>';
    }
  }

  el.classList.add('split');
  el.innerHTML = `<div class="wp-top">${top}${multi ? side.replace('ml-accts', 'ml-accts chips') : ''}${note}</div>
    <div class="wp-body"><div class="ml-wrap${multi ? ' with-side' : ''}">${multi ? side : ''}<div class="ml-main">${body}</div></div></div>`;

  // eventi
  el.querySelectorAll('[data-unread]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation(); state.ui.mailUnread = b.dataset.unread === '1'; save(); paintPage('mail');
  }));
  el.querySelectorAll('[data-acct]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation(); mailAcct = b.dataset.acct; const sc = el.querySelector('.wp-body'); paintPage('mail'); if(sc) el.querySelector('.wp-body').scrollTop = 0;
  }));
  el.querySelectorAll('[data-fix]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation(); const w = ws.find(x => x.id === b.dataset.fix); if(w) openWidgetEditor(w);
  }));
  el.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const a = b.dataset.act;
    if(a === 'mreload') mailLoadAll(true);
    if(a === 'madd'){
      const nw = { id: uid(), type: 'mail', expanded: false, opts: {}, secret: {} };
      WT.mail.fields.forEach(f => { if(f.def !== undefined) nw.opts[f.k] = f.def; });
      if(ws.length) nw.opts.inColumn = false;          // dalla seconda casella in poi: solo nella pagina
      openWidgetEditor(nw, { isNew: true });
    }
    if(a === 'medit'){
      if(sel) return openWidgetEditor(sel.w);
      if(ws.length === 1) return openWidgetEditor(ws[0]);
      showMenu({ clientX: b.getBoundingClientRect().left, clientY: b.getBoundingClientRect().bottom + 6 },
        [['head', 'Impostazioni della casella']].concat(ws.map(w => [wName(w) === 'Mail' ? (w.opts.username || 'Casella') : wName(w), () => openWidgetEditor(w)])));
    }
  }));
  el.querySelector('.wp-title h2').addEventListener('click', () => { const sc = el.querySelector('.wp-body'); if(sc) sc.scrollTo({ top: 0, behavior: 'smooth' }); });
}


/* ============================================================
   "Accedi con Google" (caselle Gmail)
   Con la dashboard in https (o aperta da localhost) Google rimanda
   direttamente qui. Con http://IP-di-casa Google non lo permette: allora
   il ritorno va a http://localhost (pagina che non si apre: e' normale)
   e basta incollare qui l'indirizzo di quella pagina.
   ============================================================ */
const googleAuto = () => location.protocol === 'https:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const googleCallback = () => new URL(API + 'oauth/google/callback', location.href).href;
function googleFieldHtml(w){
  const s = w.secret || {};
  const altro = mailWidgets().find(x => x !== w && x.opts.gclient);
  const gclient = w.opts.gclient || (altro && altro.opts.gclient) || '';
  const secretSalvato = s.gsecret || (altro && altro.secret && altro.secret.gsecret && altro.opts.gclient === gclient);
  const collegato = s.grefresh;
  const ritorno = googleAuto() ? googleCallback() : 'http://localhost';
  return `<div class="field gbox">
    <div class="gstate">${collegato ? `<b>✓ Collegata</b>${w.opts.username ? ' come ' + esc(w.opts.username) : ''} <button type="button" class="wlink" data-glogout>Scollega</button>` : 'Non ancora collegata.'}</div>
    <button type="button" class="gbtn" data-glogin><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>${collegato ? 'Accedi di nuovo con Google' : 'Accedi con Google'}</button>
    <details class="gsetup"${gclient ? '' : ' open'}><summary>Client Google (da impostare una volta)</summary>
      <label class="field"><span>Client ID</span><input id="wf-gclient" value="${esc(gclient)}" placeholder="1234-abc.apps.googleusercontent.com" spellcheck="false"></label>
      <label class="field"><span>Client secret</span><input id="wf-gsecret" type="password" autocomplete="new-password" placeholder="${secretSalvato ? 'Salvato sul server: lascia vuoto per non cambiarlo' : 'GOCSPX-...'}"></label>
      <span class="hint">Google non permette app "condivise" per la posta: il client lo crei tu, gratis, in
        <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noopener noreferrer">console.cloud.google.com</a>
        → Client → Crea client → <i>Applicazione web</i>. In "URI di reindirizzamento autorizzati" aggiungi:
        <code class="gcopy">${esc(ritorno)}</code>
        ${googleAuto() ? '' : '<br>La dashboard e\' aperta in http da un indirizzo di casa, che Google non accetta: alla fine del login la pagina "localhost" non si aprira\' (e\' normale) e ti chiedero\' di incollarne l\'indirizzo. Con la dashboard in https il ritorno e\' automatico.'}
        Nel "Pubblico" dell'app aggiungi il tuo indirizzo Gmail e poi premi "Pubblica app", cosi' l'accesso non scade ogni 7 giorni. Guida completa nel README.</span>
    </details>
  </div>`;
}
async function googleLogin(w){
  const auto = googleAuto();
  let j;
  try{
    const r = await fetch(API + 'oauth/google/start', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ w: w.id, redirect: auto ? googleCallback() : 'http://localhost' }) });
    j = await r.json();
  }catch(e){ j = { ok: false, error: e.message }; }
  if(!j.ok){ toast('Accedi con Google: ' + (j.error || 'errore')); return; }
  if(auto){ location.href = j.url; return; }
  // ritorno a mano: un link vero (niente blocco dei popup) e il campo dove incollare
  const o = dialog('Accedi con Google', `<ol class="gsteps">
      <li><a class="gbtn" href="${esc(j.url)}" target="_blank" rel="noopener noreferrer">Apri l'accesso a Google</a><br>
        Scegli l'account e consenti l'accesso alla posta. Se compare "Google non ha verificato questa app": <i>Avanzate</i> → <i>Vai a ...</i> (l'app e' la tua).</li>
      <li>Alla fine si apre una pagina "localhost" che non funziona: e' normale. Copia l'indirizzo completo dalla barra in alto.</li>
      <li><label class="field"><span>Incolla qui l'indirizzo</span><input id="g-paste" placeholder="http://localhost/?state=...&code=..." spellcheck="false"></label></li>
    </ol>`, '<div class="spacer"></div><button class="btn ghost" data-cancel>Annulla</button><button class="btn primary" data-ok>Collega</button>');
  o.querySelector('[data-cancel]').addEventListener('click', closeWidgetDialogs);
  const inp = o.querySelector('#g-paste');
  const ok = async () => {
    const v = inp.value.trim();
    if(!v){ inp.focus(); return; }
    const b = o.querySelector('[data-ok]'); b.disabled = true; b.textContent = 'Collego...';
    let r;
    try{ r = await (await fetch(API + 'oauth/google/finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: v, state: j.state }) })).json(); }
    catch(e){ r = { ok: false, error: e.message }; }
    b.disabled = false; b.textContent = 'Collega';
    if(!r.ok){ toast(r.error || 'Errore'); return; }
    googleLinked(w, r.email);
    closeWidgetDialogs();
  };
  o.querySelector('[data-ok]').addEventListener('click', ok);
  inp.addEventListener('keydown', e => { if(e.key === 'Enter') ok(); });
  inp.addEventListener('paste', () => setTimeout(() => { if(/code=/.test(inp.value)) ok(); }, 50));
}
/* il server ha salvato l'accesso: lo segno anche qui, cosi' i prossimi salvataggi non lo perdono */
function googleLinked(w, email){
  if(w){
    w.secret = { ...(w.secret || {}), grefresh: WKEEP, gsecret: (w.secret && w.secret.gsecret) || WKEEP };
    w.opts = { ...w.opts, auth: 'google', provider: 'gmail' };
    if(email) w.opts.username = email;
    WR.delete(w.id); WR.delete('full:' + w.id);
    save();
  }
  toast(`Gmail collegato${email ? ': ' + email : ''}`);
  renderToday();
  if(typeof mailLoadAll === 'function') mailLoadAll(true);
}
/* ritorno automatico da Google: ?google=ok oppure ?google_error=... */
function googleReturn(){
  const q = new URLSearchParams(location.search);
  if(!q.has('google') && !q.has('google_error')) return;
  history.replaceState(null, '', location.pathname + location.hash);
  if(q.get('google_error')) setTimeout(() => toast('Accedi con Google: ' + q.get('google_error')), 400);
  else setTimeout(() => {
    toast(`Gmail collegato${q.get('email') ? ': ' + q.get('email') : ''}`);
    const i = extraPages().indexOf('mail');
    if(i >= 0 && typeof goPage === 'function') goPage(document.querySelectorAll('#pages > .page:not(.wpage)').length + i);
  }, 400);
}

/* ---- notizie: quattro viste a scelta ---- */
const NEWS_VIEWS = [
  ['mag',   'Rivista', '<rect x="3" y="4" width="18" height="7" rx="1.5"/><path d="M3 15h8M3 19h8M14 15h7M14 19h7"/>'],
  ['list',  'Elenco',  '<rect x="3" y="4" width="5" height="5" rx="1"/><rect x="3" y="14" width="5" height="5" rx="1"/><path d="M11 5.5h10M11 8h7M11 15.5h10M11 18h7"/>'],
  ['cards', 'Schede',  '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/>'],
  ['heads', 'Titoli',  '<path d="M3 5h18M3 9.5h18M3 14h18M3 18.5h12"/>']
];
let newsSrc = '';                          // filtro per fonte (vuoto = tutte)
const NEWS_READ_KEY = 'dashboard.news.read';
function newsRead(){
  try{ return new Set(JSON.parse(localStorage.getItem(NEWS_READ_KEY) || '[]')); }catch(e){ return new Set(); }
}
function markNewsRead(link){
  try{
    const l = [...newsRead()].filter(x => x !== link);
    l.push(link);
    localStorage.setItem(NEWS_READ_KEY, JSON.stringify(l.slice(-600)));
  }catch(e){}
}
/* "Primo Piano ANSA - ANSA.it" -> "Primo Piano ANSA" */
const shortSource = s => String(s || '').split(/\s+[-–|·]\s+/)[0].trim();
function relTime(t){
  if(!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if(m < 1) return 'adesso';
  if(m < 60) return m + ' min fa';
  const h = Math.round(m / 60);
  if(h < 24) return h + (h === 1 ? ' ora fa' : ' ore fa');
  return new Date(t).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}
function timeBucket(t){
  if(!t) return 'Senza data';
  const d = new Date(t), oggi = new Date();
  if(Date.now() - t < 3600e3) return 'Ultima ora';
  if(sameDay(d, oggi)) return 'Oggi';
  if(sameDay(d, new Date(Date.now() - 864e5))) return 'Ieri';
  return d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
}

function renderNewsPage(el, w, r){
  const all = (r.data && r.data.list) || [];
  const view = NEWS_VIEWS.some(v => v[0] === state.ui.newsView) ? state.ui.newsView : 'mag';
  const fonti = [...new Set(all.map(x => shortSource(x.fonte)).filter(Boolean))];
  if(newsSrc && !fonti.includes(newsSrc)) newsSrc = '';
  const list = newsSrc ? all.filter(x => shortSource(x.fonte) === newsSrc) : all;
  const letti = newsRead();

  let stato = '';
  if(!w) stato = pageCta('rss', 'Aggiungi un widget Notizie con i tuoi feed RSS o Atom per riempire questa pagina.');
  else if(!store.remote) stato = '<div class="wp-note">Le notizie arrivano dal server del container.</div>';
  else if(r.error && !all.length) stato = `<div class="wp-note warn">Non riesco a leggere i feed: ${esc(r.error)}</div>`;
  else if(!r.data) stato = '<div class="wload"><i></i><i></i><i></i></div>';

  const sub = all.length ? `${list.length} articoli${r.t ? ' · aggiornato alle ' + esc(hhmm(new Date(r.t))) : ''}` : '';
  const seg = all.length ? '<div class="wp-seg" role="tablist" aria-label="Vista">' + NEWS_VIEWS.map(([id, nome, svg]) =>
    `<button class="${id === view ? 'on' : ''}" data-view="${id}" title="${nome}" aria-label="${nome}" role="tab" aria-selected="${id === view}"><svg viewBox="0 0 24 24">${svg}</svg><span>${nome}</span></button>`).join('') + '</div>' : '';
  // intestazione fissa: titolo, viste, fonti e avvisi. Sotto scorrono solo gli articoli.
  let top = pageHead('Notizie', sub, w, seg) + stato;
  if(r.data && r.data.note) top += `<div class="wp-note warn">${esc(r.data.note)}</div>`;
  if(fonti.length > 1){
    const conta = f => all.filter(x => shortSource(x.fonte) === f).length;
    top += '<div class="wp-chips">' + [''].concat(fonti).map(f =>
      `<button class="${f === newsSrc ? 'on' : ''}" data-src="${esc(f)}"${f ? ` style="--c:${tint(f)}"` : ''}>${f ? '<i></i>' : ''}${esc(f || 'Tutte')}<em>${f ? conta(f) : all.length}</em></button>`).join('') + '</div>';
  }
  let h = '';

  // pezzi comuni
  const fonteDi = x => fonti.length > 1 ? shortSource(x.fonte) : '';
  const meta = x => [fonteDi(x), relTime(x.time)].filter(Boolean).map(esc).join(' · ');
  const href = x => { const l = safeUrl(x.link); return l ? `href="${esc(l)}" target="_blank" rel="noopener noreferrer" data-l="${esc(l)}"` : ''; };
  const read = x => letti.has(safeUrl(x.link)) ? ' read' : '';
  const im = (x, cls = 'im') => { const u = safeUrl(x.img); return u ? `<div class="${cls}"><img src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></div>` : ''; };

  if(list.length){
    if(view === 'mag'){
      // apertura grande, quattro notizie di spalla, poi il resto in tre colonne
      const [a, ...resto] = list;
      const spalla = resto.slice(0, 4), altre = resto.slice(4);
      h += `<div class="nm"><a class="nm-lead${read(a)}${safeUrl(a.img) ? ' with-img' : ''}" ${href(a)}>${im(a, 'nm-img')}
          <div class="nm-tx"><span class="nm-kick">${meta(a) || 'In primo piano'}</span><b>${esc(a.title)}</b>${a.text ? `<p>${esc(a.text)}</p>` : ''}</div></a>`;
      if(spalla.length) h += '<div class="nm-side">' + spalla.map(x => `<a class="nm-s${read(x)}" ${href(x)}>${im(x, 'nm-thumb')}<div><span class="nm-kick">${meta(x)}</span><b>${esc(x.title)}</b>${x.text ? `<p>${esc(x.text)}</p>` : ''}</div></a>`).join('') + '</div>';
      h += '</div>';
      if(altre.length) h += '<h3 class="nl-h">Altre notizie</h3><div class="nm-more">' + altre.map(x => `<a class="nm-m${read(x)}" ${href(x)}><div class="nm-mt"><span class="nm-kick">${meta(x)}</span><b>${esc(x.title)}</b>${x.text ? `<p>${esc(x.text)}</p>` : ''}</div>${im(x, 'nm-mthumb')}</a>`).join('') + '</div>';
    }
    else if(view === 'list'){
      // elenco raggruppato per ora, come un lettore di feed
      let gruppo = '';
      h += '<div class="nl">';
      list.forEach(x => {
        const g = timeBucket(x.time);
        if(g !== gruppo){ h += `${gruppo ? '</div>' : ''}<h3 class="nl-h">${esc(g)}</h3><div class="nl-box">`; gruppo = g; }
        h += `<a class="nl-row${read(x)}" ${href(x)}><div class="nl-tx"><b>${esc(x.title)}</b>${x.text ? `<p>${esc(x.text)}</p>` : ''}
          <span class="nm-kick">${meta(x)}</span></div>${im(x, 'nl-thumb')}</a>`;
      });
      h += (gruppo ? '</div>' : '') + '</div>';
    }
    else if(view === 'heads'){
      // solo titoli con l'ora, fitti, su piu' colonne
      h += '<div class="nh">' + list.map(x => `<a class="nh-row${read(x)}" ${href(x)}><time>${x.time ? esc(hhmm(new Date(x.time))) : ''}</time><b>${esc(x.title)}</b>${fonteDi(x) ? `<em>${esc(fonteDi(x))}</em>` : ''}</a>`).join('') + '</div>';
    }
    else{
      // schede a colonne (altezze libere, niente buchi)
      h += '<div class="wp-news">' + list.map((x, i) => {
        const img = safeUrl(x.img);
        return `<a class="wp-art${img ? ' has-img' : ''}${read(x)}" ${href(x)}>${im(x)}
          <div class="tx"><span class="mt">${meta(x)}</span><b>${esc(x.title)}</b>${x.text ? `<p>${esc(x.text)}</p>` : ''}</div></a>`;
      }).join('') + '</div>';
    }
  }
  el.classList.add('split');
  el.innerHTML = `<div class="wp-top">${top}</div><div class="wp-body"><div class="nw nw-${view}">${h}</div></div>`;
  bindPage(el, 'rss', w);
  const inCima = () => { const b = el.querySelector('.wp-body'); if(b) b.scrollTop = 0; };
  el.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    state.ui.newsView = b.dataset.view; save();
    paintPage('rss'); inCima();
  }));
  el.querySelectorAll('[data-src]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    newsSrc = b.dataset.src; paintPage('rss'); inCima();
  }));
  el.querySelector('.wp-title h2').addEventListener('click', () => { const b = el.querySelector('.wp-body'); if(b) b.scrollTo({ top: 0, behavior: 'smooth' }); });
  el.querySelectorAll('a[data-l]').forEach(a => a.addEventListener('click', () => {
    if(Date.now() < swipeClickBlock) return;
    markNewsRead(a.dataset.l); a.classList.add('read');
  }));
}

/* ============================================================
   Avvio
   ============================================================ */
function initWidgets(){
  googleReturn();
  $('#today-edit').addEventListener('click', openWidgetManager);
  $('#today-settings').addEventListener('click', () => openSettings());
  $('#today-close').addEventListener('click', closeToday);
  // tasto destro sullo spazio vuoto della colonna
  $('#today').addEventListener('contextmenu', e => {
    if(e.target.closest('.wcard, textarea, input')) return;
    e.preventDefault();
    showMenu(e, [['Aggiungi widget...', openGallery], ['Gestisci i widget...', openWidgetManager], ['sep'],
                 ['Impostazioni...', () => openSettings()]]);
  });
  // sul telefono: scorrendo verso sinistra il pannello si richiude
  let sw = null;
  const t = $('#today');
  t.addEventListener('pointerdown', e => {
    if(e.pointerType === 'mouse' || !todayIsOpen() || e.target.closest('textarea, input, iframe')) return;
    sw = { id: e.pointerId, x: e.clientX, y: e.clientY, tm: Date.now(), on: false };
  });
  window.addEventListener('pointermove', e => {
    if(!sw || e.pointerId !== sw.id) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if(!sw.on){
      if(Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3 && dx < 0) sw.on = true;
      else if(Math.abs(dy) > 12){ sw = null; return; }
      else return;
    }
    t.style.transition = 'none';
    t.style.transform = `translateX(${Math.min(0, dx)}px)`;
  });
  const fine = e => {
    if(!sw || e.pointerId !== sw.id) return;
    if(sw.on){
      const dx = e.clientX - sw.x, v = dx / Math.max(1, Date.now() - sw.tm);
      t.style.transition = ''; t.style.transform = '';
      if(dx < -t.clientWidth * 0.25 || v < -0.45) closeToday();
    }
    sw = null;
  };
  window.addEventListener('pointerup', fine);
  window.addEventListener('pointercancel', fine);

  // aggiornamenti: ogni 5 secondi controllo chi e' "scaduto"
  setInterval(() => {
    if(document.hidden) return;
    tickToday();
    extraPages().forEach(k => pLoad(k));
    if(!state.ui.widgets) return;
    state.widgets.forEach(w => { if(WT[w.type] && !(w.opts && w.opts.inColumn === false)) wLoad(w); });
  }, 5000);
  // un tocco che stava sfogliando le pagine non deve aprire un articolo
  $('#pages').addEventListener('click', e => {
    if(Date.now() < swipeClickBlock){ e.preventDefault(); e.stopPropagation(); }
  }, true);
  // ogni 20 secondi ridisegno quelli che mostrano l'ora
  setInterval(() => {
    if(document.hidden || !state.ui.widgets) return;
    state.widgets.forEach(w => { if(WT[w.type] && WT[w.type].live) paintWidget(w); });
  }, 20000);
  // pallini di stato sulle icone
  setInterval(() => { if(!document.hidden && state.ui.statusDots) loadStatus(); }, 10000);
  document.addEventListener('visibilitychange', () => {
    if(document.hidden) return;
    tickToday();
    if(state.ui.statusDots) loadStatus();
  });
  if(store.remote && state.ui.statusDots) loadStatus(true);
}
