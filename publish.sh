#!/bin/sh
# Builds the committed source and pushes the result to gh-pages. The desktop editor does the same by itself.
set -e
C=$(git rev-parse HEAD); COMMIT=$C node build.mjs dist; rm -f .git/pages-index
export GIT_INDEX_FILE=.git/pages-index
git --work-tree=dist add -A -f . ; T=$(git write-tree); unset GIT_INDEX_FILE; rm -f .git/pages-index
P=$(git ls-remote origin refs/heads/gh-pages | cut -f1); [ -n "$P" ] && git fetch -q origin gh-pages
N=$(git commit-tree "$T" ${P:+-p "$P"} -m "Site from $C"); git push -q origin "$N:refs/heads/gh-pages"; echo "published $C"
