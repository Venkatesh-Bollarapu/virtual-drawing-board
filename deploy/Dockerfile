# Free online home for the Python drawing-board server (built for Render, works on any Docker host).
# It downloads this project from GitHub, builds the website, and runs board_server.py,
# which then serves both the website and the hand-tracking API from one address.
#
# Render: New -> Web Service -> this repo -> Language: Docker -> Dockerfile Path: deploy/Dockerfile -> Instance type: Free.
# Every push to GitHub changes the downloaded archive, so Render rebuilds with the newest code.

FROM node:22-slim AS web
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
ADD https://codeload.github.com/Venkatesh-Bollarapu/virtual-drawing-board/tar.gz/refs/heads/main /tmp/src.tar.gz
RUN mkdir /src && tar -xzf /tmp/src.tar.gz -C /src --strip-components=1
WORKDIR /src/web
# empty VITE_SERVER_URL = "the website and the server are at the same address"
RUN npm ci && VITE_SERVER_URL="" npm run build


FROM python:3.11-slim-bookworm
# libgl1 + libglib2.0-0 are needed by OpenCV
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    MAX_BOARDS=2
WORKDIR $HOME/app

COPY --from=web --chown=user /src/requirements.txt requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY --from=web --chown=user /src/board_server.py /src/board_engine.py /src/gestures.py /src/lowlight.py ./
COPY --from=web --chown=user /src/assets assets
COPY --from=web --chown=user /src/web/dist web/dist

EXPOSE 10000
# Render tells the app which port to use in $PORT (10000 by default)
CMD python board_server.py --host 0.0.0.0 --port ${PORT:-10000}
