import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { ArrowLeft, Trophy } from 'lucide-react';
import type {
  GameSlug,
  GhostPoint,
  GhostRun,
  LeaderboardEntry,
  TrackId,
} from '../../shared/types.ts';
import { getGameSpec } from '../games/registry.ts';
import { WesternRobRun } from '../games/WesternRobRun.tsx';
import { PongMaster } from '../games/PongMaster.tsx';
import { HankCctv } from '../games/HankCctv.tsx';
import { AsmonTd } from '../games/AsmonTd.tsx';
import { RidgeRush } from '../games/RidgeRush.tsx';
import {
  fetchGhosts,
  fetchLeaderboard,
  submitGhostRun,
  submitLeaderboardScore,
} from '../api.ts';

interface GameStageProps {
  slug: GameSlug;
  onBack: () => void;
  onScoreSubmitted: () => void;
}

const HANDLE_STORAGE_KEY = 'xqc_arcade_handle';

function getInitialHandle(): string {
  try {
    const saved = window.localStorage.getItem(HANDLE_STORAGE_KEY);
    if (saved && /^[A-Za-z0-9_-]{2,20}$/.test(saved)) return saved;
  } catch {
    // ignore storage access issues
  }
  return 'arcade_player';
}

export function GameStage({ slug, onBack, onScoreSubmitted }: GameStageProps) {
  const spec = getGameSpec(slug);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [lbError, setLbError] = useState<string | null>(null);
  const [handle, setHandle] = useState<string>(getInitialHandle);
  const [pendingRun, setPendingRun] = useState<{
    score: number;
    metadata: Record<string, unknown>;
  } | null>(null);
  const [liveScore, setLiveScore] = useState<number>(0);
  const [submitState, setSubmitState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [bestGhost, setBestGhost] = useState<GhostRun | null>(null);
  const [pendingGhost, setPendingGhost] = useState<{
    trackId: TrackId;
    lapMs: number;
    path: GhostPoint[];
  } | null>(null);

  const loadLeaderboard = useCallback(async () => {
    try {
      setLbError(null);
      const data = await fetchLeaderboard(slug);
      setEntries(data);
    } catch (err) {
      setLbError(err instanceof Error ? err.message : 'Unable to load leaderboard');
    }
  }, [slug]);

  useEffect(() => {
    setPendingRun(null);
    setLiveScore(0);
    setSubmitState('idle');
    setSubmitMessage(null);
    setPendingGhost(null);
    void loadLeaderboard();
  }, [slug, loadLeaderboard]);

  useEffect(() => {
    if (slug !== 'ridge-rush') return;
    let active = true;
    fetchGhosts('ridge-hairpin')
      .then((ghosts) => {
        if (active) setBestGhost(ghosts[0] ?? null);
      })
      .catch(() => {
        if (active) setBestGhost(null);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const handleRunComplete = useCallback(
    (score: number, metadata: unknown) => {
      const clampedScore = Math.max(0, Math.min(spec.maxScore, Math.round(score)));
      setPendingRun({
        score: clampedScore,
        metadata: (metadata && typeof metadata === 'object' ? metadata : {}) as Record<string, unknown>,
      });
      setLiveScore(clampedScore);
      setSubmitState('idle');
      setSubmitMessage(null);
    },
    [spec.maxScore],
  );

  const handleGhostComplete = useCallback((trackId: TrackId, lapMs: number, path: GhostPoint[]) => {
    setPendingGhost({ trackId, lapMs: Math.round(lapMs), path });
  }, []);

  const handleSaveScore = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingRun) return;
    const trimmed = handle.trim();
    if (!/^[A-Za-z0-9_-]{2,20}$/.test(trimmed)) {
      setSubmitState('error');
      setSubmitMessage('Handle must be 2–20 chars (letters, numbers, _ or -).');
      return;
    }

    setSubmitState('saving');
    setSubmitMessage(null);
    try {
      window.localStorage.setItem(HANDLE_STORAGE_KEY, trimmed);
    } catch {
      // ignore storage issues
    }

    try {
      await submitLeaderboardScore({
        game_slug: slug,
        player_handle: trimmed,
        score: pendingRun.score,
        metadata: pendingRun.metadata,
      });

      if (slug === 'ridge-rush' && pendingGhost && pendingGhost.path.length >= 10) {
        await submitGhostRun({
          track_id: pendingGhost.trackId,
          player_handle: trimmed,
          lap_ms: pendingGhost.lapMs,
          path: pendingGhost.path.slice(0, 180),
        });
        const refreshedGhosts = await fetchGhosts(pendingGhost.trackId);
        setBestGhost(refreshedGhosts[0] ?? null);
        setPendingGhost(null);
      }

      setSubmitState('saved');
      setSubmitMessage('Saved to D1 leaderboard.');
      await loadLeaderboard();
      onScoreSubmitted();
    } catch (err) {
      setSubmitState('error');
      setSubmitMessage(err instanceof Error ? err.message : 'Score submission failed');
    }
  };

  return (
    <section className="view-panel" aria-label={spec.title}>
      <div className="stage-topbar">
        <div className="stage-title-block">
          <button type="button" className="arcade-btn arcade-btn-ghost" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Hub</span>
          </button>
          <div>
            <h2 className="stage-title">{spec.title}</h2>
            <p className="controls-note">{spec.controlsHint}</p>
          </div>
        </div>
        <span className="game-badge">LIVE SCORE: {liveScore.toLocaleString()}</span>
      </div>

      <div className="stage-layout">
        <div className="stage-main">
          {slug === 'western-rob-run' && (
            <WesternRobRun onRunComplete={handleRunComplete} onScoreChange={setLiveScore} />
          )}
          {slug === 'pong-master' && (
            <PongMaster onRunComplete={handleRunComplete} onScoreChange={setLiveScore} />
          )}
          {slug === 'hank-cctv' && (
            <HankCctv onRunComplete={handleRunComplete} onScoreChange={setLiveScore} />
          )}
          {slug === 'asmon-td' && (
            <AsmonTd onRunComplete={handleRunComplete} onScoreChange={setLiveScore} />
          )}
          {slug === 'ridge-rush' && (
            <RidgeRush
              onRunComplete={handleRunComplete}
              onScoreChange={setLiveScore}
              bestGhost={bestGhost}
              onGhostComplete={handleGhostComplete}
            />
          )}
        </div>

        <aside className="stage-side" aria-label="Score submission and leaderboard">
          <div className="side-card">
            <h3>Submit Run to D1</h3>
            <form onSubmit={handleSaveScore} className="game-root">
              <label className="field-label">
                <span>Player Handle</span>
                <input
                  type="text"
                  className="text-input mono"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  maxLength={20}
                  pattern="[A-Za-z0-9_-]{2,20}"
                  placeholder="arcade_player"
                  required
                />
              </label>

              <div className="game-badge">
                {pendingRun
                  ? `READY: ${pendingRun.score.toLocaleString()} PTS`
                  : 'Finish a run to unlock submission'}
              </div>

              {pendingGhost && (
                <div className="webcam-note">
                  Ghost lap captured: {(pendingGhost.lapMs / 1000).toFixed(2)}s
                </div>
              )}

              <button
                type="submit"
                className="arcade-btn arcade-btn-primary"
                disabled={!pendingRun || submitState === 'saving' || submitState === 'saved'}
              >
                {submitState === 'saving'
                  ? 'Saving...'
                  : submitState === 'saved'
                    ? 'Saved to D1'
                    : 'Save Score'}
              </button>

              {submitMessage && (
                <div className={submitState === 'error' ? 'studio-error' : 'studio-ok'}>
                  {submitMessage}
                </div>
              )}
            </form>
          </div>

          <div className="side-card">
            <h3>
              <Trophy size={13} aria-hidden="true" /> D1 Top Scores
            </h3>
            {lbError && <div className="studio-error">{lbError}</div>}
            {entries.length === 0 ? (
              <div className="empty-state">No runs recorded yet. Be first on the board.</div>
            ) : (
              <ol className="leaderboard-list">
                {entries.slice(0, 10).map((entry, idx) => (
                  <li key={entry.id} className="leaderboard-row">
                    <span className="lb-rank">#{idx + 1}</span>
                    <span className="lb-handle">{entry.player_handle}</span>
                    <span className="lb-score">{entry.score.toLocaleString()}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="side-card">
            <h3>How To Play</h3>
            <p className="controls-note">{spec.instructions}</p>
          </div>
        </aside>
      </div>
    </section>
  );
}
