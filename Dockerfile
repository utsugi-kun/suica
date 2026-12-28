FROM oven/bun:1
WORKDIR /app
COPY package.json bun.lock* ./
# Tanpa fallback: lockfile tidak cocok harus gagal build, bukan
# diam-diam resolve versi dependency lain.
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build
ENV PORT=3000 SUICA_DATA_DIR=/app/data
# Jalan sebagai user non-root "bun". /app/data dibuat + di-chown di
# image supaya volume baru mewarisi kepemilikan yang benar; volume
# lama milik root perlu chown sekali (lihat README).
RUN mkdir -p /app/data && chown -R bun:bun /app/data
USER bun
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["bun", "run", "start"]
