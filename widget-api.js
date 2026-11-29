/* ============================================================
   Dashboard - dati dei widget (lato server, solo nel container)

   Il browser non puo' interrogare direttamente le app self-hosted:
   CORS lo blocca, e comunque le chiavi API finirebbero in chiaro sul
   telefono di chiunque apra la dashboard. Qui il server fa da tramite:

     GET /api/widget/<id>   dati di un widget, gia' riassunti
     GET /api/status        online/offline di tutte le app con un URL
     GET /api/system        CPU, RAM, disco, temperatura dell'host

   Il server contatta solo indirizzi scritti nella configurazione: non e'
   un proxy aperto. Le chiavi stanno in widget.secret e non vengono mai
   rimandate al browser (vedi scrubSecrets / mergeSecrets).

   Tutte le integrazioni restituiscono la stessa forma, cosi' il browser
   ha un solo modo di disegnarle:
     { stats:[{label, value}], list:[{title, sub, status, progress, link}], note }
   ============================================================ */
'use strict';

const http  = require('http');
const https = require('https');
const os    = require('os');
const fs    = require('fs');

const KEEP = '__keep__';          // "la chiave c'e', ma non te la mostro"

/* ---------------- segreti ---------------- */

/* copia della configurazione da mandare al browser: chiavi sostituite */
function scrubSecrets(cfg){
  if(!cfg || !Array.isArray(cfg.widgets)) return cfg;
  const out = { ...cfg, widgets: cfg.widgets.map(w => {
    if(!w || !w.secret) return w;
    const s = {};
    for(const k of Object.keys(w.secret)) s[k] = w.secret[k] ? KEEP : '';
    return { ...w, secret: s };
  }) };
  return out;
}
/* configurazione in arrivo dal browser: dove c'e' KEEP rimetto la chiave vera */
function mergeSecrets(nuova, vecchia){
  if(!nuova || !Array.isArray(nuova.widgets)) return nuova;
  const prima = new Map(((vecchia && vecchia.widgets) || []).map(w => [w && w.id, w]));
  for(const w of nuova.widgets){
    if(!w) continue;
    const old = (prima.get(w.id) || {}).secret || {};
    // chiavi che il browser non conosce ancora (es. l'accesso Google appena salvato
    // dal server): non le perdo. Per cancellarne una il browser manda ''.
    for(const k of Object.keys(old)){
      if(old[k] && old[k] !== KEEP && (!w.secret || !(k in w.secret))){ w.secret = w.secret || {}; w.secret[k] = old[k]; }
    }
    if(!w.secret) continue;
    for(const k of Object.keys(w.secret)){
      if(w.secret[k] === KEEP){
        if(old[k] && old[k] !== KEEP) w.secret[k] = old[k];
        else delete w.secret[k];
      }
    }
  }
  return nuova;
}

/* ---------------- richieste HTTP ---------------- */

