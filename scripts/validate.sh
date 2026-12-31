#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MAKUCUT_LIVE_TESTS=0
node "$ROOT/scripts/check-creator-baseline.mjs"
node "$ROOT/scripts/test-creator-baseline.mjs"
node "$ROOT/scripts/test-suite-guidance.mjs"
node --test "$ROOT"/skills/makucut-creator/tests/*.test.mjs
