/* ============================================================
   Dashboard - server per il container

   Fa due cose:
     1. serve i file statici (index.html e assets/)
     2. espone una piccola API per tenere la configurazione sul
        server invece che nel browser, cosi' la dashboard e' la
        stessa da qualsiasi dispositivo.

   Nessuna dipendenza: solo i moduli di Node.

   Variabili d'ambiente:
     PORT        porta di ascolto            (default 8787)
     PUBLIC_DIR  cartella dei file statici   (default ./public, o la cartella dello script)
     DATA_DIR    dove salvare i dati         (default ./data)
   ============================================================ */
'use strict';

const http = require('http');
const fs   = require('fs');
const path = require('path');

const PORT   = Number(process.env.PORT || 8787);
const PUBLIC = process.env.PUBLIC_DIR ||
  (fs.existsSync(path.join(__dirname, 'public')) ? path.join(__dirname, 'public') : __dirname);
const DATA   = process.env.DATA_DIR || path.join(__dirname, 'data');
const FILES  = path.join(DATA, 'files');
const CONFIG = path.join(DATA, 'config.json');
const BACKUP = path.join(DATA, 'config.bak.json');
const MAX_BODY = 24 * 1024 * 1024;          // 24 MB: sfondi generosi inclusi

fs.mkdirSync(FILES, { recursive: true });

const MIME = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.js':'application/javascript; charset=utf-8', '.json':'application/json; charset=utf-8',
  '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg',
  '.gif':'image/gif', '.webp':'image/webp', '.ico':'image/x-icon', '.txt':'text/plain; charset=utf-8',
  '.woff':'font/woff', '.woff2':'font/woff2', '.ttf':'font/ttf', '.map':'application/json'
};

const send = (res, code, type, body) => {
  res.writeHead(code, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-cache'
  });
  res.end(body);
};
const json = (res, code, obj) => send(res, code, 'application/json; charset=utf-8', JSON.stringify(obj));

function readBody(req, limite = MAX_BODY){
  return new Promise((risolvi, rifiuta) => {
    let dati = '', size = 0;
    req.on('data', c => {
      size += c.length;
      if(size > limite){ rifiuta(new Error('corpo troppo grande')); req.destroy(); return; }
      dati += c;
    });
    req.on('end', () => risolvi(dati));
    req.on('error', rifiuta);
  });
}

/* le chiavi dei file arrivano dal browser: niente percorsi, solo nomi semplici */
const chiaveValida = k => /^[A-Za-z0-9_.-]{1,90}$/.test(k) && k.indexOf('..') < 0;

async function api(req, res, url){
  const rotta = url.pathname;

  if(rotta === '/api/health'){
    return json(res, 200, { ok: true, config: fs.existsSync(CONFIG) });
  }

  if(rotta === '/api/config'){
    if(req.method === 'GET'){
      if(!fs.existsSync(CONFIG)) return json(res, 204, {});
      return send(res, 200, 'application/json; charset=utf-8', fs.readFileSync(CONFIG, 'utf8'));
    }
    if(req.method === 'POST' || req.method === 'PUT'){
      const corpo = await readBody(req);
      try{ JSON.parse(corpo); }catch(e){ return json(res, 400, { errore: 'JSON non valido' }); }
      if(fs.existsSync(CONFIG)) fs.copyFileSync(CONFIG, BACKUP);   // una copia della versione precedente
      fs.writeFileSync(CONFIG, corpo);
      return json(res, 200, { ok: true, salvato: new Date().toISOString() });
    }
    if(req.method === 'DELETE'){
      if(fs.existsSync(CONFIG)) fs.unlinkSync(CONFIG);
      return json(res, 200, { ok: true });
    }
  }

  /* immagini caricate dall'utente (sfondi e icone), salvate come data URL */
  if(rotta === '/api/files' && req.method === 'GET'){
    const out = {};
    for(const nome of fs.readdirSync(FILES)){
      out[nome] = fs.readFileSync(path.join(FILES, nome), 'utf8');
    }
    return json(res, 200, out);
  }
  if(rotta.startsWith('/api/files/')){
    const chiave = decodeURIComponent(rotta.slice('/api/files/'.length));
    if(!chiaveValida(chiave)) return json(res, 400, { errore: 'chiave non valida' });
    const dove = path.join(FILES, chiave);
    if(req.method === 'PUT' || req.method === 'POST'){
      fs.writeFileSync(dove, await readBody(req));
      return json(res, 200, { ok: true });
    }
    if(req.method === 'GET'){
      if(!fs.existsSync(dove)) return json(res, 404, { errore: 'non trovato' });
      return send(res, 200, 'text/plain; charset=utf-8', fs.readFileSync(dove, 'utf8'));
    }
    if(req.method === 'DELETE'){
      if(fs.existsSync(dove)) fs.unlinkSync(dove);
      return json(res, 200, { ok: true });
    }
  }

  return json(res, 404, { errore: 'rotta sconosciuta' });
}

function statico(req, res, url){
  let rel = decodeURIComponent(url.pathname);
  if(rel === '/' || rel === '') rel = '/index.html';
  const dove = path.resolve(PUBLIC, '.' + rel);
  if(!dove.startsWith(path.resolve(PUBLIC))) return send(res, 403, 'text/plain', 'vietato');
  fs.stat(dove, (err, st) => {
    if(err || !st.isFile()) return send(res, 404, 'text/plain; charset=utf-8', '404 - non trovato');
    const tipo = MIME[path.extname(dove).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
    fs.createReadStream(dove).pipe(res);
  });
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const gestisci = url.pathname.startsWith('/api/')
    ? api(req, res, url).catch(e => json(res, 500, { errore: String(e.message || e) }))
    : Promise.resolve(statico(req, res, url));
  gestisci.catch(() => {});
}).listen(PORT, () => {
  console.log('Dashboard in ascolto sulla porta ' + PORT);
  console.log('  file statici: ' + PUBLIC);
  console.log('  dati:         ' + DATA);
});
