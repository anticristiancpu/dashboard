/* ============================================================
   Librerie di icone (due sorgenti, entrambe via jsDelivr)

   1. selfh.st/icons  - selfhst/icons: ~2900 icone con nome esteso,
      categoria e tag, in SVG/PNG e con varianti chiara e scura.
   2. homarr-labs/dashboard-icons: ~2000 icone PNG.

   Gli indici vengono scaricati al primo avvio e tenuti in cache per
   una settimana; senza connessione resta l'elenco locale qui sotto.
   ============================================================ */

/* --- Sorgente 1: homarr-labs/dashboard-icons - SVG/PNG + varianti --- */
const ICON_CDN = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/';
const ICON_INDEX_URL = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/metadata.json';

function iconLibUrl(name, fmt){
  fmt = fmt || 'png';
  return ICON_CDN + fmt + '/' + name + '.' + fmt;
}

/* --- Sorgente 2: selfh.st/icons (selfhst/icons) - SVG/PNG/WebP + varianti chiara e scura --- */
const SELFHST_CDN = 'https://cdn.jsdelivr.net/gh/selfhst/icons/';
const SELFHST_INDEX_URL = 'https://cdn.jsdelivr.net/gh/selfhst/icons/index-consolidated.json';

/* name = "reference" dell'icona, fmt = svg|png|webp, variant = ''|light|dark */
function selfhstUrl(name, fmt, variant){
  fmt = fmt || 'svg';
  const suffix = variant ? '-' + variant : '';
  return SELFHST_CDN + fmt + '/' + name + suffix + '.' + fmt;
}

const ICON_FALLBACK = [
  'adguard-home','airsonic','apache','apple','audiobookshelf','authelia','authentik','bazarr','bitcoin',
  'bitwarden','bookstack','budibase','cadvisor','calibre-web','changedetection','chatgpt','chevereto',
  'chrome','cloudflare','cockpit','code-server','crowdsec','dashdot','dashy','deluge','discord','dockge',
  'docker','documenserver','duplicati','emby','emulatorjs','esphome','excalidraw','fail2ban','fileflows',
  'filebrowser','firefly-iii','firefox','flame','flaresolverr','fluidd','freshrss','frigate','gitea','github',
  'gitlab','glances','gluetun','gmail','google','google-drive','gotify','grafana','grocy','guacamole',
  'handbrake','headscale','heimdall','home-assistant','homarr','homebridge','homepage','homer','hoobs',
  'huginn','immich','influxdb','jackett','jellyfin','jellyseerr','jenkins','joplin','kavita','keycloak',
  'kimai','kodi','komga','kopia','lastfm','lidarr','linkding','linkwarden','lidarr','logitech-media-server',
  'mailcow','mainsail','matrix','mattermost','mealie','medusa','memos','minecraft','minio','mongodb',
  'monica','moodle','mosquitto','motioneye','mqtt','mumble','n8n','navidrome','nextcloud','nginx',
  'nginx-proxy-manager','node-red','nodejs','ntfy','nzbget','octoprint','ollama','omada','ombi','openhab',
  'openmediavault','openproject','opnsense','oracle','organizr','overseerr','owncloud','paperless','passky',
  'pfsense','phpmyadmin','photoprism','pihole','pixelfed','plausible','plex','portainer','postgresql',
  'prometheus','prowlarr','proxmox','pterodactyl','pufferpanel','pushover','pydio','qbittorrent',
  'quassel','rabbitmq','radarr','rancher','readarr','reddit','redis','requestrr','rocket-chat','rss-bridge',
  'rustdesk','sabnzbd','scrutiny','seafile','searxng','semaphore','sentry','shinobi','shlink','sickchill',
  'snapdrop','snipe-it','sonarqube','sonarr','speedtest-tracker','spotify','stash','stirling-pdf','syncthing',
  'synology','tailscale','tandoor-recipes','tautulli','teamspeak','telegram','teslamate','thelounge',
  'traefik','traccar','transmission','trilium','truenas','tubearchivist','tvheadend','ubooquity','ubuntu',
  'umbrel','unifi','unmanic','uptime-kuma','vaultwarden','vikunja','virt-manager','vscode','wallabag',
  'watchtower','wazuh','webmin','wekan','whisparr','wikijs','wireguard','wordpress','xbackbone','xteve',
  'youtube','zabbix','zerotier','zigbee2mqtt','zoneminder','zwavejs2mqtt'
];

/* Tavolozza per lo sfondo delle icone: neutri, tinte tenui e colori pieni */
const PLATE_COLORS = [
  '#ffffff','#f2f2f7','#e5e5ea','#d1d1d6','#8e8e93','#48484a','#1c1c1e','#000000',
  '#fde8e6','#ffeedd','#fff8dd','#e7f7e4','#e2f5f4','#e4f0fe','#eae7fb','#fbe6f2',
  '#ff3b30','#ff9500','#ffcc00','#34c759','#00c7be','#007aff','#5856d6','#af52de'
];

