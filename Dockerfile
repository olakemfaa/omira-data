# OMIRA DATA on a Linux server (Coolify, or any Docker host).
# Records live in the /data volume. The image holds the app and the speech engine.
# The Brain uses Claude: add the key in Admin, Connections. The free Qwen model is not installed here.

# 1. The speech engine (Whisper), which turns call recordings into words. Claude cannot listen to audio.
#    GGML_NATIVE=ON makes it fastest on the machine that builds the image (Coolify builds on the VPS).
#    Build with --build-arg GGML_NATIVE=OFF if the image is built on one machine and run on another.
FROM ubuntu:24.04 AS engines
ARG WHISPER_TAG=v1.9.6
ARG GGML_NATIVE=ON
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake git ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN git clone --depth 1 --branch "$WHISPER_TAG" https://github.com/ggml-org/whisper.cpp \
  && cmake -S whisper.cpp -B whisper.cpp/build -DCMAKE_BUILD_TYPE=Release -DGGML_NATIVE=$GGML_NATIVE -DBUILD_SHARED_LIBS=OFF \
     -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DWHISPER_BUILD_SERVER=ON \
  && cmake --build whisper.cpp/build --target whisper-server -j"$(nproc)"

# 2. Node 24, from nodejs.org, shared by the build and the running app.
FROM ubuntu:24.04 AS node
ARG NODE_VERSION=v24.24.0
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates xz-utils \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-linux-x64.tar.xz" | tar -xJ -C /usr/local --strip-components=1 \
  && node -v

# 3. The app: install, build the screens, then drop what is only needed for building.
FROM node AS app
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# 4. What runs, as the unprivileged user "omira".
FROM node
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv libgomp1 tini \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --create-home --uid 10001 omira \
  && python3 -m venv /opt/audio && /opt/audio/bin/pip install --no-cache-dir "av==19.1.0" "numpy==2.3.5"
COPY --from=engines /src/whisper.cpp/build/bin/whisper-server /opt/engines/
COPY --from=app --chown=omira:omira /app /app
RUN mkdir -p /data && chown omira:omira /data && chmod +x /app/scripts/docker-start.sh
ENV NODE_ENV=production \
    OMIRA_DATA=/data \
    HOST=0.0.0.0 \
    PORT=4780 \
    TRUST_PROXY=1 \
    WHISPER_SERVER=/opt/engines/whisper-server \
    AUDIO_PYTHON=/opt/audio/bin/python \
    WHISPER_MODEL=/data/models/ggml-small-q8_0.bin
USER omira
WORKDIR /app
VOLUME /data
EXPOSE 4780
HEALTHCHECK --interval=15s --timeout=20s --start-period=180s --start-interval=2s --retries=5 CMD curl -fsS http://127.0.0.1:4780/api/session > /dev/null || exit 1
ENTRYPOINT ["tini", "--", "/app/scripts/docker-start.sh"]
