#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SOURCE="${1:-${MAKUCUT_ROOT:-$ROOT/../makucut}}"
SOURCE_DIR="$SOURCE/skills/makucut-creator"
TARGET_DIR="$ROOT/skills/makucut-creator"

if [[ ! -f "$SOURCE_DIR/SKILL.md" ]]; then
  echo "source skill not found: $SOURCE_DIR" >&2
  echo "usage: $0 /path/to/makucut" >&2
  exit 1
fi

rsync -a --delete \
  --exclude '.DS_Store' \
  --exclude '__pycache__' \
  "$SOURCE_DIR/" "$TARGET_DIR/"

echo "synced $SOURCE_DIR -> $TARGET_DIR"
