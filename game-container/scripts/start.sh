#!/bin/bash
# Container entry-point: virtual display → VNC → RuneLite
set -e

echo "[container] Starting virtual display (${SCREEN_WIDTH}x${SCREEN_HEIGHT}x${SCREEN_DEPTH} on ${DISPLAY})..."
Xvfb "${DISPLAY}" -screen 0 "${SCREEN_WIDTH}x${SCREEN_HEIGHT}x${SCREEN_DEPTH}" &
XVFB_PID=$!
sleep 2

# Openbox provides basic window management (focus, move, resize)
export DISPLAY="${DISPLAY}"
openbox &
sleep 0.5

echo "[container] Starting x11vnc on :5900 (no password — access controlled by backend proxy)..."
x11vnc \
    -display "${DISPLAY}" \
    -nopw \
    -forever \
    -shared \
    -rfbport 5900 \
    -noxdamage \
    -quiet &
sleep 1

echo "[container] Launching RuneLite..."
# exec replaces the shell: when RuneLite exits the container exits cleanly.
exec java \
    -Xmx1g \
    -Dawt.useSystemAAFontSettings=gasp \
    -Drunelite.launcher.noupdate=false \
    -jar /opt/RuneLite.jar
