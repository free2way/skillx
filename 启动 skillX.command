#!/bin/zsh
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! python3 -c 'import sys; sys.exit(sys.version_info < (3,11))'; then
    echo "skillX 需要 Python 3.11 或以上版本。"
    exit 1
fi
exec python3 -B server.py --port 0 --open
