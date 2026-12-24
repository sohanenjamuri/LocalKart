FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci
COPY server/ server/
RUN npm run build -w server && npm prune --omit=dev --workspace server
FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=4000
WORKDIR /app
COPY --from=build /app/node_modules node_modules/
COPY --from=build /app/server server/
RUN mkdir -p .local/mail && chown -R node:node .local
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/health').then(r=>process.exit(r.ok?0:1))"
CMD ["node","server/dist/index.js"]
