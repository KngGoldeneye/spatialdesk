#!/bin/sh
# Docker starts alongside the codespace. Terminals need it, so hold the server back until it answers.
for _ in $(seq 60); do
  docker info >/dev/null 2>&1 && exit 0
  sleep 1
done
echo "Docker did not start. Its log:"
tail -n 40 /tmp/dockerd.log
exit 1
