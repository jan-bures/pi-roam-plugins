#!/bin/sh
# Runs a command in one of two slots shared by the plugin builders: `./heavy.sh node --test ...`.
# This machine is busy and short of memory, so every test server, browser or speech model run goes through here.
export PATH="$HOME/.local/share/pi/install/current/node/bin:$HOME/.local/bin:$PATH"
export CHROMIUM_BIN="$HOME/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"
L=/tmp/pi-roam-plugins
while :; do
	for slot in "$L.lock" "$L.2.lock"; do
		flock -n -E 199 "$slot" nice -n 5 timeout "${HEAVY_TIMEOUT:-420}" "$@"
		code=$?
		[ "$code" = 199 ] || exit "$code"
	done
	sleep 1
done
