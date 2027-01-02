#!/usr/bin/env bash
# Replaces the published demo in the current directory (a checkout of gh-pages) with a new build.
# Browsers may keep the old index.html for ten minutes, so the files it asks for stay for one more publish.
set -euo pipefail
site=$1
old=$(mktemp -d)
[ -d assets ] && cp -r assets "$old/"
[ -f .current ] && cp .current "$old/"
git rm -rq .
cp -r "$site/." .
touch .nojekyll
ls "$site/assets" > .current
if [ -d "$old/assets" ]; then
  # An unchanged build keeps everything; a changed one keeps only what the last one used.
  if [ ! -f "$old/.current" ] || cmp -s .current "$old/.current"; then ls "$old/assets"; else cat "$old/.current"; fi |
    while read -r f; do [ -e "assets/$f" ] || [ ! -e "$old/assets/$f" ] || cp -r "$old/assets/$f" assets/; done
fi
