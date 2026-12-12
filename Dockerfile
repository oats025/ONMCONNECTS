# The server has no runtime packages and public/assets is already built.
FROM oven/bun:1
WORKDIR /app
COPY server ./server
COPY shared ./shared
COPY public ./public
ENV NODE_ENV=production DATA_DIR=/data
EXPOSE 3000
CMD ["bun", "server/index.ts"]
