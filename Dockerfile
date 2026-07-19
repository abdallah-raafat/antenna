FROM node:24-bookworm-slim AS javascript-build

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /app

COPY . .
RUN pnpm install --frozen-lockfile
RUN PORT=3000 BASE_PATH=/ pnpm run deploy:build

FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS python-build
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev

FROM python:3.12-slim-bookworm AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libgomp1 libstdc++6 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=javascript-build /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY --from=javascript-build /app /app
COPY --from=python-build /app/.venv /app/.venv

ENV NODE_ENV=production
ENV PORT=3000
ENV PATH=/app/.venv/bin:$PATH

RUN mkdir -p /app/artifacts/api-server/data/runs \
    && useradd --system --uid 10001 --create-home antenna \
    && chown -R antenna:antenna /app/artifacts/api-server/data

USER antenna
EXPOSE 3000

CMD ["sh", "-c", "node artifacts/api-server/scripts/migrate.mjs && node --enable-source-maps artifacts/api-server/dist/index.mjs"]
