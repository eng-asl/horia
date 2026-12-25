#!/bin/sh
# Builds the committed source and pushes the result to gh-pages. The desktop editor does the same by itself.
set -e
C=$(git rev-parse HEAD); COMMIT=$C node build.mjs dist; I="$(git rev-parse --absolute-git-dir)/pages-index"; rm -f "$I"
export GIT_INDEX_FILE="$I"
git -c core.autocrlf=false --work-tree=dist add -A -f . ; T=$(git write-tree); unset GIT_INDEX_FILE; rm -f "$I"
P=$(git ls-remote origin refs/heads/gh-pages | cut -f1); [ -n "$P" ] && git fetch -q origin gh-pages
N=$(git commit-tree "$T" ${P:+-p "$P"} -m "Site from $C"); git push -q origin "$N:refs/heads/gh-pages"; echo "published $C"