/* Sfondi predefiniti: gradienti CSS (nessun file esterno, funzionano offline) */
const WALLPAPERS = [
  { id:'aurora',  css:'linear-gradient(160deg,#1e2a5a 0%,#3a2a6b 45%,#101426 100%)' },
  { id:'nightpine', css:'linear-gradient(165deg,#0f2027 0%,#203a43 50%,#2c5364 100%)' },
  { id:'sunset',  css:'linear-gradient(180deg,#43265c 0%,#8f3b5f 45%,#e06a4a 78%,#f0b46a 100%)' },
  { id:'canyon',  css:'linear-gradient(165deg,#2b1055 0%,#7597de 100%)' },
  { id:'forest',  css:'linear-gradient(170deg,#132a13 0%,#31572c 45%,#4f772d 100%)' },
  { id:'graphite',css:'linear-gradient(160deg,#16181d 0%,#282c34 55%,#0d0f13 100%)' },
  { id:'berry',   css:'linear-gradient(150deg,#3a0ca3 0%,#7209b7 45%,#f72585 100%)' },
  { id:'ocean',   css:'linear-gradient(170deg,#012a4a 0%,#01497c 50%,#61a5c2 100%)' },
  { id:'ember',   css:'linear-gradient(160deg,#03071e 0%,#6a040f 55%,#dc2f02 100%)' },
  { id:'mint',    css:'linear-gradient(160deg,#0b3b36 0%,#1b998b 55%,#a7e8bd 100%)' },
  { id:'dawn',    css:'linear-gradient(180deg,#12123a 0%,#4b3f72 40%,#c98986 75%,#f2d0a4 100%)' },
  { id:'mono',    css:'linear-gradient(160deg,#000000 0%,#1c1c1e 100%)' }
];

/* App di esempio create al primo avvio */
const DEMO_APPS = [
  { name:'Bitcoin Node', url:'http://umbrel.local:3005', icon:{kind:'lib', src:'selfhst', name:'bitcoin', fmt:'svg', variant:''} },
  { name:'Home Assistant', url:'http://homeassistant.local:8123', icon:{kind:'lib', src:'selfhst', name:'home-assistant', fmt:'svg', variant:''} },
  { name:'Jellyfin', url:'http://umbrel.local:8096', icon:{kind:'lib', src:'selfhst', name:'jellyfin', fmt:'svg', variant:''} },
  { name:'Plex', url:'http://umbrel.local:32400/web', icon:{kind:'lib', src:'selfhst', name:'plex', fmt:'svg', variant:''} },
  { name:'Pi-hole', url:'http://pi.hole/admin', icon:{kind:'lib', src:'selfhst', name:'pi-hole', fmt:'svg', variant:''} },
  { name:'AdGuard Home', url:'http://umbrel.local:3000', icon:{kind:'lib', src:'selfhst', name:'adguard-home', fmt:'svg', variant:''} },
  { name:'Portainer', url:'http://umbrel.local:9000', icon:{kind:'lib', src:'selfhst', name:'portainer', fmt:'svg', variant:''} },
  { name:'Immich', url:'http://umbrel.local:2283', icon:{kind:'lib', src:'selfhst', name:'immich', fmt:'svg', variant:''} },
  { name:'Nextcloud', url:'http://umbrel.local:8081', icon:{kind:'lib', src:'selfhst', name:'nextcloud', fmt:'svg', variant:''} },
  { name:'Transmission', url:'http://umbrel.local:9091', icon:{kind:'lib', src:'selfhst', name:'transmission', fmt:'svg', variant:''} },
  { name:'Uptime Kuma', url:'http://umbrel.local:3001', icon:{kind:'lib', src:'selfhst', name:'uptime-kuma', fmt:'svg', variant:''} },
  { name:'Vaultwarden', url:'http://umbrel.local:8083', icon:{kind:'lib', src:'selfhst', name:'vaultwarden', fmt:'svg', variant:''} },
  { name:'Tailscale', url:'https://login.tailscale.com/admin', icon:{kind:'lib', src:'selfhst', name:'tailscale', fmt:'svg', variant:''} },
  { name:'Ollama', url:'http://umbrel.local:11434', icon:{kind:'lib', src:'selfhst', name:'ollama', fmt:'svg', variant:''} }
];

const DEMO_DOCK = [
  { name:'Home Assistant', url:'http://homeassistant.local:8123', icon:{kind:'lib', src:'selfhst', name:'home-assistant', fmt:'svg', variant:''} },
  { name:'Immich', url:'http://umbrel.local:2283', icon:{kind:'lib', src:'selfhst', name:'immich', fmt:'svg', variant:''} },
  { name:'Nextcloud', url:'http://umbrel.local:8081', icon:{kind:'lib', src:'selfhst', name:'nextcloud', fmt:'svg', variant:''} },
  { type:'divider' },
  { name:'Portainer', url:'http://umbrel.local:9000', icon:{kind:'lib', src:'selfhst', name:'portainer', fmt:'svg', variant:''} },
  { name:'Uptime Kuma', url:'http://umbrel.local:3001', icon:{kind:'lib', src:'selfhst', name:'uptime-kuma', fmt:'svg', variant:''} }
];