function request(url, opt = {}){
  return new Promise((resolve, reject) => {
    let u;
    try{ u = new URL(url); }catch(e){ return reject(new Error('indirizzo non valido: ' + url)); }
    if(!/^https?:$/.test(u.protocol)) return reject(new Error('sono ammessi solo indirizzi http/https'));
    const lib = u.protocol === 'https:' ? https : http;
    const headers = Object.assign({ 'User-Agent': 'dashboard-widgets', 'Accept': 'application/json, */*' }, opt.headers || {});
    let body = opt.body;
    if(body != null && typeof body === 'object' && !Buffer.isBuffer(body)){
      body = JSON.stringify(body);
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    }
    if(body != null) headers['Content-Length'] = Buffer.byteLength(body);
    const req = lib.request(u, {
      method: opt.method || 'GET', headers,
      rejectUnauthorized: !opt.insecure,          // certificati autofirmati (Proxmox & co.)
      timeout: opt.timeout || 8000
    }, res => {
      const chunks = []; let size = 0;
      res.on('data', c => {
        size += c.length;
        if(size > (opt.max || 5e6)){ req.destroy(new Error('risposta troppo grande')); return; }
        chunks.push(c);
      });
      res.on('end', () => {
        const hops = opt.hops || 0;
        if(opt.follow && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 4){
          const dove = new URL(res.headers.location, u);
          const h = { ...(opt.headers || {}) };
          if(dove.host !== u.host) delete h.Authorization;     // la password non va a un altro sito
          return resolve(request(dove.href, { ...opt, headers: h, hops: hops + 1 }));
        }
        resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') });
      });
    });
    req.on('timeout', () => req.destroy(new Error('nessuna risposta (tempo scaduto)')));
    req.on('error', e => reject(new Error(nicer(e))));
    if(body != null) req.write(body);
    req.end();
  });
}
function nicer(e){
  // con IPv4 e IPv6 insieme Node restituisce un AggregateError: guardo il primo errore vero
  if(e && !e.code && Array.isArray(e.errors) && e.errors.length) e = e.errors[0];
  const c = e && e.code;
  if(c === 'ECONNREFUSED') return 'connessione rifiutata: il servizio e\' spento o la porta e\' sbagliata';
  if(c === 'ENOTFOUND' || c === 'EAI_AGAIN') return 'nome host sconosciuto (il container non lo risolve: prova con l\'IP)';
  if(c === 'EHOSTUNREACH' || c === 'ENETUNREACH') return 'host non raggiungibile';
  // certificati: dico il motivo preciso, perche' la soluzione cambia
  const tip = ' Se il servizio e\' tuo, attiva "Ignora il certificato HTTPS" nelle impostazioni del widget.';
  if(c === 'DEPTH_ZERO_SELF_SIGNED_CERT' || c === 'SELF_SIGNED_CERT_IN_CHAIN') return 'il certificato HTTPS e\' autofirmato.' + tip;
  if(c === 'CERT_HAS_EXPIRED') return 'il certificato HTTPS del sito e\' scaduto.' + tip;
  if(c === 'CERT_NOT_YET_VALID') return 'il certificato risulta "non ancora valido": l\'orologio del server della dashboard e\' sbagliato?';
  if(c === 'ERR_TLS_CERT_ALTNAME_INVALID') return 'il certificato non corrisponde al nome nell\'indirizzo (stai usando un IP o un nome diverso da quello del certificato?).' + tip;
  if(c === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || c === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' || c === 'UNABLE_TO_GET_ISSUER_CERT')
    return 'il certificato HTTPS non e\' verificabile (catena incompleta o emesso da un\'autorita\' privata).' + tip;
  if(/self.signed|certificate|CERT_/i.test((e && e.message) || '')) return 'certificato HTTPS non valido (' + (c || e.message) + ').' + tip;
  return (e && e.message) || String(e);
}
function check(r){
  if(r.status === 401 || r.status === 403) throw new Error('accesso negato (' + r.status + '): controlla chiave o password');
  if(r.status === 404) throw new Error('non trovato (404): controlla l\'indirizzo');
  if(r.status >= 400) throw new Error('il servizio ha risposto ' + r.status);
  return r;
}
function parse(r){
  check(r);
  try{ return JSON.parse(r.text); }
  catch(e){ throw new Error('risposta non valida: l\'indirizzo e\' quello giusto?'); }
}
const getJSON = async (url, opt) => parse(await request(url, opt));

/* ---------------- formattazione ---------------- */

const nf = new Intl.NumberFormat('it-IT');
const num = n => (n == null || isNaN(n)) ? '–' : nf.format(Math.round(n));
const pct = n => (n == null || isNaN(n)) ? '–' : (Math.round(n * 10) / 10).toLocaleString('it-IT') + '%';
function bytes(b){
  if(b == null || isNaN(b)) return '–';
  const u = ['B','KB','MB','GB','TB','PB']; let i = 0;
  while(b >= 1024 && i < u.length - 1){ b /= 1024; i++; }
  return b.toLocaleString('it-IT', { maximumFractionDigits: b >= 100 || i === 0 ? 0 : 1 }) + ' ' + u[i];
}
const speed = b => bytes(b) + '/s';
const base  = w => String((w.opts && w.opts.url) || '').trim().replace(/\/+$/, '');
const sec   = (w, k) => (w.secret && w.secret[k]) || '';
const tls   = w => ({ insecure: !!(w.opts && w.opts.insecure) });
const basic = (u, p) => u || p ? { Authorization: 'Basic ' + Buffer.from((u || '') + ':' + (p || '')).toString('base64') } : {};
function need(w, ...campi){
  if(!base(w)) throw new Error('manca l\'indirizzo del servizio');
  for(const c of campi) if(!sec(w, c) && !(w.opts && w.opts[c])) throw new Error('manca: ' + c);
}

/* sessioni (Pi-hole, qBittorrent, Transmission) da riusare tra una chiamata e l'altra */
const sessions = new Map();

/* ============================================================
   Integrazioni
   ============================================================ */
const H = {};

/* ---- Jellyfin / Emby ---- */
H.jellyfin = async w => {
  need(w, 'key');
  const o = { ...tls(w), headers: { 'X-Emby-Token': sec(w, 'key') } };
  const [sessioni, conti] = await Promise.all([
    getJSON(base(w) + '/Sessions?activeWithinSeconds=960', o),
    getJSON(base(w) + '/Items/Counts', o).catch(() => ({}))
  ]);
  const playing = (sessioni || []).filter(s => s.NowPlayingItem);
  const titolo = it => it.SeriesName
    ? `${it.SeriesName} · S${it.ParentIndexNumber || '?'}E${it.IndexNumber || '?'}`
    : it.Name + (it.ProductionYear ? ` (${it.ProductionYear})` : '');
  return {
    stats: [
      { label: 'Film', value: num(conti.MovieCount) },
      { label: 'Serie', value: num(conti.SeriesCount) },
      { label: 'Episodi', value: num(conti.EpisodeCount) },
      { label: 'In visione', value: num(playing.length) }
    ],
    list: playing.map(s => ({
      title: titolo(s.NowPlayingItem),
      sub: [s.UserName, s.DeviceName, s.PlayState && s.PlayState.IsPaused ? 'in pausa' : ''].filter(Boolean).join(' · '),
      progress: s.PlayState && s.NowPlayingItem.RunTimeTicks ? s.PlayState.PositionTicks / s.NowPlayingItem.RunTimeTicks : null
    })),
    note: playing.length ? '' : 'Nessuno sta guardando qualcosa'
  };
};
H.emby = H.jellyfin;

/* ---- Plex ---- */
H.plex = async w => {
  need(w, 'token');
  const o = { ...tls(w), headers: { 'X-Plex-Token': sec(w, 'token'), Accept: 'application/json' } };
  const sess = (await getJSON(base(w) + '/status/sessions', o)).MediaContainer || {};
  const sezioni = (((await getJSON(base(w) + '/library/sections', o).catch(() => ({}))).MediaContainer || {}).Directory) || [];
  const conti = {};
  await Promise.all(sezioni.filter(s => s.type === 'movie' || s.type === 'show').map(async s => {
    const r = await getJSON(`${base(w)}/library/sections/${s.key}/all?X-Plex-Container-Start=0&X-Plex-Container-Size=0`, o).catch(() => null);
    const n = r && r.MediaContainer ? (r.MediaContainer.totalSize ?? r.MediaContainer.size) : 0;
    conti[s.type] = (conti[s.type] || 0) + (n || 0);
  }));
  const md = sess.Metadata || [];
  return {
    stats: [
      { label: 'Film', value: num(conti.movie || 0) },
      { label: 'Serie', value: num(conti.show || 0) },
      { label: 'In visione', value: num(sess.size || md.length) }
    ],
    list: md.map(m => ({
      title: m.grandparentTitle ? `${m.grandparentTitle} · S${m.parentIndex}E${m.index}` : m.title,
      sub: [m.User && m.User.title, m.Player && m.Player.title, m.Player && m.Player.state === 'paused' ? 'in pausa' : ''].filter(Boolean).join(' · '),
      progress: m.duration ? (m.viewOffset || 0) / m.duration : null
    })),
    note: md.length ? '' : 'Nessuno sta guardando qualcosa'
  };
};

/* ---- Pi-hole (v6, con ripiego sulla v5) ---- */
H.pihole = async w => {
  if(!base(w)) throw new Error('manca l\'indirizzo del servizio');
  const b = base(w), pw = sec(w, 'password');
  const key = w.id + ':pihole';
  const auth = async () => {
    const r = await request(b + '/api/auth', { ...tls(w), method: 'POST', body: { password: pw } });
    if(r.status === 404) return 'v5';
    if(r.status === 401) throw new Error('password errata');
    const j = parse(r);
    if(!j.session || !j.session.valid) throw new Error('password errata');
    sessions.set(key, j.session.sid || '');
    return 'v6';
  };
  if(!sessions.has(key) && (await auth()) === 'v5'){
    const j = await getJSON(`${b}/admin/api.php?summaryRaw&auth=${encodeURIComponent(pw)}`, tls(w));
    return {
      stats: [
        { label: 'Query oggi', value: num(j.dns_queries_today) },
        { label: 'Bloccate', value: num(j.ads_blocked_today) },
        { label: '% bloccate', value: pct(j.ads_percentage_today) },
        { label: 'Domini in lista', value: num(j.domains_being_blocked) }
      ],
      note: j.status === 'disabled' ? 'Blocco disattivato' : ''
    };
  }
  const get = async p => {
    const sid = sessions.get(key);
    let r = await request(b + p, { ...tls(w), headers: sid ? { 'X-FTL-SID': sid } : {} });
    if(r.status === 401){                       // sessione scaduta: rientro una volta
      sessions.delete(key); await auth();
      const s2 = sessions.get(key);
      r = await request(b + p, { ...tls(w), headers: s2 ? { 'X-FTL-SID': s2 } : {} });
    }
    return parse(r);
  };
  const s = await get('/api/stats/summary');
  const blk = await get('/api/dns/blocking').catch(() => ({}));
  const q = s.queries || {};
  return {
    stats: [
      { label: 'Query oggi', value: num(q.total) },
      { label: 'Bloccate', value: num(q.blocked) },
      { label: '% bloccate', value: pct(q.percent_blocked) },
      { label: 'Client attivi', value: num(s.clients && s.clients.active) }
    ],
    note: blk.blocking && blk.blocking !== 'enabled' ? 'Blocco disattivato' : ''
  };
};

/* ---- AdGuard Home ---- */
H.adguard = async w => {
  if(!base(w)) throw new Error('manca l\'indirizzo del servizio');
  const o = { ...tls(w), headers: basic(w.opts.username, sec(w, 'password')) };
  const [st, stato] = await Promise.all([
    getJSON(base(w) + '/control/stats', o),
    getJSON(base(w) + '/control/status', o).catch(() => ({}))
  ]);
  const top = (st.top_blocked_domains || []).slice(0, 4).map(d => {
    const [dom, n] = Object.entries(d)[0] || ['', 0];
    return { title: dom, sub: num(n) + ' blocchi' };
  });
  return {
    stats: [
      { label: 'Query', value: num(st.num_dns_queries) },
      { label: 'Bloccate', value: num(st.num_blocked_filtering) },
      { label: '% bloccate', value: pct(st.num_dns_queries ? st.num_blocked_filtering / st.num_dns_queries * 100 : 0) },
      { label: 'Risposta', value: st.avg_processing_time != null ? Math.round(st.avg_processing_time * 1000) + ' ms' : '–' }
    ],
    list: top,
    note: stato.protection_enabled === false ? 'Protezione disattivata' : ''
  };
};

/* ---- Uptime Kuma (pagina di stato pubblica) ---- */
H.uptimekuma = async w => {
  need(w, 'slug');
  const slug = encodeURIComponent(w.opts.slug.trim());
  const [pagina, battiti] = await Promise.all([
    getJSON(`${base(w)}/api/status-page/${slug}`, tls(w)),
    getJSON(`${base(w)}/api/status-page/heartbeat/${slug}`, tls(w))
  ]);
  const monitor = [];
  for(const g of pagina.publicGroupList || []) for(const m of g.monitorList || []) monitor.push(m);
  const hb = battiti.heartbeatList || {}, up = battiti.uptimeList || {};
  const righe = monitor.map(m => {
    const l = hb[m.id] || [], last = l[l.length - 1] || {};
    const st = last.status === 1 ? 'up' : last.status === 0 ? 'down' : 'warn';
    const u = up[m.id + '_24'];
    return { title: m.name, sub: [last.ping != null ? last.ping + ' ms' : '', u != null ? pct(u * 100) + ' in 24h' : ''].filter(Boolean).join(' · '), status: st };
  });
  const giu = righe.filter(r => r.status === 'down').length;
  const ups = Object.values(up).filter(v => typeof v === 'number');
  return {
    stats: [
      { label: 'Online', value: num(righe.length - giu) },
      { label: 'Offline', value: num(giu) },
      { label: 'Uptime 24h', value: ups.length ? pct(ups.reduce((a, b) => a + b, 0) / ups.length * 100) : '–' }
    ],
    list: righe.sort((a, b) => (a.status === 'down' ? -1 : 0) - (b.status === 'down' ? -1 : 0))
  };
};

/* ---- Transmission ---- */
H.transmission = async w => {
  if(!base(w)) throw new Error('manca l\'indirizzo del servizio');
  const url = base(w) + (w.opts.rpcPath || '/transmission/rpc');
  const key = w.id + ':tr';
  const call = async body => {
    const h = { ...basic(w.opts.username, sec(w, 'password')), 'X-Transmission-Session-Id': sessions.get(key) || '' };
    let r = await request(url, { ...tls(w), method: 'POST', headers: h, body });
    if(r.status === 409){
      sessions.set(key, r.headers['x-transmission-session-id'] || '');
      h['X-Transmission-Session-Id'] = sessions.get(key);
      r = await request(url, { ...tls(w), method: 'POST', headers: h, body });
    }
    return parse(r).arguments || {};
  };
  const s = await call({ method: 'session-stats' });
  const t = await call({ method: 'torrent-get', arguments: { fields: ['name', 'percentDone', 'rateDownload', 'status'] } });
  const att = (t.torrents || []).filter(x => x.status === 4).sort((a, b) => b.rateDownload - a.rateDownload).slice(0, 5);
  return {
    stats: [
      { label: 'Download', value: speed(s.downloadSpeed) },
      { label: 'Upload', value: speed(s.uploadSpeed) },
      { label: 'Attivi', value: num(s.activeTorrentCount) },
      { label: 'Totale', value: num(s.torrentCount) }
    ],
    list: att.map(x => ({ title: x.name, sub: speed(x.rateDownload), progress: x.percentDone }))
  };
};

/* ---- qBittorrent ---- */
H.qbittorrent = async w => {
  if(!base(w)) throw new Error('manca l\'indirizzo del servizio');
  const b = base(w), key = w.id + ':qb';
  const login = async () => {
    if(!w.opts.username) { sessions.set(key, ''); return; }        // accesso senza password dalla LAN
    const r = await request(b + '/api/v2/auth/login', {
      ...tls(w), method: 'POST', body: `username=${encodeURIComponent(w.opts.username)}&password=${encodeURIComponent(sec(w, 'password'))}`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: b, Origin: b }
    });
    const c = [].concat(r.headers['set-cookie'] || []).map(x => x.split(';')[0]).find(x => /^(SID|QBT_SID)/.test(x));
    if(!c || /Fails/i.test(r.text)) throw new Error('utente o password errati');
    sessions.set(key, c);
  };
  const get = async p => {
    if(!sessions.has(key)) await login();
    const h = () => ({ Referer: b, ...(sessions.get(key) ? { Cookie: sessions.get(key) } : {}) });
    let r = await request(b + p, { ...tls(w), headers: h() });
    if(r.status === 403){ sessions.delete(key); await login(); r = await request(b + p, { ...tls(w), headers: h() }); }
    return parse(r);
  };
  const [info, dl, tutti] = await Promise.all([
    get('/api/v2/transfer/info'),
    get('/api/v2/torrents/info?filter=downloading'),
    get('/api/v2/torrents/info')
  ]);
  return {
    stats: [
      { label: 'Download', value: speed(info.dl_info_speed) },
      { label: 'Upload', value: speed(info.up_info_speed) },
      { label: 'In download', value: num(dl.length) },
      { label: 'Totale', value: num(tutti.length) }
    ],
    list: dl.sort((a, b) => b.dlspeed - a.dlspeed).slice(0, 5).map(x => ({ title: x.name, sub: speed(x.dlspeed), progress: x.progress }))
  };
};

