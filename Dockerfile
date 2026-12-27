FROM node:24-bookworm-slim
WORKDIR /srv
COPY . .
RUN npm ci && npm run build && mkdir /srv/media && chown node:node /srv/media
USER node
CMD ["node","ops/docker.mjs"]
