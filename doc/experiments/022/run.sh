#!/bin/bash
# run.sh <tree> <port> <name> [runner args…] — a fresh home, the board, the script, the board stopped.
set -uo pipefail
D=$(cd "$(dirname "$0")" && pwd)
TREE=$1 PORT=$2 NAME=$3; shift 3
kill $(lsof -ti :"$PORT") 2>/dev/null; sleep 1
bash "$D/env.sh" "$TREE" "$PORT" > "$D/$NAME.env"
grep -E '^(HOME|LISTENING)' "$D/$NAME.env"
SEED=$(sed -n 's/^SEED=//p' "$D/$NAME.env")
node "$D/runner.mjs" "$D/1547.md" --base "http://127.0.0.1:$PORT" --out "$D/out/$NAME" --seed "$SEED" "$@"
RC=$?
kill $(lsof -ti :"$PORT") 2>/dev/null
exit $RC