/* ---- Home Assistant ---- */
H.homeassistant = async w => {
  need(w, 'token');
  const o = { ...tls(w), headers: { Authorization: 'Bearer ' + sec(w, 'token') } };
  const ids = String(w.opts.entities || '').split(/[\s,]+/).filter(Boolean).slice(0, 12);
  if(!ids.length){
    const j = await getJSON(base(w) + '/api/', o);
    return { stats: [], note: (j.message || 'Collegato') + '. Aggiungi le entita\' da mostrare nelle impostazioni del widget.' };
  }
  const st = await Promise.all(ids.map(id => getJSON(base(w) + '/api/states/' + encodeURIComponent(id), o)
    .catch(e => ({ entity_id: id, state: '?', attributes: { friendly_name: id + ' (' + e.message + ')' } }))));
  return {
    stats: st.map(s => {
      const a = s.attributes || {};
      const v = { on: 'acceso', off: 'spento', home: 'a casa', not_home: 'fuori', open: 'aperto', closed: 'chiuso', unavailable: 'n/d', locked: 'chiuso', unlocked: 'aperto' }[s.state] || s.state;
      return { label: a.friendly_name || s.entity_id, value: v + (a.unit_of_measurement ? ' ' + a.unit_of_measurement : '') };
    })
  };
};

/* ---- Proxmox VE ---- */
H.proxmox = async w => {
  need(w, 'tokenId', 'secret');
  const o = { insecure: w.opts.insecure !== false, headers: { Authorization: `PVEAPIToken=${w.opts.tokenId.trim()}=${sec(w, 'secret')}` } };
  const res = (await getJSON(base(w) + '/api2/json/cluster/resources', o)).data || [];
  const nodi = res.filter(r => r.type === 'node');
  const vm = res.filter(r => r.type === 'qemu' && !r.template), ct = res.filter(r => r.type === 'lxc' && !r.template);
  const on = l => l.filter(r => r.status === 'running').length;
  const mem = nodi.reduce((a, n) => a + (n.mem || 0), 0), maxmem = nodi.reduce((a, n) => a + (n.maxmem || 0), 0);
  const cpu = nodi.length ? nodi.reduce((a, n) => a + (n.cpu || 0), 0) / nodi.length * 100 : null;
  return {
    stats: [
      { label: 'VM attive', value: `${on(vm)}/${vm.length}` },
      { label: 'LXC attivi', value: `${on(ct)}/${ct.length}` },
      { label: 'CPU', value: pct(cpu) },
      { label: 'RAM', value: maxmem ? pct(mem / maxmem * 100) : '–' }
    ],
    list: nodi.map(n => ({
      title: n.node || n.name, status: n.status === 'online' ? 'up' : 'down',
      sub: n.status === 'online' ? `CPU ${pct((n.cpu || 0) * 100)} · RAM ${bytes(n.mem)} di ${bytes(n.maxmem)}` : 'offline',
      progress: n.maxmem ? n.mem / n.maxmem : null
    }))
  };
};

