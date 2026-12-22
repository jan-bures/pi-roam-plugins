#!/bin/sh
# The plugin's tests, one heavy job: ./run.sh [test files]
cd "$(dirname "$0")/.." || exit 1
export PI_ROAM_BROWSER_TESTS=1 PI_ROAM_SHOTS="$PWD/details/shots/"
[ $# -eq 0 ] && set -- details/test/*.test.ts
exec ./heavy.sh node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register \
	--test --test-timeout=300000 "$@"
