# The YuhShi API for Cloud Run (registers/hosting.v1.json). Built from the repository root by the deploy workflow:
#   scripts/fetch-ffmpeg.sh .ffmpeg && docker build -f apps/api/Dockerfile .
# FFmpeg is the LGPL build the exchanges register names (G10), fetched and checked before the build; the server refuses
# to start with any other. Node is the same major as CI's, kept current by Renovate (rule 15).
FROM node:26-slim
ENV NODE_ENV=staging PORT=8080 YUHSHI_FFMPEG=/opt/ffmpeg/bin/ffmpeg PATH=/opt/ffmpeg/bin:$PATH
WORKDIR /srv/yuhshi
# pnpm at the version package.json names (Node 25 and later no longer carry corepack).
COPY package.json ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")" && npm cache clean --force
COPY .ffmpeg/current/bin /opt/ffmpeg/bin
COPY . .
# Only the API and the packages it uses, without development tools.
RUN pnpm install --frozen-lockfile --prod --filter "@yuhshi/api..." && rm -rf /root/.cache /root/.local/share/pnpm
USER node
WORKDIR /srv/yuhshi/apps/api
EXPOSE 8080
CMD ["node", "--import", "tsx", "src/main.ts"]
