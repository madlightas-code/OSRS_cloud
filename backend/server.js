'use strict';

const express      = require('express');
const http         = require('http');
const net          = require('net');
const { WebSocketServer } = require('ws');
const Docker       = require('dockerode');
const { v4: uuidv4 } = require('uuid');
const rateLimit    = require('express-rate-limit');
const path         = require('path');

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const GAME_IMAGE     = process.env.GAME_IMAGE    || 'osrs-runelite';
const GAME_NETWORK   = process.env.GAME_NETWORK  || 'osrs-game-network';
const MAX_SESSION_MS = parseInt(process.env.MAX_SESSION_MS, 10) || 2 * 60 * 60 * 1000;
const PORT           = parseInt(process.env.PORT, 10) || 3001;
const VNC_PORT       = 5900;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const docker   = new Docker();
/** @type {Map<string, { container: any, containerIP: string, createdAt: number, expiryTimer: NodeJS.Timeout }>} */
const sessions = new Map();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Poll the VNC TCP port until it accepts connections or the timeout elapses.
 * @param {string} host
 * @param {number} timeoutMs
 * @returns {Promise<boolean>}
 */
function waitForVNC(host, timeoutMs = 90_000) {
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;

    function attempt() {
      if (Date.now() > deadline) return resolve(false);
      const sock = net.createConnection({ host, port: VNC_PORT });
      sock.setTimeout(2000);
      sock.on('connect', () => { sock.destroy(); resolve(true); });
      sock.on('error',   () => { sock.destroy(); retry(); });
      sock.on('timeout', () => { sock.destroy(); retry(); });
    }

    function retry() { setTimeout(attempt, 1500); }
    attempt();
  });
}

async function terminateSession(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return;
  clearTimeout(session.expiryTimer);
  sessions.delete(sessionId);
  try {
    await session.container.stop({ t: 5 });
    await session.container.remove();
    console.log(`[session] terminated ${sessionId}`);
  } catch (err) {
    console.warn(`[session] force-removing ${sessionId}: ${err.message}`);
    try { await session.container.remove({ force: true }); } catch { /* ignore */ }
  }
}

// ---------------------------------------------------------------------------
// Express app
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json());

// Serve the built frontend in production
if (process.env.NODE_ENV === 'production') {
  const dist = path.join(__dirname, '..', 'frontend', 'dist');
  app.use(express.static(dist));
}

// Rate-limit session creation: max 3 per IP per hour
const sessionLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sessions started. Try again in an hour.' },
});

// POST /api/session  — spin up a new game container
app.post('/api/session', sessionLimiter, async (req, res) => {
  const sessionId = uuidv4();

  let container;
  try {
    container = await docker.createContainer({
      Image: GAME_IMAGE,
      name: `osrs-${sessionId}`,
      HostConfig: {
        NetworkMode: GAME_NETWORK,
        Memory: Math.round(1.5 * 1024 ** 3), // 1.5 GB
        CpuPeriod: 100_000,
        CpuQuota:  100_000, // 1 vCPU
        AutoRemove: false,
      },
    });

    await container.start();

    const info        = await container.inspect();
    const networkInfo = info.NetworkSettings.Networks[GAME_NETWORK];
    if (!networkInfo?.IPAddress) {
      throw new Error(`Container not attached to network "${GAME_NETWORK}". Did you create it first?`);
    }
    const containerIP = networkInfo.IPAddress;

    console.log(`[session] created ${sessionId} — container IP ${containerIP}`);
    console.log(`[session] waiting for VNC on ${containerIP}:${VNC_PORT}...`);

    const ready = await waitForVNC(containerIP, 90_000);
    if (!ready) {
      throw new Error('Game container started but VNC did not become ready in time.');
    }

    const expiryTimer = setTimeout(() => terminateSession(sessionId), MAX_SESSION_MS);
    sessions.set(sessionId, { container, containerIP, createdAt: Date.now(), expiryTimer });

    console.log(`[session] VNC ready — serving session ${sessionId}`);
    return res.json({ sessionId, expiresIn: MAX_SESSION_MS });

  } catch (err) {
    console.error('[session] startup error:', err.message);
    if (container) {
      try { await container.remove({ force: true }); } catch { /* ignore */ }
    }
    return res.status(503).json({ error: err.message });
  }
});

// GET /api/session/:id  — check status
app.get('/api/session/:id', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found.' });
  return res.json({
    sessionId:  req.params.id,
    createdAt:  session.createdAt,
    expiresAt:  session.createdAt + MAX_SESSION_MS,
  });
});

// DELETE /api/session/:id  — end a session
app.delete('/api/session/:id', async (req, res) => {
  if (!sessions.has(req.params.id)) {
    return res.status(404).json({ error: 'Session not found.' });
  }
  await terminateSession(req.params.id);
  return res.json({ success: true });
});

// ---------------------------------------------------------------------------
// HTTP + WebSocket server
// ---------------------------------------------------------------------------
const server = http.createServer(app);
const wss    = new WebSocketServer({ noServer: true });

// Upgrade handler — route /ws/<sessionId> to VNC proxy
server.on('upgrade', (req, socket, head) => {
  // Validate URL shape before accepting the upgrade
  const match = req.url.match(/^\/ws\/([0-9a-f-]{36})$/i);
  if (!match) {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, match[1]);
  });
});

wss.on('connection', (ws, _req, sessionId) => {
  const session = sessions.get(sessionId);
  if (!session) {
    ws.close(1008, 'Session not found');
    return;
  }

  // Open a raw TCP connection to the container's x11vnc
  const tcp = net.createConnection({ host: session.containerIP, port: VNC_PORT });

  tcp.on('connect', () => console.log(`[proxy] connected  session=${sessionId}`));

  // VNC → browser
  tcp.on('data', (chunk) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(chunk, { binary: true }, (err) => {
        if (err) tcp.destroy();
      });
    }
  });

  // browser → VNC
  ws.on('message', (data) => {
    tcp.write(Buffer.from(data));
  });

  const close = (reason) => {
    console.log(`[proxy] closed session=${sessionId} reason=${reason}`);
    if (!tcp.destroyed)                                tcp.destroy();
    if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) ws.close();
  };

  ws.on('close',  ()    => close('ws-close'));
  ws.on('error',  (e)   => close(`ws-err:${e.message}`));
  tcp.on('close', ()    => close('tcp-close'));
  tcp.on('error', (e)   => close(`tcp-err:${e.message}`));
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
server.listen(PORT, () => {
  console.log(`OSRS Web backend  http://localhost:${PORT}`);
  console.log(`  image   : ${GAME_IMAGE}`);
  console.log(`  network : ${GAME_NETWORK}`);
  console.log(`  max TTL : ${MAX_SESSION_MS / 60_000} min`);
});

// Graceful shutdown — remove all running containers
async function shutdown() {
  console.log('Shutting down — cleaning up sessions...');
  await Promise.allSettled([...sessions.keys()].map(terminateSession));
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT',  shutdown);
