# 午睡委员会网站。平时用 deploy.sh 装就行，它会问要不要用 Docker；手动用法见 docs/DEPLOY.md
# 安装包里已经带着打包好的前端，直接用；从 GitHub 拉的源码没有，就在这里现打
ARG NODE=26.15.1
FROM node:${NODE}-alpine AS build
WORKDIR /app
COPY . .
RUN mkdir -p art
RUN if [ -f build/manifest.json ]; then echo "用现成的前端"; else npm ci --no-audit --no-fund && node tools/build.js; fi

FROM node:${NODE}-alpine
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data ENV_FILE=/data/.env TZ=Asia/Shanghai
# VERSION 只有安装包里才有；带星号，没有也不报错
COPY package.json server.js VERSION* ./
COPY --from=build /app/build ./build
COPY --from=build /app/art ./art
COPY src ./src
COPY public ./public
COPY private ./private
COPY tools ./tools
RUN mkdir -p /data /app/backups && chown node:node /data /app/backups
USER node
VOLUME ["/data", "/app/backups"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>r.json()).then(h=>process.exit(h.ok||/^(disk_low|db_corrupt)$/.test(h.code)?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]
