FROM oven/bun:1
WORKDIR /app
COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile || bun install
COPY . .
RUN bun run build
ENV PORT=3000 SUICA_DATA_DIR=/app/data
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["bun", "run", "start"]
