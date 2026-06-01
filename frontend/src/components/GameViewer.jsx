import { useEffect, useRef, useState, useCallback } from 'react';
import RFB from '@novnc/novnc/core/rfb.js';
import '../App.css';

function formatMs(ms) {
  if (ms <= 0) return 'Expired';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function GameViewer({ sessionId, sessionInfo, onStop }) {
  const containerRef = useRef(null);
  const rfbRef       = useRef(null);

  const [status,   setStatus]   = useState('connecting'); // connecting | connected | disconnected | error
  const [timeLeft, setTimeLeft] = useState('');

  // ── Countdown timer ────────────────────────────────────────────────────
  useEffect(() => {
    if (!sessionInfo) return;
    const startedAt  = sessionInfo._startedAt ?? Date.now();
    const expiresAt  = startedAt + sessionInfo.expiresIn;

    const tick = () => setTimeLeft(formatMs(expiresAt - Date.now()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [sessionInfo]);

  // ── noVNC connection ───────────────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || !sessionId) return;

    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl    = `${protocol}//${location.host}/ws/${sessionId}`;

    let rfb;
    try {
      rfb = new RFB(containerRef.current, wsUrl);
    } catch (err) {
      console.error('noVNC init error:', err);
      setStatus('error');
      return;
    }

    rfb.scaleViewport = true;   // fit the game canvas to the available space
    rfb.resizeSession = false;  // don't ask the server to resize the display
    rfb.showDotCursor = true;

    rfb.addEventListener('connect', () => {
      setStatus('connected');
      rfb.focus();
    });

    rfb.addEventListener('disconnect', (evt) => {
      setStatus(evt.detail?.clean ? 'disconnected' : 'error');
    });

    // VNC is configured without a password; satisfy any credential request immediately
    rfb.addEventListener('credentialsrequired', () => {
      rfb.sendCredentials({ password: '' });
    });

    rfbRef.current = rfb;

    return () => {
      rfb.disconnect();
      rfbRef.current = null;
    };
  }, [sessionId]);

  const handleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (el?.requestFullscreen) el.requestFullscreen();
  }, []);

  // Map status to a human label for the header dot tooltip
  const statusLabel = {
    connecting:   'Connecting…',
    connected:    'Connected',
    disconnected: 'Disconnected',
    error:        'Connection error',
  }[status] ?? status;

  return (
    <div className="viewer-layout">
      {/* ── Top bar ─────────────────────────────────────────────────────── */}
      <header className="viewer-header">
        <div className="viewer-title">
          <span>⚔️</span>
          <span>OSRS Web Client</span>
          <span className={`status-dot status-${status}`} title={statusLabel} />
        </div>

        <div className="viewer-controls">
          {timeLeft && <span className="session-timer">⏱ {timeLeft}</span>}

          <button className="ctrl-btn" onClick={handleFullscreen} title="Fullscreen">
            ⛶
          </button>

          <button className="ctrl-btn stop-btn" onClick={onStop} title="End session">
            ✕ End session
          </button>
        </div>
      </header>

      {/* ── Game area ───────────────────────────────────────────────────── */}
      <div className="game-area">
        {status === 'connecting' && (
          <div className="overlay">
            <div className="overlay-spinner" />
            <p>Connecting to your game container…</p>
          </div>
        )}

        {(status === 'disconnected' || status === 'error') && (
          <div className="overlay">
            <p className="overlay-error">
              {status === 'error'
                ? 'The connection was lost unexpectedly. End this session and start a new one.'
                : 'Session ended.'}
            </p>
            <button className="start-btn" style={{ maxWidth: 240 }} onClick={onStop}>
              ← Back to home
            </button>
          </div>
        )}

        {/* noVNC renders a <canvas> into this div */}
        <div ref={containerRef} className="vnc-canvas" />
      </div>
    </div>
  );
}
