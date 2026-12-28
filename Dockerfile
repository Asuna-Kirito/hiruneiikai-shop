# 午睡委员会网站。用法见 docs/DEPLOY.md 的「用 Docker」
# 第一步：打包前端，需要开发依赖；第二步：只带运行要用的文件，没有任何 npm 依赖
ARG NODE=26.15.1
FROM node:${NODE}-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src ./src
COPY public ./public
COPY private ./private
COPY tools ./tools
RUN node tools/build.js

FROM node:${NODE}-alpine
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data ENV_FILE=/data/.env TZ=Asia/Shanghai
COPY package.json server.js ./
COPY --from=build /app/build ./build
COPY src ./src
COPY public ./public
COPY private ./private
COPY tools ./tools
RUN mkdir -p /data /app/backups && chown node:node /data /app/backups
USER node
VOLUME ["/data", "/app/backups"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]
