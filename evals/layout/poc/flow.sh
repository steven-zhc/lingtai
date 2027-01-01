#!/bin/bash
# The whole flow once, with scripted answers: nothing is spent, and nothing outside the scratch folder is written.
#
#   evals/layout/poc/flow.sh <scratch folder that does not exist yet>
#
# A clone of this checkout, with a LINGTAI_HOME of its own: a first full run, adopting it, a changed prompt, a part on
# uncommitted code, a second full run, its comparison, and adopting that. Chromium has to be installed already:
# PLAYWRIGHT_BROWSERS_PATH says where, and Playwright's own cache is the default.
set -euo pipefail
from=$(cd "$(dirname "$0")/../../.." && pwd)
to=$1
[ -e "$to" ] && { echo "$to is there already"; exit 2; }
mkdir -p "$to/home"
export LINGTAI_HOME="$to/home"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"

git clone --quiet "$from" "$to/repo"
# What is not committed here comes too, so that the flow can be tried before a commit.
(cd "$from" && git ls-files --cached --others --exclude-standard --deduplicate | while read -r f; do [ -e "$f" ] && echo "$f"; done) |
  rsync -a --files-from=- "$from/" "$to/repo/"
(cd "$from" && git ls-files --deleted) | (cd "$to/repo" && while read -r f; do rm -f "$f"; done)
cd "$to/repo"
# The story starts with nothing in use: what was adopted for real is left out of the copy.
rm -f evals/layout/live.json evals/layout/results/*.json evals/layout/results/*.md
git config user.name scripted && git config user.email scripted@example.invalid && git config commit.gpgsign false
git add -A && { git diff --cached --quiet || git commit --quiet -m 'scratch: what was not committed'; }
pnpm install --silent >/dev/null 2>&1

say() { printf '\n$ pnpm evals %s\n' "$*"; }
evals() { say "$@"; node evals/layout/poc/scripted.ts "$@" || echo "(exit $?)"; }
# Two runs in one minute would share a name, and the second is refused: the clock is moved on instead of waited for.
export SCRIPTED_MINUTES=0
minute() { SCRIPTED_MINUTES=$((SCRIPTED_MINUTES + 2)); }

evals layout --full
evals layout --adopt
git show --stat --format='%h %s' HEAD | cat

perl -0pi -e 's/(code reads where the elements are\.)`/$1\nA name must match in full: "Queue" is not "Queued"; where the page has no such element, answer null.`/' packages/verify/src/run.ts
git diff --stat | cat
evals layout --full
minute
evals layout/align
git commit --quiet -am 'feat(verify): a name must match in full'
minute
evals layout --full
first=$(ls evals/layout/results/*.json | head -1 | xargs basename | sed 's/\.json//')
evals layout --against "$first"
evals layout --adopt "$first"
evals layout --adopt
git show --stat --format='%h %s' HEAD | cat
cat evals/layout/live.json
git status --short
