# Dashboard (stile UmbrelOS)

Pagina di avvio per le app del tuo server: griglia di icone, cartelle in stile macOS,
dock personalizzabile, sfondo a piacere. Nessun backend, nessuna dipendenza da installare:
tutta la configurazione vive nel browser (`localStorage` + `IndexedDB`).

## Avvio

**Doppio clic su `Dashboard.vbs`** e non compare nessuna finestra: parte un piccolo server
locale e appare un'**icona nella barra delle applicazioni**, vicino all'orologio. Finche'
l'icona c'e', la dashboard e' attiva su `http://localhost:8787`.

Clic destro sull'icona:

| Voce | Cosa fa |
|---|---|
| *Attiva su localhost:8787* | Indicatore di stato (non cliccabile) |
| **Apri la dashboard** | Apre il browser (anche con doppio clic sull'icona) |
| Apri la cartella | Apre questa cartella in Esplora risorse |
| **Avvia con Windows** | Interruttore per l'avvio automatico all'accensione del PC |
| Chiudi la dashboard | Ferma il server e toglie l'icona |

L'avvio automatico scrive una sola voce `Dashboard` in
`HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (nessun servizio, nessun task
pianificato); togliendo la spunta la voce viene rimossa. All'avvio con Windows il browser
non viene aperto: la dashboard resta pronta nella barra delle applicazioni.

Il server e' scritto in PowerShell e non richiede installazioni (niente Python o Node).
Per vedere i log, ad esempio se qualcosa non parte:

```
powershell -ExecutionPolicy Bypass -File dashboard-server.ps1 -NoTray
```

In alternativa puoi sempre servire la cartella come preferisci (Nginx, Caddy, un container,
un'app di Umbrel...). Aprire `index.html` con un doppio clic (`file://`) funziona, ma Chrome
disabilita IndexedDB su `file://`: lo sfondo e le icone caricate da file non verrebbero
conservati tra una sessione e l'altra. Meglio servirla via `http://`.

## Come si usa

| Azione | Come |
|---|---|
| Aggiungere un'app | Click destro sulla scrivania → "Aggiungi app..." |
| Modificare / eliminare | Click destro su un'icona, oppure tieni premuto per entrare in modifica |
| Creare una cartella | Trascina un'app sopra un'altra (come su iOS/macOS) |
| Togliere un'app da una cartella | Aprila e trascina l'icona fuori dal riquadro |
| Rinominare una cartella | Aprila e scrivi nel titolo |
| Aggiungere alla dock | Trascina l'icona nella dock, o click destro → "Aggiungi alla dock" |
| Riordinare la dock | Trascina gli elementi; trascinali fuori per rimuoverli |
| Separatore nella dock | Click destro sulla dock → "Aggiungi separatore" (o dalle Impostazioni) |
| Spostare/togliere un separatore | Si trascina come le icone; click destro → "Rimuovi separatore" |
| Spaziatura tra le icone | Impostazioni → Dock → "Spaziatura tra le icone" |
| Stile della dock | Impostazioni → Dock → Stile (Vetro / Scuro / Chiaro / Nessuno, poi regolabile a mano) |
| Aprire le impostazioni | Ingranaggio accanto all'orologio (compare passandoci sopra), o click destro sulla scrivania |
| Cambiare sfondo | Impostazioni → Sfondo (12 preset o un'immagine dal computer) |
| Cercare / lanciare | `Ctrl` + `K` (o `/`), frecce per scorrere, `Invio` per aprire, `Shift`+`Invio` per aprire in una nuova scheda |
| Cambiare pagina | Frecce ←/→, rotella del mouse, puntini in basso |
| Dimensione icone | Impostazioni → Griglia (la griglia si ridispone da sola) |
| Backup | Impostazioni → Esporta / Importa (`.json`, include le immagini caricate) |

Durante il trascinamento, portando il cursore sul bordo dello schermo si passa alla pagina
successiva o precedente. In fondo alla dock, dopo un separatore fisso, c'e' sempre l'icona della
**Libreria app**: non si puo' spostare ne' rimuovere. Con la colonna dei widget la dock si
centra sotto le icone; sul telefono i separatori spariscono e le icone diventano piu' grandi.

## Widget

Disposizione come la vista *Oggi* di iPadOS: con lo schermo largo (dai 900px in su) i widget
stanno in una **colonna fissa a sinistra**, con l'ora grande in cima, e le icone occupano il
resto. Sul telefono, o con la finestra stretta, diventano una **pagina a sinistra della prima**:
ci si arriva scorrendo verso destra, col puntino quadrato in basso o con la freccia ←.

| Azione | Come |
|---|---|
| Aggiungere / togliere / riordinare | Matita accanto all'orologio (compare passandoci sopra), o Impostazioni → Widget |
| Opzioni di un widget | Click destro sulla scheda (sul telefono: tieni premuta l'intestazione) |
| Versione estesa | "Mostra di più" nell'intestazione |
| Aprire l'app collegata | Click sul titolo del widget |

**Funzionano ovunque** (anche con `Dashboard.vbs` o aprendo il file): Calendario (il mese e la
data), Meteo (Open-Meteo, senza chiave), Suggerimenti di app, Note, Promemoria, Link,
Orologi del mondo, Conto alla rovescia, Foto, Criptovalute (CoinGecko), Pagina web,
**App preferite** (quattro app scelte da te fra quelle inserite).

**Hanno bisogno del container** (il browser da solo non puo' interrogare le app):

- *Stato dei servizi*, piu' il pallino verde/rosso sulle icone (Impostazioni → Widget);
- *Risorse del server*: CPU, RAM, disco, temperatura, carico, tempo di accensione;
- *Notizie (RSS/Atom)* e gli impegni del *Calendario* da un indirizzo iCal (Google, iCloud,
  Outlook, Nextcloud), ricorrenze comprese;
- integrazioni: **Jellyfin, Emby, Plex, Pi-hole (v5 e v6), AdGuard Home, Uptime Kuma,
  Transmission, qBittorrent, Home Assistant, Proxmox VE, Portainer, Immich, Sonarr, Radarr,
  Lidarr, Readarr, Nextcloud** e un widget **API personalizzata** per qualsiasi servizio con
  una risposta JSON (scegli tu i campi: `Utenti = data.users`).

Chiavi API e password **restano sul server**: vengono salvate in `/data/config.json` ma non
tornano mai al browser (al loro posto arriva `__keep__`), quindi non finiscono nella memoria del
telefono di chi apre la dashboard. Per lo stesso motivo un'esportazione della configurazione
non le contiene. Il server contatta soltanto gli indirizzi scritti nella configurazione.

Se un'app non risponde, il widget lo dice in chiaro (password errata, porta sbagliata, nome
host che il container non risolve...). Nota: dentro Docker i nomi `.local` spesso non si
risolvono; in quel caso usa l'indirizzo IP.

## Libreria app

Come su iPad: il pulsante con i quattro quadratini nella dock apre la **Libreria app**, con
**tutte** le app come icone in ordine alfabetico. Sulla Home restano solo quelle che vuoi tu.

**Niente si perde**: togliere un'app dalla Home o dalla dock (menu, ✕ in modalita' modifica,
pulsante nella scheda dell'app) la lascia nella Libreria. Eliminare una cartella della Home
lascia le sue app nella Libreria. Solo dalla Libreria si elimina un'app **per sempre**.

| Azione | Come |
|---|---|
| Togliere un'app dalla Home | Click destro (o tieni premuto) → **Togli dalla Home**, oppure la ✕ in modalita' modifica |
| Rimetterla sulla Home | Nella Libreria: click destro → **Aggiungi alla Home**, o il **+** verde sull'icona |
| Vedere solo quelle non sulla Home | Filtro **Non sulla Home** in alto |
| Creare una cartella | **+ Nuova cartella** (o **+** in alto → Nuova cartella): nome e app da metterci |
| Mettere un'app in una cartella | Click destro → **Sposta in cartella...**, oppure il campo *Cartella nella Libreria* della scheda dell'app |
| Aggiungere un link | **+** in alto → *Nuova app (link)* (di base va anche sulla Home: togli la spunta per tenerlo solo nella Libreria) |
| Eliminare per sempre | Nella Libreria: click destro → **Elimina per sempre** |
| Cercare | Il campo in alto: elenco alfabetico. `Esc` torna indietro, poi chiude |

Le cartelle della Libreria esistono solo se le crei tu (nessuna categoria automatica) e sono
indipendenti da quelle della Home. Le app che stanno solo nella Libreria si trovano anche con
la ricerca della Home.

## Pagine Calendario, Mail e Notizie

Dopo le pagine delle app, scorrendo, ci sono tre pagine a tutto schermo:

- **Calendario**: il mese intero con gli impegni scritti dentro i giorni, le frecce per
  cambiare mese e la colonna dei **prossimi eventi**; toccando un giorno si vedono i suoi.
- **Mail**: le caselle di posta unite in un'unica lista (dalla piu' recente), con mittente,
  oggetto, anteprima del testo, non lette in evidenza, contrassegnate e allegati. Sugli schermi
  larghi le caselle stanno in una colonna a sinistra con il numero di non lette, sul telefono
  sono schede in alto; il filtro **Non lette** mostra solo quelle da leggere. Toccando una mail
  si apre la webmail (con Gmail direttamente quella mail).
- **Notizie**: gli articoli dei feed RSS, con quattro viste a scelta dal selettore in alto:
  **Rivista** (apertura in evidenza, notizie di spalla, poi il resto), **Elenco** (raggruppato
  per ora, con miniature), **Schede** (colonne ad altezza libera) e **Titoli** (solo titoli e
  orario, fitti). Con piu' feed compaiono i filtri per fonte; gli articoli gia' aperti restano
  piu' tenui (lo ricorda il browser).

Se il calendario o i feed stanno su un tuo server con un certificato autofirmato, attiva
"Ignora il certificato HTTPS" nelle impostazioni del widget. Se e' protetto da password
(Nextcloud, Radicale, Baikal, FreshRSS...) inserisci utente e password nel widget.

Con **Nextcloud** basta l'indirizzo del tuo Nextcloud (es. `https://cloud.casa.lan`), il nome
utente e una "password per le app" (Impostazioni personali → Sicurezza → Crea nuova password
per le app): la dashboard chiede a Nextcloud l'elenco dei calendari (CalDAV) e li mostra
tutti, liste di attivita' escluse. Per un solo calendario usa il suo link
`https://tuo-cloud/remote.php/dav/calendars/UTENTE/NOME-CALENDARIO?export`.

Nelle pagine Mail e Notizie la testata (titolo, viste, filtri) resta ferma: scorrono solo le
mail e gli articoli. Toccando il titolo si torna in cima.

### Mail

Ogni casella e' un widget **Mail** (dalla pagina Mail: **+**). Scegli il provider (Gmail,
Outlook, iCloud, Yahoo, Libero, Aruba, TIM, GMX) oppure *Altro* e scrivi server IMAP, porta e
sicurezza. Quasi tutti i provider vogliono una **password per le app** al posto di quella
normale. Per **Gmail** c'e' anche il pulsante **Accedi con Google** (vedi sotto).
La password resta sul server del container. La dashboard legge la posta **in sola lettura**
(IMAP `EXAMINE`): non segna nulla come letto e non puo' cancellare o inviare. Dalla seconda
casella in poi il widget, di base, compare solo nella pagina e non nella colonna (si cambia
nelle sue impostazioni).

#### Gmail con "Accedi con Google"

Per Gmail c'e' il pulsante **Accedi con Google**: niente password, la dashboard riceve da
Google un permesso di sola lettura della posta che resta sul server (puoi revocarlo in
[myaccount.google.com/permissions](https://myaccount.google.com/permissions)). Google pero'
non permette app "condivise" per leggere la posta: serve un **client OAuth tuo**, gratis,
da creare una volta sola.

1. Apri [console.cloud.google.com](https://console.cloud.google.com/) e crea un progetto
   (es. "Dashboard").
2. *API e servizi → Libreria*: cerca **Gmail API** e premi **Abilita**.
3. *Google Auth Platform* (o *Schermata consenso OAuth*): **Inizia**, nome dell'app
   (es. "Dashboard"), la tua email, pubblico **Esterno**.
4. *Pubblico*: aggiungi il tuo indirizzo Gmail tra gli utenti di test, poi premi
   **Pubblica app** ("In produzione"). Cosi' l'accesso non scade: in modalita' di prova Google
   lo fa scadere dopo 7 giorni. Non serve chiedere la verifica a Google: l'app la usi solo tu.
5. *Client → Crea client*: tipo **Applicazione web**. In **URI di reindirizzamento
   autorizzati** aggiungi:
   - `http://localhost` (sempre: serve quando la dashboard e' aperta in http da un indirizzo
     di casa, es. `http://192.168.1.10:8080`)
   - `https://il-tuo-dominio/api/oauth/google/callback` solo se apri la dashboard in https
     (l'indirizzo esatto e' scritto nelle impostazioni della casella).
6. Copia **Client ID** e **Client secret** nelle impostazioni della casella Gmail
   (sezione *Client Google*) e premi **Accedi con Google**.

Al login Google mostra "Google non ha verificato questa app": e' la tua, quindi *Avanzate →
Vai a Dashboard*. Poi:

- **dashboard in https** (o aperta da `localhost`): Google torna da solo alla dashboard e
  la casella e' collegata;
- **dashboard in http con un IP di casa**: Google non accetta quell'indirizzo come ritorno,
  quindi alla fine si apre una pagina `localhost` che non funziona. E' normale: copia
  l'indirizzo dalla barra e incollalo nella finestra della dashboard (basta incollarlo, si
  collega da solo). Per un ritorno automatico anche da fuori casa basta mettere la dashboard
  dietro https, per esempio con un reverse proxy o con `tailscale serve`.

Per altre caselle Gmail il client resta lo stesso: Client ID e secret vengono riproposti.

Usano i dati del primo widget *Calendario* e del primo widget *Notizie (RSS)* (servono quindi
il container e i rispettivi indirizzi), ma in versione estesa: due mesi di impegni e fino a 60
articoli. Se il widget non c'e' ancora, la pagina offre di crearlo.

In **Impostazioni → Widget → Pagine dopo le app** scegli quali pagine mostrare (spunta) e in
che ordine (frecce su e giu').

## Dal telefono

| Azione | Come |
|---|---|
| Cambiare pagina | Scorri col dito a destra/sinistra (le pagine seguono il dito) |
| Menu di un'app | Tieni premuta l'icona |
| Spostare un'app | Tieni premuta l'icona e, senza staccare il dito, trascinala |
| Menu della scrivania | Tieni premuto su uno spazio vuoto |
| Cercare | Tocca la barra: si sposta in alto, cosi' la tastiera non copre i risultati |

Sul telefono la griglia passa a 4 colonne, la dock si restringe per stare nello schermo
(e se proprio non ci sta scorre di lato), schede e impostazioni si aprono a tutto schermo.
Rispetta notch e barra dei gesti; aggiungendola alla schermata Home ("Aggiungi a schermata
Home" in Safari o Chrome) si apre a tutto schermo come un'app.

## Ricerca

La barra sopra la dock e' un campo vero: ci si scrive dentro e i risultati compaiono subito
sopra. `Ctrl` + `K` (o `/`) la mette a fuoco da qualsiasi punto, anche se e' stata nascosta
dalle impostazioni; `Esc` svuota il campo e poi la chiude.

- **Ricerca approssimativa**: `upkm` trova *Uptime Kuma*, `imm` evidenzia **Imm**ich. Le
  corrispondenze esatte e a inizio parola vengono prima, e le app aperte piu' spesso salgono
  in classifica.
- Cerca anche **negli indirizzi** (`8096` trova Jellyfin) e **dentro le cartelle**, indicando
  in quale cartella si trova ogni risultato.
- A campo vuoto mostra le app **aperte di recente**.
- Se scrivi un indirizzo (`192.168.1.50:3000`, `esempio.it`) propone di aprirlo direttamente.
- Se nessuna app corrisponde, propone la ricerca sul web. Il motore si sceglie in
  Impostazioni → Generale (DuckDuckGo, Google, Bing, Brave) e si puo' disattivare del tutto.

## Griglia adattiva

Colonne, righe e spaziature non sono valori fissi: derivano dalla **dimensione delle icone**
e dallo spazio realmente disponibile nella finestra. Alzando la dimensione delle icone la
griglia si dirada, il numero di app per pagina cala e quelle che non ci stanno piu'
**scivolano nella pagina successiva** (i puntini in basso si aggiornano da soli); abbassandola
succede il contrario e le pagine si riuniscono. Lo stesso vale ridimensionando la finestra.

In Impostazioni -> Griglia il riepilogo mostra sempre la disposizione corrente
(es. *"4 x 2 = 8 app per pagina (2 pagine)"*). Togliendo la spunta a **Adatta la griglia alla
finestra** si sbloccano i due cursori per fissare a mano un massimo di colonne e righe: restano
comunque un tetto, la griglia non esce mai dallo schermo. Su finestre molto piccole le icone
vengono rimpicciolite in automatico rispetto al valore impostato.

## Aspetto della dock

Impostazioni → Dock, oltre a dimensione e spaziatura:

- cinque **stili pronti**: **iPadOS** (quello predefinito, ricalcato sulla dock di iPad:
  vetro chiaro molto traslucido, sfocatura ampia, angoli larghi e icone ravvicinate),
  Vetro, Scuro, Chiaro, Nessuno;
- lo **stile dei separatori**: linea sottile, barretta, punto oppure **trasparente**, che
  lascia solo lo spazio senza disegnare nulla (come nella dock di iPadOS), con la larghezza
  regolabile fino a 70px. Vale per tutti, ma ogni singolo separatore puo' fare eccezione dal
  suo menu col tasto destro; riportandolo allo stile generale l'eccezione viene rimossa.
  Quello trasparente resta afferrabile e riappare in trasparenza al passaggio del mouse;
- **colore** e **trasparenza** dello sfondo, **sfocatura** di cio' che ci sta dietro,
  **raggio degli angoli**, **arrotondamento delle icone** (da quadrate a tonde),
  bordo luminoso, ombra e puntini sotto le icone.

Toccando uno di questi comandi lo stile diventa "personalizzato": i valori restano quelli che
hai scelto finche' non clicchi di nuovo su uno stile pronto.

## Nel container (Docker / Proxmox)

La dashboard puo' girare in un container, ed e' li' che guadagna la cosa che nel browser non
puo' avere: la **configurazione condivisa fra i dispositivi**.

```
docker compose up -d --build
```

Poi apri `http://indirizzo-del-server:8787`. Il file `docker-compose.yml` monta un volume su
`/data`, dove finiscono la configurazione e le immagini caricate: e' l'unica cosa da salvare.

L'immagine e' `node:22-alpine` con dentro solo `server.js` e i file statici: nessuna
dipendenza da installare, gira come utente non privilegiato e pesa una manciata di MB.
Il container **non ha bisogno di uscire su internet**: le icone delle librerie le scarica il
browser, non il server.

### Su Proxmox

Un **LXC non privilegiato** con Debian, 512 MB di RAM e 2 GB di disco e' abbondante. Dentro
al container installi Docker e usi il compose qui sopra; oppure, se preferisci evitare Docker
dentro LXC, ti bastano Node e il solo `server.js`:

```
PORT=8787 DATA_DIR=/var/lib/dashboard node server.js
```

Con un servizio systemd che lo tiene su, sono cinque righe di unit file.

### Configurazione condivisa

All'avvio la dashboard chiede al server se espone `/api`:

- **se risponde**, configurazione e immagini vivono nel volume del container e sono le stesse
  su ogni dispositivo che apre quell'indirizzo: cambi un'icona dal computer e la ritrovi
  cambiata sul telefono. Nel browser resta comunque una copia locale, che fa da rete di
  sicurezza se il server diventa irraggiungibile;
- **se non risponde** (dashboard aperta da `file://`, o servita da nginx, o dal server
  PowerShell su Windows), tutto funziona come prima, dentro al browser.

Impostazioni -> Backup dice sempre in quale delle due modalita' ti trovi.

L'API e' minima: `GET/POST /api/config` per la configurazione, `GET/PUT/DELETE /api/files/...`
per le immagini, `GET /api/health` per il controllo di stato; per i widget `GET /api/widget/<id>`,
`GET /api/status` e `GET /api/system`. A ogni salvataggio la versione
precedente viene conservata in `config.bak.json`. Non c'e' gestione dei conflitti: se due
browser modificano insieme, vince l'ultimo che salva. Per una dashboard personale e'
sufficiente; se un domani servisse, il punto in cui intervenire e' `POST /api/config`.

### Trasloco da Windows

`localStorage` e' legato all'indirizzo, quindi la configurazione **non** segue da sola:

1. sulla vecchia dashboard: Impostazioni -> **Esporta configurazione**;
2. apri quella nel container (vedrai le app di esempio);
3. Impostazioni -> **Importa configurazione** e scegli il `.json`.

Da quel momento la configurazione e' sul server e il passaggio va fatto una volta sola.
`Dashboard.vbs` e `dashboard-server.ps1` restano utili solo su Windows.

## Icone

Quattro modi per assegnare un'icona a un'app:

1. **Libreria** — due collezioni unite in un'unica ricerca, ~4700 icone:
   - [**selfh.st/icons**](https://selfh.st/icons/) (`selfhst/icons`) — 2880 icone con nome
     esteso, categoria e tag; SVG quando disponibile, altrimenti PNG.
   - [**homarr-labs/dashboard-icons**](https://github.com/homarr-labs/dashboard-icons) — 3151
     icone con alias e categorie, SVG o PNG.

   I chip sopra la griglia filtrano per sorgente (`Tutte` nasconde i doppioni di Homarr già
   presenti su selfh.st) e il menu **Variante** sceglie la versione *chiara* o *scura*
   dell'icona quando esiste — comoda per i loghi scuri sullo sfondo scuro. Selezionando
   un'icona di selfh.st con il campo Nome vuoto, il nome viene compilato in automatico.

   Gli indici (`index-consolidated.json` e `metadata.json`, entrambi da jsDelivr) sono
   scaricati al primo avvio e tenuti in cache una settimana (~280 KB in `localStorage`);
   senza connessione resta un elenco locale ridotto (~200 nomi).
2. **Da file** — PNG/SVG/JPG/WEBP dal computer, ridimensionati a 256px e salvati in IndexedDB.
3. **Da URL** — un'immagine qualsiasi, oppure il pulsante che prova a recuperare la favicon
   del sito (per gli indirizzi pubblici, se `/favicon.ico` non risponde, prova il servizio
   favicon di DuckDuckGo).
4. **Lettera / emoji** — riquadro colorato con l'iniziale o un'emoji. È anche il ripiego
   automatico quando un'icona non si carica.

### Aspetto delle icone

Impostazioni -> Icone:

- **Forma**: squircle in stile Apple (predefinita, ottenuta con una maschera SVG e non con
  un semplice raggio), angoli arrotondati, tonda o quadrata.
- **Sfondo per i loghi trasparenti**: puo' essere *automatico* (predefinito), *sempre chiaro*,
  *sempre scuro*, un **colore scelto a mano** da una tavolozza che si apre in un menu
  (24 tinte fra neutri, pastelli e colori pieni, piu' un selettore libero per qualsiasi altro
  colore), oppure *nessuno*. Quasi tutte le icone delle librerie sono loghi su fondo
  trasparente e dentro un riquadro resterebbero "vuote". Con lo sfondo **automatico** ogni
  icona viene analizzata una volta sola su una canvas: se ha i bordi trasparenti si estrae il
  colore dominante del marchio e da quello si costruisce il riquadro colorato dietro al logo,
  come nelle icone di iOS e di UmbrelOS. I loghi scuri ricevono un piatto chiaro e viceversa,
  cosi' il contrasto e' sempre garantito; i loghi bianchi o neri, che non hanno un colore da
  cui attingere, ricevono bianco o quasi-nero pieni. Le immagini gia' opache (foto, icone
  quadrate) restano a tutto riquadro.
- **Dimensione del logo sullo sfondo**: quanto spazio occupa il logo dentro il riquadro.

Nella scheda di ogni app si possono impostare **sia lo sfondo sia la dimensione del logo**
solo per quella icona, sovrascrivendo i valori generali: il cursore parte dal valore generale
e accanto compare un pulsante per tornarci. L'analisi dei colori viene messa in cache, quindi si paga una volta
sola per icona.

> Se il server non ha accesso a internet, le icone delle librerie (e il font Inter) non si
> caricano: usa il caricamento da file e il ripiego con la lettera. Entrambe le collezioni
> si possono anche auto-ospitare — in quel caso basta cambiare `ICON_CDN` e `SELFHST_CDN`
> in `assets/icons.js`.

## File

```
index.html            struttura della pagina
assets/style.css      tema, layout, animazioni
assets/app.js         stato, rendering, drag & drop, impostazioni
assets/icons.js       sorgenti delle librerie di icone, sfondi predefiniti, app di esempio
assets/widgets.js     widget: catalogo, colonna "Oggi", galleria ed editor
assets/widgets.css    aspetto dei widget
assets/library.js     Libreria app: icone, cartelle create a mano, Home/dock <-> Libreria
Dashboard.vbs         Windows: avvio senza finestre (doppio clic qui)
dashboard-server.ps1  Windows: server locale + icona nella barra delle applicazioni
server.js             container: file statici + configurazione condivisa
widget-api.js         container: dati dei widget (anche posta IMAP), stato delle app, risorse del server
Dockerfile            immagine (node:22-alpine, senza dipendenze)
docker-compose.yml    avvio con volume su /data
```

Le app di esempio del primo avvio si modificano in `assets/icons.js` (`DEMO_APPS`, `DEMO_DOCK`);
gli sfondi predefiniti sono gradienti CSS in `WALLPAPERS`, aggiungerne altri è una riga.
