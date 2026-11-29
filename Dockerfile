# Dashboard - immagine minima: solo Node e i file statici, nessuna dipendenza
FROM node:22-alpine

WORKDIR /app

# il server e i file da servire stanno in cartelle separate,
# cosi' dal browser si raggiunge solo cio' che deve essere pubblico
COPY server.js widget-api.js ./
COPY index.html ./public/
COPY assets ./public/assets/

ENV PORT=8787 \
    PUBLIC_DIR=/app/public \
    DATA_DIR=/data \
    NODE_ENV=production

# Attenzione all'ordine: quello che si scrive in una cartella DOPO la sua
# dichiarazione come VOLUME viene scartato. Permessi prima, VOLUME poi.
RUN mkdir -p /data && chown -R node:node /data /app

VOLUME ["/data"]
EXPOSE 8787

# gira senza privilegi (l'utente node esiste gia' nell'immagine)
USER node

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -q -O - http://127.0.0.1:8787/api/health || exit 1

CMD ["node", "server.js"]
