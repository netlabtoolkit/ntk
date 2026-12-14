#!/bin/bash
# Rebuild and relaunch the dev NTK in one step, for trying out a change:
#   1. the running dev NTK saves its patch and quits (SIGUSR2, see
#      saveAndQuit in server/electronApp.js) - no "Save changes?" prompt
#   2. npm run build, keeping that saved patch (the build replaces
#      server/currentPatch.ntk with the empty patch)
#   3. NTK reopens through the NTK Dev Launcher, with the patch loaded
# Stops without building if NTK doesn't quit (its save failed), and
# without relaunching if the build fails. Test launches (started with
# --remote-debugging-port) are left alone.
#   --no-launch   build only, don't reopen NTK
set -u
cd "$(dirname "$0")/.." || exit 1

LAUNCH=1
[ "${1:-}" = "--no-launch" ] && LAUNCH=0
LOG="${TMPDIR:-/tmp}/ntk-rebuild.log"
BACKUP="${TMPDIR:-/tmp}/ntk-currentPatch-before-rebuild.ntk"

# The user's NTK: Electron started on ./server with no extra arguments.
PID=$(pgrep -f 'Electron\.app/Contents/MacOS/Electron \./server$' | head -1)
if [ -n "$PID" ]; then
	echo "Saving the patch and quitting NTK..."
	kill -USR2 "$PID"
	for i in $(seq 1 40); do
		kill -0 "$PID" 2>/dev/null || break
		sleep 0.5
	done
	if kill -0 "$PID" 2>/dev/null; then
		echo "NTK is still open (its save failed, or it's waiting on a dialog). Nothing was rebuilt."
		exit 1
	fi
	sleep 1   # let the server let go of port 9001
else
	echo "NTK isn't running; building only."
fi

cp server/currentPatch.ntk "$BACKUP"
echo "Building (log: $LOG)..."
npm run build > "$LOG" 2>&1
STATUS=$?
cp "$BACKUP" server/currentPatch.ntk
if [ $STATUS -ne 0 ] || ! grep -q "SCSS files built" "$LOG"; then
	echo "The build failed - see $LOG. Your patch is kept; NTK was not reopened."
	exit 1
fi
echo "Built; patch kept."

if [ $LAUNCH -eq 1 ] && [ -n "$PID" ]; then
	if [ -d "/Applications/NTK Dev Launcher.app" ]; then
		open -a "NTK Dev Launcher"
	else
		open "/Applications/NTK Dev.command"
	fi
	echo "NTK is reopening."
fi