/* ---- Portainer ---- */
H.portainer = async w => {
  need(w, 'key');
  const o = { ...tls(w), headers: { 'X-API-Key': sec(w, 'key') } };
  let env = String(w.opts.endpoint || '').trim();
  if(!env){
    const e = await getJSON(base(w) + '/api/endpoints', o);
    if(!e.length) throw new Error('nessun ambiente in Portainer');
    env = e[0].Id;
  }
  const c = await getJSON(`${base(w)}/api/endpoints/${encodeURIComponent(env)}/docker/containers/json?all=1`, o);
  const fermi = c.filter(x => x.State !== 'running');
  return {
    stats: [
      { label: 'In esecuzione', value: num(c.length - fermi.length) },
      { label: 'Fermi', value: num(fermi.length) },
      { label: 'Totale', value: num(c.length) }
    ],
    list: fermi.slice(0, 6).map(x => ({ title: (x.Names && x.Names[0] || '').replace(/^\//, ''), sub: x.Status, status: 'down' })),
    note: fermi.length ? '' : 'Tutti i container sono attivi'
  };
};

/* ---- Immich ---- */
H.immich = async w => {
  need(w, 'key');
  const s = await getJSON(base(w) + '/api/server/statistics', { ...tls(w), headers: { 'x-api-key': sec(w, 'key') } });
  return {
    stats: [
      { label: 'Foto', value: num(s.photos) },
      { label: 'Video', value: num(s.videos) },
      { label: 'Spazio', value: bytes(s.usage) },
      { label: 'Utenti', value: num((s.usageByUser || []).length) }
    ]
  };
};

/* ---- Sonarr / Radarr / Lidarr / Readarr ---- */
H.arr = async w => {
  need(w, 'key');
  const app = w.opts.app || 'sonarr';
  const v = app === 'lidarr' || app === 'readarr' ? 'v1' : 'v3';
  const o = { ...tls(w), headers: { 'X-Api-Key': sec(w, 'key') } };
  const da = new Date(), a = new Date(Date.now() + 14 * 864e5);
  const q = `start=${da.toISOString()}&end=${a.toISOString()}` + (app === 'sonarr' ? '&includeSeries=true' : app === 'lidarr' ? '&includeArtist=true' : '');
  const [coda, cal] = await Promise.all([
    getJSON(`${base(w)}/api/${v}/queue?pageSize=1`, o).catch(() => ({})),
    getJSON(`${base(w)}/api/${v}/calendar?${q}`, o)
  ]);
  const quando = d => d ? new Date(d).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
  const righe = (cal || []).slice(0, 6).map(x => {
    if(app === 'sonarr') return { title: (x.series && x.series.title || '') + ` · S${x.seasonNumber}E${x.episodeNumber}`, sub: quando(x.airDateUtc) + (x.hasFile ? ' · scaricato' : '') };
    if(app === 'radarr') return { title: x.title, sub: quando(x.digitalRelease || x.physicalRelease || x.inCinemas) + (x.hasFile ? ' · scaricato' : '') };
    if(app === 'lidarr') return { title: (x.artist && x.artist.artistName ? x.artist.artistName + ' · ' : '') + x.title, sub: quando(x.releaseDate) };
    return { title: x.title, sub: quando(x.releaseDate) };
  });
  return {
    stats: [
      { label: 'In coda', value: num(coda.totalRecords || 0) },
      { label: 'In arrivo (14 gg)', value: num((cal || []).length) }
    ],
    list: righe,
    note: righe.length ? '' : 'Niente in uscita nei prossimi 14 giorni'
  };
};

/* ---- Nextcloud (app Server info) ---- */
H.nextcloud = async w => {
  if(!base(w)) throw new Error('manca l\'indirizzo del servizio');
  const h = { 'OCS-APIRequest': 'true' };
  if(sec(w, 'token') && !w.opts.username) h['NC-Token'] = sec(w, 'token');
  else Object.assign(h, basic(w.opts.username, sec(w, 'token') || sec(w, 'password')));
  const j = await getJSON(base(w) + '/ocs/v2.php/apps/serverinfo/api/v1/info?format=json', { ...tls(w), headers: h });
  const d = (j.ocs && j.ocs.data) || {};
  const sys = (d.nextcloud && d.nextcloud.system) || {}, sto = (d.nextcloud && d.nextcloud.storage) || {};
  return {
    stats: [
      { label: 'Utenti attivi 24h', value: num(d.activeUsers && d.activeUsers.last24hours) },
      { label: 'File', value: num(sto.num_files) },
      { label: 'Spazio libero', value: bytes(sys.freespace) },
      { label: 'Utenti', value: num(sto.num_users) }
    ]
  };
};

/* ---- JSON generico: qualsiasi API ---- */
function pick(obj, path){
  return String(path).trim().replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)
    .reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
H.json = async w => {
  if(!base(w)) throw new Error('manca l\'indirizzo');
  const h = {};
  if(w.opts.header && sec(w, 'headerValue')) h[w.opts.header.trim()] = sec(w, 'headerValue');
  const j = await getJSON(base(w), { ...tls(w), headers: h });
  const righe = String(w.opts.fields || '').split('\n').map(l => l.trim()).filter(Boolean);
  if(!righe.length) return { stats: [], note: 'Risposta ricevuta. Indica i campi da mostrare, es. "Utenti = data.users"' };
  return {
    stats: righe.slice(0, 12).map(l => {
      const [lab, resto = ''] = l.split('=');
      const [p, suff = ''] = resto.split('|');
      let v = pick(j, p || lab);
      if(typeof v === 'number') v = v.toLocaleString('it-IT', { maximumFractionDigits: 2 });
      else if(v && typeof v === 'object') v = JSON.stringify(v).slice(0, 40);
      return { label: lab.trim(), value: (v == null ? '–' : String(v)) + (suff ? ' ' + suff.trim() : '') };
    })
  };
};

/* ---- Feed RSS / Atom ---- */
const ENT = { nbsp: ' ', egrave: 'è', eacute: 'é', agrave: 'à', aacute: 'á', igrave: 'ì', iacute: 'í', ograve: 'ò', oacute: 'ó', ugrave: 'ù', uacute: 'ú',
  Egrave: 'È', Eacute: 'É', Agrave: 'À', euro: '€', laquo: '«', raquo: '»', hellip: '…', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  copy: '©', deg: '°', middot: '·', bull: '•' };
const decode = s => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&(nbsp|egrave|eacute|agrave|aacute|igrave|iacute|ograve|oacute|ugrave|uacute|Egrave|Eacute|Agrave|euro|laquo|raquo|hellip|ndash|mdash|rsquo|lsquo|rdquo|ldquo|copy|deg|middot|bull);/g, (_, n) => ENT[n])
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const tag = (x, t) => { const m = x.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'i')); return m ? m[1] : ''; };
function parseFeed(xml){
  const blocchi = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  const testa = xml.replace(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi, '');
  const fonte = decode(tag(testa, 'title'));
  return blocchi.map(b => {
    // immagine: enclosure, media:content/thumbnail, itunes:image o la prima <img> del testo
    const attr = re => { const m = b.match(re); return m ? m[1].replace(/&amp;/g, '&') : ''; };
    const corpo = tag(b, 'content:encoded') || tag(b, 'description') || tag(b, 'summary') || tag(b, 'content');
    const html = corpo.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
    let img = attr(/<enclosure[^>]*url=["']([^"']+\.(?:jpe?g|png|webp|gif|avif)[^"']*)["']/i) ||
              attr(/<enclosure[^>]*type=["']image[^>]*url=["']([^"']+)/i) ||
              attr(/<enclosure[^>]*url=["']([^"']+)["'][^>]*type=["']image/i) ||
              attr(/<media:content[^>]*url=["']([^"']+)["'][^>]*(?:medium=["']image|type=["']image)/i) ||
              attr(/<media:thumbnail[^>]*url=["']([^"']+)/i) ||
              attr(/<media:content[^>]*url=["']([^"']+\.(?:jpe?g|png|webp|gif|avif)[^"']*)/i) ||
              attr(/<itunes:image[^>]*href=["']([^"']+)/i);
    if(!img){ const m = html.match(/<img[^>]*src=["']([^"']+)/i); if(m) img = m[1].replace(/&amp;/g, '&'); }
    if(!/^https?:\/\//i.test(img)) img = '';
    const testo = decode(html).slice(0, 260);
    let link = decode(tag(b, 'link'));
    if(!link){
      const m = b.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)/i) || b.match(/<link[^>]*href=["']([^"']+)/i);
      link = m ? m[1] : '';
    }
    const d = decode(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'));
    const t = Date.parse(d);
    return { title: decode(tag(b, 'title')), link, time: isNaN(t) ? 0 : t, fonte, img, text: testo };
  });
}
H.rss = async w => {
  const feed = String(w.opts.feeds || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 8);
  if(!feed.length) throw new Error('aggiungi almeno un feed');
  const tutti = [];
  const errori = [];
  await Promise.all(feed.map(async u => {
    try{
      const r = check(await request(u, { ...tls(w), follow: true, timeout: 15000, headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*', ...basic(w.opts.username, sec(w, 'password')) } }));
      tutti.push(...parseFeed(r.text));
    }catch(e){ errori.push(u.replace(/^https?:\/\//, '').split('/')[0] + ': ' + e.message); }
  }));
  if(!tutti.length && errori.length) throw new Error(errori[0]);
  tutti.sort((a, b) => b.time - a.time);
  // la pagina "Notizie" chiede la versione estesa: piu' articoli, con immagine e testo
  const n = w.opts._full ? 60 : Math.max(1, Math.min(30, +w.opts.limit || 8));
  return {
    list: tutti.slice(0, n).map(x => ({
      title: x.title, sub: [feed.length > 1 ? x.fonte : '', x.time ? quanto(x.time) : ''].filter(Boolean).join(' · '), link: x.link,
      ...(w.opts._full ? { img: x.img, text: x.text, fonte: x.fonte, time: x.time } : {})
    })),
    note: errori.length ? 'Non raggiungibili: ' + errori.join('; ') : ''
  };
};
function quanto(t){
  const m = Math.round((Date.now() - t) / 60000);
  if(m < 1) return 'ora';
  if(m < 60) return m + ' min fa';
  const h = Math.round(m / 60);
  if(h < 24) return h + (h === 1 ? ' ora fa' : ' ore fa');
  const g = Math.round(h / 24);
  return g + (g === 1 ? ' giorno fa' : ' giorni fa');
}

/* ---- Calendario iCal (Google, iCloud, Nextcloud, Outlook...) ---- */
/* ora locale di un fuso -> istante UTC, senza bisogno di tzdata nel container */
function zoned(y, mo, d, h, mi, s, tz){
  const guess = Date.UTC(y, mo, d, h, mi, s);
  if(!tz) return guess;
  try{
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    const off = t => {
      const p = Object.fromEntries(f.formatToParts(new Date(t)).map(x => [x.type, x.value]));
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
    };
    let t = guess - off(guess);
    t = guess - off(t);
    return t;
  }catch(e){ return guess; }
}
function icsDate(val, params, defTz){
  const m = String(val).match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);
  if(!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if(h === undefined || /VALUE=DATE(?!-)/.test(params)) return { allDay: true, y: +y, m: +mo - 1, d: +d, h: 0, mi: 0, s: 0 };
  const tzm = params.match(/TZID=([^;:]+)/);
  return { allDay: false, y: +y, m: +mo - 1, d: +d, h: +h, mi: +mi, s: +s, tz: z ? 'UTC' : (tzm ? tzm[1].replace(/^"|"$/g, '') : defTz) };
}
const toTime = c => c.allDay ? Date.UTC(c.y, c.m, c.d) : (c.tz === 'UTC' ? Date.UTC(c.y, c.m, c.d, c.h, c.mi, c.s) : zoned(c.y, c.m, c.d, c.h, c.mi, c.s, c.tz));
function addDays(c, n){ const t = new Date(Date.UTC(c.y, c.m, c.d + n)); return { ...c, y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() }; }
function addMonths(c, n){ const t = new Date(Date.UTC(c.y, c.m + n, 1)); return { ...c, y: t.getUTCFullYear(), m: t.getUTCMonth() }; }
const DOW = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function parseIcs(text, from, to, defTz){
  const righe = text.replace(/\r\n[ \t]|\n[ \t]/g, '').split(/\r?\n/);
  const eventi = [];
  let ev = null;
  for(const r of righe){
    if(r === 'BEGIN:VEVENT'){ ev = { exdates: [] }; continue; }
    if(r === 'END:VEVENT'){ if(ev) eventi.push(ev); ev = null; continue; }
    if(!ev) continue;
    const i = r.indexOf(':'); if(i < 0) continue;
    const testa = r.slice(0, i), val = r.slice(i + 1);
    const [nome, ...pp] = testa.split(';'); const params = pp.join(';');
    if(nome === 'DTSTART') ev.start = icsDate(val, params, defTz);
    else if(nome === 'DTEND') ev.end = icsDate(val, params, defTz);
    else if(nome === 'SUMMARY') ev.title = val.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/gi, ' ');
    else if(nome === 'LOCATION') ev.where = val.replace(/\\,/g, ',').replace(/\\n/gi, ' ');
    else if(nome === 'RRULE') ev.rrule = Object.fromEntries(val.split(';').map(x => x.split('=')));
    else if(nome === 'EXDATE') val.split(',').forEach(v => { const c = icsDate(v, params, defTz); if(c) ev.exdates.push(toTime(c)); });
    else if(nome === 'RECURRENCE-ID') ev.recId = true;
    else if(nome === 'STATUS') ev.status = val;
  }
  const out = [];
  for(const e of eventi){
    if(!e.start || e.status === 'CANCELLED') continue;
    const dur = e.end ? toTime(e.end) - toTime(e.start) : (e.start.allDay ? 864e5 : 0);
    const push = c => {
      const t = toTime(c);
      if(e.exdates.includes(t)) return;
      if(t + Math.max(dur, 1) <= from || t >= to) return;
      out.push({ title: e.title || '(senza titolo)', where: e.where || '', allDay: c.allDay, start: t, end: t + dur });
    };
    if(!e.rrule){ push(e.start); continue; }
    const R = e.rrule, step = Math.max(1, +R.INTERVAL || 1);
    const until = R.UNTIL ? toTime(icsDate(R.UNTIL, '', 'UTC')) : Infinity;
    const max = +R.COUNT || Infinity;
    const giorni = R.BYDAY ? R.BYDAY.split(',').map(x => DOW[x.slice(-2)]).filter(x => x != null) : null;
    const t0 = toTime(e.start);
    let c = e.start, n = 0, giri = 0;
    if(R.FREQ === 'WEEKLY' && giorni){
      // settimane che partono dal lunedi': in ognuna, i giorni indicati in ordine
      const dow0 = new Date(Date.UTC(c.y, c.m, c.d)).getUTCDay();
      c = addDays(c, -((dow0 + 6) % 7));
      const ordine = giorni.map(g => (g + 6) % 7).sort((a, b) => a - b);
      if(!R.COUNT){                                   // salto le settimane gia' passate
        const k = Math.floor((from - toTime(c)) / (7 * step * 864e5)) - 1;
        if(k > 0) c = addDays(c, k * 7 * step);
      }
      while(giri++ < 2000 && n < max){
        if(toTime(c) > until || toTime(c) >= to) break;
        for(const off of ordine){
          const cc = addDays(c, off), tt = toTime(cc);
          if(tt < t0) continue;
          if(tt > until || n >= max) break;
          n++; push(cc);
        }
        c = addDays(c, 7 * step);
      }
      continue;
    }
    if(!R.COUNT && (R.FREQ === 'DAILY' || R.FREQ === 'WEEKLY')){
      const per = (R.FREQ === 'DAILY' ? 1 : 7) * step;
      const k = Math.floor((from - t0) / (per * 864e5)) - 1;
      if(k > 0) c = addDays(c, k * per);
    }
    while(giri++ < 4000 && n < max){
      const t = toTime(c);
      if(t > until || t >= to) break;
      n++; push(c);
      if(R.FREQ === 'DAILY') c = addDays(c, step);
      else if(R.FREQ === 'WEEKLY') c = addDays(c, 7 * step);
      else if(R.FREQ === 'MONTHLY') c = { ...addMonths(c, step), d: e.start.d };
      else if(R.FREQ === 'YEARLY') c = { ...c, y: c.y + step };
      else break;
    }
  }
  return out;
}
/* Indirizzi di Nextcloud che aprono una pagina invece del file: li correggo.
     .../remote.php/dav/calendars/UTENTE/CAL          -> ...?export
     .../apps/calendar/p/CODICE  (o /embed/CODICE)    -> .../remote.php/dav/public-calendars/CODICE?export
   L'indirizzo scritto dall'utente resta comunque l'ultimo tentativo. */
function icsCandidates(u){
  const out = [];
  try{
    const x = new URL(u);
    const m = x.pathname.match(/^(.*?)(?:\/index\.php)?\/apps\/calendar\/(?:p|embed)\/([^/?#]+)/);
    if(m) out.push(`${x.origin}${m[1]}/remote.php/dav/public-calendars/${m[2]}?export`);
    if(/\/remote\.php\/dav\/(calendars|public-calendars)\//.test(x.pathname) && !x.searchParams.has('export')){
      const q = x.search ? x.search + '&export' : '?export', p = x.pathname.replace(/\/+$/, '');
      out.push(x.origin + p + '/' + q, x.origin + p + q);
    }
  }catch(e){}
  out.push(u);
  return [...new Set(out)];
}
const icsRifiuto = (w, st) => new Error(w.opts.username
  ? 'il server del calendario rifiuta utente e password (' + st + '). Con Nextcloud usa una "password per le app" (Impostazioni personali → Sicurezza), non quella di accesso.'
  : 'il calendario e\' protetto (' + st + '): inserisci utente e password nelle impostazioni del widget, oppure usa un link pubblico di condivisione.');

/* Nextcloud senza il link giusto: con utente e password per le app chiedo io a
   Nextcloud (CalDAV) l'elenco dei calendari dell'utente e li scarico tutti.
   Basta l'indirizzo di Nextcloud, anche quello della pagina Calendario. */
function davRoot(u){
  const x = new URL(u);
  const m = x.pathname.match(/^(.*?)(?:\/index\.php|\/apps\/|\/remote\.php|\/login|\/?$)/);
  return x.origin + ((m && m[1]) || '').replace(/\/+$/, '');
}
async function discoverNextcloud(w, u, headers){
  const user = String(w.opts.username || '').trim();
  if(!user) return null;
  const base = davRoot(u) + '/remote.php/dav/calendars/' + encodeURIComponent(user) + '/';
  const r = await request(base, { ...tls(w), method: 'PROPFIND', timeout: 12000, max: 5e6,
    headers: { ...headers, Depth: '1', 'Content-Type': 'application/xml; charset=utf-8', Accept: 'application/xml, text/xml, */*' },
    body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
          '<d:prop><d:resourcetype/><d:displayname/><c:supported-calendar-component-set/></d:prop></d:propfind>' });
  if(r.status === 401 || r.status === 403) throw icsRifiuto(w, r.status);
  if(r.status !== 207) return null;                     // non e' Nextcloud (o li' non c'e' CalDAV)
  const hrefs = [];
  r.text.split(/<(?:[a-z0-9]+:)?response[\s>]/i).slice(1).forEach(blocco => {
    const tipo = (blocco.match(/resourcetype>([\s\S]*?)<\/(?:[a-z0-9]+:)?resourcetype/i) || [])[1] || '';
    if(!/<(?:[a-z0-9]+:)?calendar[\s\/>]/i.test(tipo)) return;                  // solo calendari veri
    const comp = (blocco.match(/supported-calendar-component-set>([\s\S]*?)<\/(?:[a-z0-9]+:)?supported-calendar-component-set/i) || [])[1];
    if(comp && !/VEVENT/i.test(comp)) return;                                   // liste di attivita', non eventi
    const h = (blocco.match(/<(?:[a-z0-9]+:)?href>([^<]+)</i) || [])[1];
    if(h) hrefs.push(new URL(decode(h.trim()), base).href);
  });
  if(!hrefs.length) throw new Error('Nextcloud non ha restituito calendari per l\'utente "' + user + '".');
  const testi = [];
  await Promise.all(hrefs.slice(0, 12).map(async h => {
    const c = await request(h.replace(/\/?$/, '/') + '?export', { ...tls(w), follow: true, max: 15e6, timeout: 15000, headers });
    if(c.status < 400 && /BEGIN:VCALENDAR/.test(c.text.slice(0, 4000))) testi.push(c.text);
  }));
  return testi.length ? testi : null;
}

/* Restituisce i testi iCal (uno o piu' calendari) per un indirizzo. */
async function fetchIcs(w, u){
  const headers = { Accept: 'text/calendar, */*', ...basic(w.opts.username, sec(w, 'password')) };
  let ultimo = null;
  for(const url of icsCandidates(u)){
    const r = await request(url, { ...tls(w), follow: true, max: 15e6, timeout: 12000, headers });
    if(r.status === 401 || r.status === 403){
      // pagina di Nextcloud protetta: provo comunque la ricerca dei calendari
      const trovati = await discoverNextcloud(w, u, headers).catch(() => null);
      if(trovati) return trovati;
      throw icsRifiuto(w, r.status);
    }
    if(r.status < 400 && /BEGIN:VCALENDAR/.test(r.text.slice(0, 4000))) return [r.text];
    ultimo = r;
  }
  const trovati = await discoverNextcloud(w, u, headers);
  if(trovati) return trovati;
  check(ultimo);
  const titolo = decode(tag(ultimo.text, 'title')).slice(0, 80);
  const nc = /nextcloud/i.test(titolo) || /\/apps\/calendar/.test(u);
  throw new Error('a quell\'indirizzo non c\'e\' un file iCal: e\' arrivata una pagina web' + (titolo ? ' ("' + titolo + '")' : '') + '. ' +
    (nc && !w.opts.username
      ? 'Con Nextcloud la via piu\' semplice: lascia questo indirizzo e compila Utente e Password (una "password per le app"): i calendari li trovo io.'
      : 'Serve il link di esportazione del calendario (finisce con ?export) o un link .ics.'));
}
H.ical = async w => {
  const urls = String(sec(w, 'urls') || '').split('\n').map(s => s.trim().replace(/^webcal:/i, 'https:')).filter(Boolean).slice(0, 6);
  if(!urls.length) throw new Error('aggiungi l\'indirizzo iCal del calendario');
  // versione estesa (pagina Calendario): dall'inizio del mese corrente a due mesi avanti
  const giorni = w.opts._full ? Math.max(62, +w.opts.days || 0) : Math.max(1, Math.min(60, +w.opts.days || 14));
  const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
  const inizioMese = new Date(oggi.getFullYear(), oggi.getMonth(), 1).getTime();
  const from = w.opts._full ? inizioMese - 7 * 864e5 : oggi.getTime() - 864e5, to = oggi.getTime() + (giorni + 1) * 864e5;
  const tz = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const tutti = [];
  await Promise.all(urls.map(async (u, i) => {
    const testi = await fetchIcs(w, u);
    const visti = new Set();                    // stesso evento in due calendari condivisi: una volta sola
    testi.forEach(t => parseIcs(t, from, to, tz).forEach(e => {
      const k = e.title + '|' + e.start;
      if(testi.length > 1 && visti.has(k)) return;
      visti.add(k); tutti.push({ ...e, cal: i });
    }));
  }));
  tutti.sort((a, b) => a.start - b.start);
  return { events: tutti.slice(0, w.opts._full ? 400 : 60) };
};
H.calendar = H.ical;                     // il widget Calendario usa lo stesso lettore

/* ============================================================
   Mail (IMAP)
   Un widget = una casella. Il server si collega in sola lettura
   (EXAMINE: non segna nulla come letto), prende le ultime N mail con
   mittente, oggetto, data, stato letto/non letto e un'anteprima del testo.
   Nessuna libreria: IMAP e' un protocollo a righe, basta un piccolo parser.
   ============================================================ */
const net    = require('net');
const tlsMod = require('tls');

/* connessione IMAP minima: comandi con etichetta, risposte con "letterali" {n} */
function imapOpen(o){
  return new Promise((resolve, reject) => {
    let sock, buf = Buffer.alloc(0), wait = null, tagN = 0, greet = true, chiuso = false;
    const fail = e => { if(chiuso) return; chiuso = true; try{ sock.destroy(); }catch(x){}; if(wait) wait.reject(e); else reject(e); };
    const lines = [];                       // righe logiche della risposta in corso
    let cur = null;                         // { text, lits:[Buffer] }
    const pump = () => {
      for(;;){
        if(cur && cur.need){                 // sto leggendo un letterale
          if(buf.length < cur.need) return;
          cur.lits.push(buf.subarray(0, cur.need));
          cur.text += '\u0000' + (cur.lits.length - 1) + '\u0000';
          buf = buf.subarray(cur.need); cur.need = 0;
          continue;
        }
        const i = buf.indexOf('\r\n');
        if(i < 0){ if(buf.length > 4e6) fail(new Error('risposta IMAP troppo lunga')); return; }
        const piece = buf.subarray(0, i).toString('utf8');
        buf = buf.subarray(i + 2);
        if(!cur) cur = { text: '', lits: [], need: 0 };
        const m = piece.match(/\{(\d+)\+?\}$/);
        if(m){ cur.text += piece.slice(0, -m[0].length); cur.need = +m[1]; if(cur.need === 0){ cur.lits.push(Buffer.alloc(0)); cur.text += '\u0000' + (cur.lits.length - 1) + '\u0000'; } continue; }
        cur.text += piece;
        const line = cur; cur = null;
        if(greet){
          greet = false;
          if(/^\* (OK|PREAUTH)/i.test(line.text)) resolve(api);
          else fail(new Error('il server non e\' un server IMAP (' + line.text.slice(0, 60) + ')'));
          continue;
        }
        if(!wait) continue;
        if(line.text.startsWith('+')){ sock.write('\r\n'); continue; }
        if(line.text.startsWith(wait.tag + ' ')){
          const w = wait; wait = null;
          const st = line.text.slice(w.tag.length + 1);
          if(/^OK/i.test(st)) w.resolve(lines.splice(0));
          else{ lines.length = 0; const e = new Error(st.replace(/^(NO|BAD)\s*/i, '').replace(/^\[[^\]]*\]\s*/, '') || st); e.imap = st; w.reject(e); }
        }else lines.push(line);
      }
    };
    const api = {
      cmd(c){
        return new Promise((res, rej) => {
          const t = 'A' + (++tagN);
          wait = { tag: t, resolve: res, reject: rej };
          sock.write(t + ' ' + c + '\r\n');
        });
      },
      upgrade(){                              // STARTTLS
        return new Promise((res, rej) => {
          sock.removeAllListeners('data');
          const s2 = tlsMod.connect({ socket: sock, servername: net.isIP(o.host) ? undefined : o.host, rejectUnauthorized: !o.insecure }, () => { sock = s2; attach(); res(); });
          s2.on('error', rej);
        });
      },
      close(){ chiuso = true; try{ sock.write('Z LOGOUT\r\n'); }catch(e){} setTimeout(() => { try{ sock.destroy(); }catch(e){} }, 300); }
    };
    const attach = () => {
      sock.on('data', d => { buf = Buffer.concat([buf, d]); try{ pump(); }catch(e){ fail(e); } });
      sock.on('error', e => fail(new Error(nicer(e).replace(' HTTPS', '').replace('"Ignora il certificato"', '"Ignora il certificato"'))));
      sock.on('close', () => fail(new Error('il server IMAP ha chiuso la connessione')));
    };
    const opt = { host: o.host, port: o.port, timeout: o.timeout };
    sock = o.security === 'ssl'
      ? tlsMod.connect({ ...opt, servername: net.isIP(o.host) ? undefined : o.host, rejectUnauthorized: !o.insecure })
      : net.connect(opt);
    sock.setTimeout(o.timeout, () => fail(new Error('nessuna risposta dal server IMAP (tempo scaduto)')));
    attach();
  });
}

/* parser delle risposte IMAP: atomi, "stringhe", letterali, (liste), NIL */
function imapParse(text, lits){
  let i = 0;
  const ws = () => { while(text[i] === ' ') i++; };
  const val = () => {
    ws();
    const c = text[i];
    if(c === '('){ i++; const out = []; for(;;){ ws(); if(text[i] === ')'){ i++; return out; } if(i >= text.length) return out; out.push(val()); } }
    if(c === '"'){
      i++; let s = '';
      while(i < text.length && text[i] !== '"'){ if(text[i] === '\\') i++; s += text[i++]; }
      i++; return s;
    }
    if(c === '\u0000'){ const j = text.indexOf('\u0000', i + 1); const n = +text.slice(i + 1, j); i = j + 1; return lits[n]; }
    let s = '';
    // gli atomi possono contenere [..] (BODY[TEXT]<0>) : li tengo insieme
    while(i < text.length && !/[ ()]/.test(text[i])){
      if(text[i] === '['){ const j = text.indexOf(']', i); s += text.slice(i, j + 1); i = j + 1; continue; }
      s += text[i++];
    }
    return s.toUpperCase() === 'NIL' ? null : s;
  };
  const out = [];
  while(i < text.length){ const before = i; out.push(val()); if(i === before) i++; }
  return out;
}
const asStr = v => v == null ? '' : Buffer.isBuffer(v) ? v.toString('utf8') : String(v);
const imapQ = s => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

/* =?utf-8?B?...?=  e  =?iso-8859-1?Q?...?= */
function charsetDecode(bytes, cs){
  cs = String(cs || 'utf-8').toLowerCase().replace(/^(x-|cp)/, m => m === 'cp' ? 'windows-' : '');
  if(cs === 'us-ascii' || cs === 'ascii') cs = 'utf-8';
  try{ return new TextDecoder(cs).decode(bytes); }catch(e){ return Buffer.from(bytes).toString('latin1'); }
}
function mimeWords(s){
  return String(s || '').replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, cs, enc, t) => {
    const bytes = /b/i.test(enc) ? Buffer.from(t, 'base64')
      : Buffer.from(t.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
    return charsetDecode(bytes, cs.split('*')[0]);
  });
}
function qpDecode(s){
  return Buffer.from(String(s).replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
}
const stripHtml = h => decode(String(h)
  .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, ' ')
  .replace(/<[^>]+>/g, ' '));

/* anteprima del testo dal primo pezzo del corpo (anche multipart) */
function mailPreview(raw, topType){
  if(!raw || !raw.length) return '';
  let s = raw.toString('latin1');
  let headers = '', body = s;
  const bnd = (topType.match(/boundary="?([^";\s]+)"?/i) || [])[1] || (s.match(/^--([^\r\n]{6,})\r?\n/) || [])[1];
  if(bnd){
    // il primo pezzo testo (meglio text/plain), anche dentro un multipart annidato
    const parti = s.split('--' + bnd).slice(1);
    let scelta = null;
    for(const p of parti){
      const k = p.search(/\r?\n\r?\n/);
      if(k < 0) continue;
      const h = p.slice(0, k), b = p.slice(k).replace(/^\r?\n\r?\n/, '');
      if(/content-type:\s*multipart\//i.test(h)){ const x = mailPreview(Buffer.from(b, 'latin1'), h); if(x) return x; continue; }
      if(/content-type:\s*text\/plain/i.test(h) || (!/content-type/i.test(h) && !scelta)){ scelta = [h, b]; break; }
      if(/content-type:\s*text\/html/i.test(h) && !scelta) scelta = [h, b];
    }
    if(!scelta) return '';
    [headers, body] = scelta;
  }else headers = topType;
  const enc = (headers.match(/content-transfer-encoding:\s*([\w-]+)/i) || [])[1] || '';
  const cs = (headers.match(/charset="?([^";\s]+)"?/i) || [])[1] || 'utf-8';
  let bytes;
  if(/base64/i.test(enc)){ const clean = body.replace(/[^A-Za-z0-9+/=]/g, ''); bytes = Buffer.from(clean.slice(0, clean.length - clean.length % 4), 'base64'); }
  else if(/quoted/i.test(enc)) bytes = qpDecode(body);
  else bytes = Buffer.from(body, 'latin1');
  let t = charsetDecode(bytes, cs);
  if(/text\/html/i.test(headers) || /^\s*<(!doctype|html|div|table|p)\b/i.test(t)) t = stripHtml(t);
  return t.replace(/^>.*$/gm, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
}

const MAIL_PRESET = {                 // impostazioni note: chi sceglie il provider non deve sapere host e porta
  gmail:   { host: 'imap.gmail.com', web: 'https://mail.google.com/' },
  outlook: { host: 'outlook.office365.com', web: 'https://outlook.live.com/mail/' },
  icloud:  { host: 'imap.mail.me.com', web: 'https://www.icloud.com/mail' },
  yahoo:   { host: 'imap.mail.yahoo.com', web: 'https://mail.yahoo.com/' },
  libero:  { host: 'imapmail.libero.it', web: 'https://mail1.libero.it/' },
  gmx:     { host: 'imap.gmx.com', web: 'https://www.gmx.com/' },
  aruba:   { host: 'imaps.aruba.it', web: 'https://webmail.aruba.it/' },
  tim:     { host: 'imap.tim.it', web: 'https://mail.tim.it/' }
};

H.mail = async w => {
  const o = w.opts || {};
  const pre = MAIL_PRESET[o.provider] || {};
  const host = String(o.host || pre.host || '').trim().replace(/^imaps?:\/\//i, '').replace(/\/.*$/, '');
  const user = String(o.username || (w.secret && w.secret.grefresh && w.secret.gemail) || '').trim();
  const pass = sec(w, 'password');
  if(!host) throw new Error('scegli il provider o scrivi il server IMAP');
  const google = !!(w.secret && w.secret.grefresh);         // collegata con "Accedi con Google"
  if(!user || (!pass && !google)) throw new Error(/gmail/i.test(host) || o.provider === 'gmail'
    ? 'casella non collegata: apri le impostazioni e premi "Accedi con Google" (oppure usa una password per le app)'
    : 'mancano utente e password della casella');
  const token = google ? await googleAccessToken(w) : null;
  const [h, p] = host.split(/:(?=\d+$)/);
  const security = o.security || 'ssl';
  const port = +o.port || +p || (security === 'ssl' ? 993 : 143);
  const conn = await imapOpen({ host: h, port, security, insecure: !!o.insecure, timeout: 15000 });
  try{
    if(security === 'starttls'){ await conn.cmd('STARTTLS'); await conn.upgrade(); }
    try{
      if(token) await conn.cmd('AUTHENTICATE XOAUTH2 ' + Buffer.from('user=' + user + '\x01auth=Bearer ' + token + '\x01\x01').toString('base64'));
      else await conn.cmd('LOGIN ' + imapQ(user) + ' ' + imapQ(pass));
    }
    catch(e){
      if(token){ googleTokens.delete(w.secret.grefresh); throw new Error('Gmail ha rifiutato l\'accesso con Google (' + e.message.slice(0, 80) + '): premi di nuovo "Accedi con Google" nelle impostazioni della casella.'); }
      const gm = /gmail|google/i.test(h), ms = /outlook|office365|hotmail/i.test(h);
      throw new Error('accesso rifiutato (' + e.message.slice(0, 80) + '). ' +
        (gm ? 'Con Gmail serve una "password per le app" (account Google → Sicurezza → Verifica in due passaggi → Password per le app) e IMAP attivo.'
          : ms ? 'Outlook/Hotmail non accetta piu\' la password normale via IMAP per molti account: serve una password per le app.'
          : 'Controlla utente e password; molti provider vogliono una "password per le app".'));
    }
    const box = String(o.mailbox || 'INBOX').trim() || 'INBOX';
    let unseen = null;
    try{
      const st = await conn.cmd('STATUS ' + imapQ(box) + ' (MESSAGES UNSEEN)');
      const m = st.map(l => l.text).join(' ').match(/UNSEEN (\d+)/i);
      if(m) unseen = +m[1];
    }catch(e){}
    const ex = await conn.cmd('EXAMINE ' + imapQ(box));
    const tot = +(((ex.map(l => l.text).join('\n')).match(/^\* (\d+) EXISTS/im) || [])[1] || 0);
    const n = w.opts._full ? 40 : Math.max(1, Math.min(15, +o.limit || 5));
    const mails = [];
    if(tot > 0){
      const from = Math.max(1, tot - n + 1);
      const res = await conn.cmd(`FETCH ${from}:${tot} (UID FLAGS INTERNALDATE ENVELOPE BODY.PEEK[HEADER.FIELDS (CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] BODY.PEEK[TEXT]<0.6000>)`);
      res.forEach(l => {
        const m = l.text.match(/^\* (\d+) FETCH /i);
        if(!m) return;
        const parts = imapParse(l.text.slice(m[0].length), l.lits)[0];
        if(!Array.isArray(parts)) return;
        const kv = {};
        for(let i = 0; i + 1 < parts.length; i += 2) kv[String(parts[i]).toUpperCase().replace(/<\d+>$/, '')] = parts[i + 1];
        const env = kv.ENVELOPE || [];
        const addr = a => Array.isArray(a) && Array.isArray(a[0]) ? { name: mimeWords(asStr(a[0][0])), email: asStr(a[0][2]) + (a[0][3] ? '@' + asStr(a[0][3]) : '') } : { name: '', email: '' };
        const da = addr(env[2]);
        const flags = (kv.FLAGS || []).map(x => String(x).toLowerCase());
        const hdrKey = Object.keys(kv).find(k => k.startsWith('BODY[HEADER'));
        const ct = asStr(hdrKey && kv[hdrKey]).replace(/\r?\n\s+/g, ' ');
        const t = Date.parse(asStr(kv.INTERNALDATE)) || Date.parse(asStr(env[0])) || 0;
        let preview = '';
        try{ preview = mailPreview(kv['BODY[TEXT]'], ct); }catch(e){}
        mails.push({
          seq: +m[1], uid: +kv.UID || 0, time: t,
          subject: mimeWords(asStr(env[1])).replace(/\s+/g, ' ').trim() || '(senza oggetto)',
          from: da.name || da.email, email: da.email,
          unread: !flags.includes('\\seen'), flagged: flags.includes('\\flagged'),
          attach: /multipart\/(mixed|related)/i.test(ct),
          preview, msgid: asStr(env[9]).replace(/^<|>$/g, '')
        });
      });
    }
    mails.sort((a, b) => b.time - a.time);
    const web = safeWeb(o.web) || pre.web || '';
    const gmail = /gmail\.com$/i.test(h);
    mails.forEach(x => {
      x.link = gmail && x.msgid ? 'https://mail.google.com/mail/u/' + encodeURIComponent(user) + '/#search/rfc822msgid%3A' + encodeURIComponent(x.msgid) : web;
      delete x.msgid; delete x.seq;
    });
    if(unseen == null) unseen = mails.filter(x => x.unread).length;
    return { account: w.title || o.label || user, email: user, unseen, total: tot, web, mails };
  }finally{ conn.close(); }
};
const safeWeb = u => /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';

/* ============================================================
   Stato delle app e risorse del server
   ============================================================ */
function appsOf(cfg){
  const out = [];
  const add = it => { if(it && it.type !== 'divider' && it.type !== 'folder' && it.url && /^https?:\/\//i.test(it.url)) out.push(it); };
  for(const it of (cfg && cfg.items) || []){ add(it); if(it.type === 'folder') (it.items || []).forEach(add); }
  for(const it of (cfg && cfg.library) || []) add(it);           // app che stanno solo nella Libreria
  for(const it of (cfg && cfg.dock) || []) add(it);
  return out;
}
let statusCache = { t: 0, data: null, busy: null };
async function status(cfg){
  if(statusCache.data && Date.now() - statusCache.t < 25000) return statusCache.data;
  if(statusCache.busy) return statusCache.busy;
  statusCache.busy = (async () => {
    const perUrl = new Map();
    for(const a of appsOf(cfg)){
      const u = a.url.trim();
      if(!perUrl.has(u)) perUrl.set(u, []);
      perUrl.get(u).push(a.id);
    }
    const out = {};
    await Promise.all([...perUrl].map(async ([u, ids]) => {
      const t0 = Date.now();
      let r;
      try{
        const x = await request(u, { insecure: true, timeout: 5000, max: 2e6, headers: { Accept: 'text/html,*/*' } });
        r = { ok: x.status < 500, code: x.status, ms: Date.now() - t0 };
      }catch(e){ r = { ok: false, error: e.message, ms: Date.now() - t0 }; }
      ids.forEach(id => out[id] = r);
    }));
    statusCache = { t: Date.now(), data: out, busy: null };
    return out;
  })();
  try{ return await statusCache.busy; } finally { statusCache.busy = null; }
}

let lastCpu = null;
function cpuPct(){
  const c = os.cpus().reduce((a, x) => { const t = x.times; a.idle += t.idle; a.tot += t.user + t.nice + t.sys + t.idle + t.irq; return a; }, { idle: 0, tot: 0 });
  let p;
  if(lastCpu && c.tot > lastCpu.tot) p = (1 - (c.idle - lastCpu.idle) / (c.tot - lastCpu.tot)) * 100;
  else p = Math.min(100, os.loadavg()[0] / Math.max(1, os.cpus().length) * 100);
  lastCpu = c;
  return Math.max(0, Math.min(100, p));
}
function memInfo(){
  try{
    const t = fs.readFileSync('/proc/meminfo', 'utf8');
    const v = k => +((t.match(new RegExp('^' + k + ':\\s+(\\d+)', 'm')) || [])[1] || 0) * 1024;
    const tot = v('MemTotal'), av = v('MemAvailable');
    if(tot) return { total: tot, used: tot - av };
  }catch(e){}
  return { total: os.totalmem(), used: os.totalmem() - os.freemem() };
}
function temp(){
  try{
    let max = null;
    for(const z of fs.readdirSync('/sys/class/thermal')){
      if(!z.startsWith('thermal_zone')) continue;
      const v = +fs.readFileSync(`/sys/class/thermal/${z}/temp`, 'utf8') / 1000;
      if(v > 0 && v < 150 && (max == null || v > max)) max = v;
    }
    return max;
  }catch(e){ return null; }
}
function system(dataDir){
  const mem = memInfo();
  const dischi = [];
  for(const [nome, p] of [['Sistema', '/'], ['Dati', dataDir]]){
    try{
      const s = fs.statfsSync(p);
      const tot = s.blocks * s.bsize, free = s.bavail * s.bsize;
      if(tot && !dischi.some(d => d.total === tot && d.used === tot - free)) dischi.push({ name: nome, total: tot, used: tot - free });
    }catch(e){}
  }
  return {
    host: os.hostname(), cores: os.cpus().length, cpu: cpuPct(), load: os.loadavg(),
    mem, disks: dischi, temp: temp(), uptime: os.uptime(),
    fmt: { mem: bytes(mem.used) + ' / ' + bytes(mem.total), disks: dischi.map(d => bytes(d.used) + ' / ' + bytes(d.total)) }
  };
}

/* ============================================================
   Punto d'ingresso per server.js
   ============================================================ */
const cache = new Map();                 // risultati recenti per widget, per non martellare i servizi

async function handle(rotta, cfg, dataDir, full){
  googleCfg = () => cfg;
  if(rotta === '/api/status') return status(cfg);
  if(rotta === '/api/system') return system(dataDir);
  const m = rotta.match(/^\/api\/widget\/([A-Za-z0-9_-]{1,40})$/);
  if(!m) return null;
  const w = ((cfg && cfg.widgets) || []).find(x => x && x.id === m[1]);
  if(!w) return { ok: false, error: 'widget non trovato: salva e riprova' };
  const fn = H[w.type];
  if(!fn) return { ok: false, error: 'questo widget non usa il server' };
  const firma = JSON.stringify([w.type, w.opts, w.secret, !!full]);
  const ck = w.id + (full ? ':full' : '');
  const c = cache.get(ck);
  if(c && c.firma === firma && Date.now() - c.t < 10000) return c.out;
  let out;
  try{ out = { ok: true, data: await fn({ ...w, opts: { ...(w.opts || {}), _full: !!full }, secret: w.secret || {} }) }; }
  catch(e){ out = { ok: false, error: e.message || String(e) }; }
  cache.set(ck, { t: Date.now(), firma, out });
  return out;
}


/* ============================================================
   Accedi con Google (OAuth 2.0) per Gmail
   La dashboard non ha un'app Google "sua": l'utente crea un client OAuth
   nel proprio progetto Google Cloud e ne scrive Client ID e secret nella
   casella. Il login restituisce un "refresh token" che resta sul server
   (widget.secret.grefresh) e serve a chiedere a Google, ogni ora, un
   token d'accesso per IMAP (XOAUTH2). La password di Google non passa mai
   dalla dashboard.
   ============================================================ */
const G_AUTH  = process.env.GOOGLE_AUTH_URL  || 'https://accounts.google.com/o/oauth2/v2/auth';
const G_TOKEN = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const G_SCOPE = 'openid email https://mail.google.com/';
const googleStates = new Map();            // state -> { wid, redirect, t }
const googleTokens = new Map();            // refresh token -> { token, exp }
let googleCfg = () => null;                // la configurazione corrente (la imposta chi chiama)

/* client ID e secret: quelli della casella, altrimenti di un'altra casella con lo stesso client */
function googleClient(cfg, w){
  const id = String((w.opts && w.opts.gclient) || '').trim();
  if(!id) return null;
  let secret = w.secret && w.secret.gsecret;
  if(!secret || secret === KEEP){
    const altra = ((cfg && cfg.widgets) || []).find(x => x && x.opts && String(x.opts.gclient || '').trim() === id && x.secret && x.secret.gsecret && x.secret.gsecret !== KEEP);
    secret = altra && altra.secret.gsecret;
  }
  return secret ? { id, secret } : null;
}
const formPost = (u, params) => request(u, { method: 'POST', timeout: 12000,
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
  body: new URLSearchParams(params).toString() });
const asJson = r => { try{ return JSON.parse(r.text); }catch(e){ return {}; } };

async function googleAccessToken(w){
  const rt = w.secret.grefresh;
  const c = googleTokens.get(rt);
  if(c && c.exp > Date.now() + 60e3) return c.token;
  const cl = googleClient(googleCfg(), w);
  if(!cl) throw new Error('mancano Client ID e Client secret di Google nelle impostazioni della casella');
  const r = await formPost(G_TOKEN, { client_id: cl.id, client_secret: cl.secret, refresh_token: rt, grant_type: 'refresh_token' });
  const j = asJson(r);
  if(r.status !== 200 || !j.access_token){
    if(j.error === 'invalid_grant') throw new Error('l\'accesso a Google e\' scaduto o e\' stato revocato: premi di nuovo "Accedi con Google". Se succede ogni settimana, nel progetto Google Cloud pubblica l\'app ("In produzione"): in modalita\' di prova Google fa scadere l\'accesso dopo 7 giorni.');
    throw new Error('Google non rinnova l\'accesso (' + (j.error_description || j.error || r.status) + ')');
  }
  googleTokens.set(rt, { token: j.access_token, exp: Date.now() + (+j.expires_in || 3600) * 1000 });
  return j.access_token;
}

/* scambio del codice di Google con i token; salva il refresh token nella casella */
async function googleExchange(cfg, st, code, save){
  const w = ((cfg && cfg.widgets) || []).find(x => x && x.id === st.wid);
  if(!w) throw new Error('casella non trovata: salvala e riprova');
  const cl = googleClient(cfg, w);
  if(!cl) throw new Error('mancano Client ID e Client secret di Google');
  const r = await formPost(G_TOKEN, { code, client_id: cl.id, client_secret: cl.secret, redirect_uri: st.redirect, grant_type: 'authorization_code' });
  const j = asJson(r);
  if(r.status !== 200 || !j.access_token) throw new Error('Google non ha accettato il codice (' + (j.error_description || j.error || r.status) + ')');
  if(!j.refresh_token) throw new Error('Google non ha dato un accesso permanente: in myaccount.google.com/permissions rimuovi l\'accesso dell\'app e riprova');
  let email = '';
  try{ email = JSON.parse(Buffer.from(String(j.id_token).split('.')[1], 'base64url').toString('utf8')).email || ''; }catch(e){}
  w.secret = { ...(w.secret || {}), grefresh: j.refresh_token };
  if(!w.secret.gsecret || w.secret.gsecret === KEEP) w.secret.gsecret = cl.secret;
  w.opts = { ...(w.opts || {}), auth: 'google', provider: 'gmail' };
  if(email){ w.opts.username = email; w.secret.gemail = email; }
  googleTokens.set(j.refresh_token, { token: j.access_token, exp: Date.now() + (+j.expires_in || 3600) * 1000 });
  save(cfg);
  cache.clear();
  return { email };
}
const pulisciStati = () => { const t = Date.now(); for(const [k, v] of googleStates) if(t - v.t > 15 * 60e3) googleStates.delete(k); };

/* rotte /api/oauth/google/... chiamate da server.js.
   Restituisce { json, status } oppure { redirect }, o null se la rotta non e' sua. */
async function googleRoute(url, body, cfg, save){
  const rotta = url.pathname;
  googleCfg = () => cfg;
  if(rotta === '/api/oauth/google/start'){
    let b = {}; try{ b = JSON.parse(body || '{}'); }catch(e){}
    const w = ((cfg && cfg.widgets) || []).find(x => x && x.id === b.w);
    if(!w) return { status: 400, json: { ok: false, error: 'casella non trovata: salvala e riprova' } };
    if(!googleClient(cfg, w)) return { status: 400, json: { ok: false, error: 'scrivi Client ID e Client secret di Google' } };
    const redirect = String(b.redirect || '');
    if(!(redirect === 'http://localhost' || /^https?:\/\/[^/?#]+(\/[^?#]*)?\/api\/oauth\/google\/callback$/.test(redirect)))
      return { status: 400, json: { ok: false, error: 'indirizzo di ritorno non valido' } };
    pulisciStati();
    const state = require('crypto').randomBytes(18).toString('base64url');
    googleStates.set(state, { wid: w.id, redirect, t: Date.now() });
    const q = new URLSearchParams({ client_id: String(w.opts.gclient).trim(), redirect_uri: redirect, response_type: 'code', scope: G_SCOPE,
      access_type: 'offline', prompt: 'consent', state });
    if(/@/.test(w.opts.username || '')) q.set('login_hint', w.opts.username);
    return { json: { ok: true, url: G_AUTH + '?' + q.toString(), state } };
  }
  // ritorno automatico da Google (dashboard in https o su localhost)
  if(rotta === '/api/oauth/google/callback'){
    const sid = url.searchParams.get('state') || '';
    const st = googleStates.get(sid);
    const base = st ? st.redirect.replace(/api\/oauth\/google\/callback$/, '') : '/';
    if(!st) return { redirect: base + '?google_error=' + encodeURIComponent('richiesta scaduta: riprova') };
    googleStates.delete(sid);
    if(url.searchParams.get('error')) return { redirect: base + '?google_error=' + encodeURIComponent('Google ha risposto: ' + url.searchParams.get('error')) };
    try{
      const r = await googleExchange(cfg, st, url.searchParams.get('code') || '', save);
      return { redirect: base + '?google=ok&email=' + encodeURIComponent(r.email) };
    }catch(e){ return { redirect: base + '?google_error=' + encodeURIComponent(e.message) }; }
  }
  // ritorno "a mano": l'utente incolla l'indirizzo http://localhost/?code=... della pagina finale
  if(rotta === '/api/oauth/google/finish'){
    let b = {}; try{ b = JSON.parse(body || '{}'); }catch(e){}
    let code = '', state = String(b.state || '');
    const testo = String(b.url || '').trim();
    try{
      const u = new URL(testo);
      if(u.searchParams.get('error')) return { status: 400, json: { ok: false, error: 'Google ha risposto: ' + u.searchParams.get('error') } };
      code = u.searchParams.get('code') || '';
      state = u.searchParams.get('state') || state;
    }catch(e){ code = testo; }
    const st = googleStates.get(state);
    if(!st) return { status: 400, json: { ok: false, error: 'richiesta scaduta o indirizzo incompleto: premi di nuovo "Accedi con Google"' } };
    if(!code) return { status: 400, json: { ok: false, error: 'nell\'indirizzo incollato non c\'e\' il codice di Google (deve contenere "code=")' } };
    try{
      const r = await googleExchange(cfg, st, code, save);
      googleStates.delete(state);
      return { json: { ok: true, email: r.email } };
    }catch(e){ return { status: 400, json: { ok: false, error: e.message } }; }
  }
  return null;
}

module.exports = { googleRoute, handle, scrubSecrets, mergeSecrets, parseIcs, parseFeed, KEEP };
