# YuhShi's two web addresses for Cloud Run or any container host (registers/hosting.v1.json web). Built from the
# repository root: docker build -f apps/edge/Dockerfile .   One image, started twice: YUHSHI_SERVE=app and =site.
# Node is the same major as CI's, kept current by Renovate (rule 15).
FROM node:26-slim AS made
WORKDIR /srv/yuhshi
COPY package.json ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
COPY . .
RUN pnpm install --frozen-lockfile --filter "@yuhshi/edge..." --filter "@yuhshi/app..." --filter "@yuhshi/site..." --filter "@yuhshi/console..." \
 && pnpm -r --filter './packages/*' build \
 && (cd apps/app && npx expo export --platform web --output-dir dist --clear) \
 && (cd apps/edge && node --import tsx src/squeeze.ts ../app/dist) \
 && pnpm --filter @yuhshi/site --filter @yuhshi/console build \
 && rm -rf apps/site/.next/cache apps/console/.next/cache

FROM node:26-slim
ENV NODE_ENV=production PORT=8080
WORKDIR /srv/yuhshi
COPY package.json ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")" && npm cache clean --force
COPY . .
RUN pnpm install --frozen-lockfile --prod --filter "@yuhshi/edge..." --filter "@yuhshi/site..." --filter "@yuhshi/console..." && rm -rf /root/.cache /root/.local/share/pnpm
COPY --from=made /srv/yuhshi/packages/tokens/dist packages/tokens/dist
COPY --from=made /srv/yuhshi/apps/app/dist apps/app/dist
COPY --from=made --chown=node /srv/yuhshi/apps/site/.next apps/site/.next
COPY --from=made --chown=node /srv/yuhshi/apps/console/.next apps/console/.next
USER node
WORKDIR /srv/yuhshi/apps/edge
EXPOSE 8080
CMD ["node", "--import", "tsx", "src/main.ts"]
