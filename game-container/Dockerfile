FROM ubuntu:22.04

ENV DEBIAN_FRONTEND=noninteractive \
    DISPLAY=:1 \
    SCREEN_WIDTH=1280 \
    SCREEN_HEIGHT=720 \
    SCREEN_DEPTH=24

# ── System packages ────────────────────────────────────────────────────────
RUN apt-get update && apt-get install -y \
    # Java runtime for RuneLite
    openjdk-11-jre-headless \
    # Virtual framebuffer + VNC server
    xvfb \
    x11vnc \
    # Minimal window manager (needed for window focus/drag)
    openbox \
    # Browser for Jagex OAuth login popup
    chromium-browser \
    # Utilities
    wget \
    ca-certificates \
    libglib2.0-0 \
    libx11-6 \
    libxext6 \
    libxrender1 \
    libxtst6 \
    fonts-noto \
    xdg-utils \
    && rm -rf /var/lib/apt/lists/*

# ── Chromium no-sandbox wrapper ────────────────────────────────────────────
# Docker containers lack the kernel namespacing that Chromium's sandbox needs.
# We create a thin wrapper that disables the sandbox for internal use only.
RUN printf '#!/bin/bash\nexec /usr/bin/chromium-browser --no-sandbox --disable-dev-shm-usage "$@"\n' \
      > /usr/local/bin/chromium-nosandbox \
    && chmod +x /usr/local/bin/chromium-nosandbox \
    # Register as the system default browser so RuneLite's OAuth open-URL call works
    && update-alternatives --install /usr/bin/x-www-browser x-www-browser \
         /usr/local/bin/chromium-nosandbox 200 \
    && update-alternatives --install /usr/bin/gnome-www-browser gnome-www-browser \
         /usr/local/bin/chromium-nosandbox 200

# ── Download RuneLite launcher ─────────────────────────────────────────────
# The all-platform JAR handles self-updating, plugin management, and both
# legacy and Jagex account authentication.
RUN wget -q -O /opt/RuneLite.jar \
    "https://github.com/runelite/launcher/releases/latest/download/RuneLite.jar"

# ── Startup script ─────────────────────────────────────────────────────────
COPY scripts/start.sh /start.sh
RUN chmod +x /start.sh

EXPOSE 5900

CMD ["/start.sh"]
