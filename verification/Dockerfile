FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS site
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY browser-check.js public-draw.js text.js roster.js excel-list.js draw-session.js ledger.js raffle-browser.js ./
COPY site ./site
RUN npm run build

FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY fair-draw.js registry.js provenance.js draw-verifier.js ./
COPY --from=site /app/site ./site
USER node
ENTRYPOINT ["node","draw-verifier.js"]
