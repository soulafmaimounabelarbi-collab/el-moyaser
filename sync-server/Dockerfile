# Build from the repository root:  docker compose -f sync-server/deploy/docker-compose.yml up -d --build
FROM node:20-bookworm-slim
WORKDIR /app
# The server shares the table rules with the apps (packages/core)
COPY packages/core/src ./packages/core/src
COPY sync-server/package.json sync-server/package-lock.json ./sync-server/
RUN cd sync-server && npm ci --omit=dev && npm cache clean --force
COPY sync-server/src ./sync-server/src
COPY sync-server/scripts ./sync-server/scripts
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 DATA_DIR=/data
VOLUME ["/data"]
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "sync-server/src/server.js"]
