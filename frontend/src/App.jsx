import { useState, useCallback } from 'react';
import GameViewer from './components/GameViewer';
import './App.css';

export default function App() {
  const [sessionId,   setSessionId]   = useState(null);
  const [sessionInfo, setSessionInfo] = useState(null);
  const [loading,     setLoading]     = useState(false);
  const [error,       setError]       = useState(null);

  const startSession = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/session', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
      setSessionId(data.sessionId);
      // Record client-side start time so the countdown timer is accurate
      setSessionInfo({ ...data, _startedAt: Date.now() });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const stopSession = useCallback(async () => {
    if (!sessionId) return;
    try {
      await fetch(`/api/session/${sessionId}`, { method: 'DELETE' });
    } catch { /* best-effort */ }
    setSessionId(null);
    setSessionInfo(null);
  }, [sessionId]);

  if (sessionId) {
    return <GameViewer sessionId={sessionId} sessionInfo={sessionInfo} onStop={stopSession} />;
  }

  return (
    <div className="landing">
      <div className="landing-card">
        <div className="logo">
          <span className="logo-icon">⚔️</span>
          <h1>OSRS Web Client</h1>
        </div>

        <p className="tagline">
          Play Old School RuneScape via RuneLite — right in your browser.
          No downloads, no installs.
        </p>

        <ul className="features">
          <li><span>🔒</span><span>Credentials typed inside the isolated container — server never sees them</span></li>
          <li><span>🧩</span><span>Full RuneLite plugin support out of the box</span></li>
          <li><span>🔑</span><span>Jagex account OAuth login supported (browser opens inside the stream)</span></li>
          <li><span>🗑️</span><span>Container destroyed automatically when your session ends</span></li>
        </ul>

        {error && <div className="error-banner">{error}</div>}

        <button className="start-btn" onClick={startSession} disabled={loading}>
          {loading
            ? <><span className="spinner" /> Starting container… (up to 90 s)</>
            : 'Start Playing'}
        </button>

        <p className="disclaimer">
          Sessions last up to 2 hours. This service is not affiliated with Jagex or RuneLite.
        </p>
      </div>
    </div>
  );
}
