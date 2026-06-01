# OSRS Web Client

Play Old School RuneScape via **RuneLite** directly in any modern browser — no Java, no launcher, no local installs required for the end-user.

## How it works

```
Browser (React + noVNC)
    ↕  WebSocket
Node.js Backend  (Express + WS-to-TCP proxy)
    ↕  Docker API / raw TCP
Game Container  (Ubuntu 22.04 · Xvfb · x11vnc · Openbox · Chromium · RuneLite)
```

1. User clicks **Start Playing** → the backend spins up a Docker container.
2. Inside the container a virtual display (Xvfb) runs RuneLite.
3. x11vnc streams that display over VNC.
4. The backend proxies the VNC connection through a WebSocket.
5. The browser renders it using the **noVNC** JavaScript library — no plugin needed.
6. The user logs in *inside* the streamed RuneLite UI.  
   - **Legacy login**: type username + password in RuneLite.  
   - **Jagex account login**: RuneLite opens Chromium (also inside the container, visible in the stream) for the OAuth flow.
7. The container is destroyed when the session ends or times out (2 hours).

> **Your credentials are never transmitted to or stored by this server.** They are typed into the containerised RuneLite client and sent directly to Jagex's servers from within the container.

---

## Server prerequisites

| Requirement | Version |
|---|---|
| Docker Engine | 20 + |
| Docker Compose | v2 |
| Node.js | 18 + |
| RAM per session | ≥ 2 GB |
| CPU per session | 1 vCPU |

---

## Quick start (development)

### 1 — Build the game container image

```bash
docker build -t osrs-runelite ./game-container
```

> First build downloads ~500 MB of packages + the RuneLite JAR; subsequent builds use the Docker cache.

### 2 — Create the Docker network

The backend and game containers must share a network so the backend can reach VNC.

```bash
docker network create osrs-game-network
```

### 3 — Start the backend

```bash
cd backend
npm install
node server.js
```

The server listens on `http://localhost:3001`.

### 4 — Start the frontend dev server

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** in your browser.

---

## Production deployment (Docker Compose)

```bash
# 1. Build the game image (must be done separately — it is not in compose)
docker build -t osrs-runelite ./game-container

# 2. Build the frontend static files
cd frontend && npm install && npm run build && cd ..

# 3. Start the backend container (serves the built frontend too)
docker compose up -d
```

The backend serves the built frontend from `frontend/dist/` on port **3001**.  
Put Nginx or a reverse proxy in front for TLS termination.

---

## Environment variables (backend)

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | HTTP port |
| `GAME_IMAGE` | `osrs-runelite` | Docker image for game containers |
| `GAME_NETWORK` | `osrs-game-network` | Docker network name |
| `MAX_SESSION_MS` | `7200000` | Session TTL in ms (default 2 h) |
| `NODE_ENV` | — | Set to `production` to serve `frontend/dist/` |

---

## Security notes

- **VNC port (5900) is never exposed to the host or internet.** Game containers are only reachable from the backend via Docker's internal network.
- The backend validates every WebSocket upgrade request against the known session map before proxying.
- Session creation is rate-limited to **3 per IP per hour**.
- Containers are given a **1.5 GB memory cap** and **1 vCPU quota**.
- Containers are removed (not just stopped) after the session ends, wiping all data.

---

## Project structure

```
osrs-cloud/
├── docker-compose.yml          # Production orchestration
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   └── server.js               # Express + WebSocket VNC proxy + Docker management
├── game-container/
│   ├── Dockerfile              # Ubuntu + Java + Xvfb + x11vnc + Chromium + RuneLite
│   └── scripts/
│       └── start.sh            # Container entry-point
└── frontend/
    ├── index.html
    ├── vite.config.js
    └── src/
        ├── App.jsx             # Session management + landing page
        ├── App.css
        └── components/
            └── GameViewer.jsx  # noVNC viewer + session timer
```

---

## Legal

This project is not affiliated with, endorsed by, or connected to **Jagex Ltd** or the **RuneLite** project.  
Using this service is subject to the [Old School RuneScape Terms of Service](https://www.jagex.com/en-GB/terms/rules-of-oldschool).  
Account sharing and automation remain against the rules — this tool is intended for legitimate cloud-gaming use only.
