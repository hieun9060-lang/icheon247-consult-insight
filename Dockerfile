# 내부망 서버/PC 실행용 (SQLite 파일은 /data 볼륨에 저장)
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 DATABASE_FILE=/data/consult.db
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
VOLUME ["/data"]
EXPOSE 3100
CMD ["npm", "start"]
