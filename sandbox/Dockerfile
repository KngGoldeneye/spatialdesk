# The image every terminal in a room runs in. Add the tools you want your room to have.
FROM ubuntu:24.04
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 git vim-tiny less nano nodejs procps ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
