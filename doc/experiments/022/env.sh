#!/bin/bash
# env.sh <tree> <port> — the `local` environment of e2e-acceptance.md §七 by hand:
# a fresh LINGTAI_HOME on SQLite, one team project, the board on its own port.
# Prints HOME=<dir> and SEED=<cmd> lines; leaves the board running (pid in $H/board.pid).
set -euo pipefail
TREE=$1 PORT=$2
H=$(mktemp -d /tmp/lingtai-e2e.XXXXXX)
printf 'database:\n  store: sqlite\n' > "$H/config.yml"
cp "$(dirname "$0")/seed.ts" "$TREE/apps/board/e2e-seed.ts"
# Nothing of this machine's own Lingtai reaches the board: a clean environment.
CLEAN=(env -i "HOME=$HOME" "PATH=$PATH" "LINGTAI_HOME=$H" "LINGTAI_BOARD_PORT=$PORT" "LINGTAI_BOARD_HOST=127.0.0.1" "NEXT_TELEMETRY_DISABLED=1")
T0=$(date +%s.%N)
( cd "$TREE" && nohup "${CLEAN[@]}" pnpm --filter @lingtai/board dev > "$H/board.log" 2>&1 & echo $! > "$H/board.pid" )
until curl -s -o /dev/null "http://127.0.0.1:$PORT/"; do sleep 0.5; done
T1=$(date +%s.%N)
echo "HOME=$H"
echo "LISTENING=$(echo "$T1 - $T0" | bc)"
echo "SEED=env -i HOME=$HOME PATH=$PATH LINGTAI_HOME=$H node $TREE/apps/board/e2e-seed.ts"
