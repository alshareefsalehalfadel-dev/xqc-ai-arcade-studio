import { ArrowUpRight, Terminal, Workflow } from 'lucide-react';
import type { GameSlug, LeaderboardEntry } from '../../shared/types.ts';
import { GAME_REGISTRY } from '../games/registry.ts';
import type { AppView } from './ShellNav.tsx';

interface ArcadeHubProps {
  topScores: Partial<Record<GameSlug, LeaderboardEntry | null>>;
  swarmCount: number;
  translationCount: number;
  onSelect: (view: AppView) => void;
}

function tagClass(slug: GameSlug): string {
  switch (slug) {
    case 'western-rob-run':
      return 'card-tag card-tag-amber';
    case 'pong-master':
      return 'card-tag card-tag-slate';
    case 'hank-cctv':
      return 'card-tag card-tag-vermilion';
    case 'asmon-td':
      return 'card-tag card-tag-sage';
    case 'ridge-rush':
      return 'card-tag card-tag-amber';
  }
}

export function ArcadeHub({ topScores, swarmCount, translationCount, onSelect }: ArcadeHubProps) {
  return (
    <section className="view-panel" aria-label="Arcade hub">
      <header className="page-header">
        <div>
          <p className="page-kicker">Browser-Native Suite · Zero Paid Assets</p>
          <h2 className="page-title">XQC AI Arcade &amp; Swarm Studio</h2>
          <p className="page-subtitle">
            Five playable 60fps Canvas games paired with the multi-agent Swarm Orchestrator and
            casual-to-technical Prompt Translator. Leaderboards, ghost runs, and studio sessions
            persist in Cloudflare D1.
          </p>
        </div>

        <div className="telemetry-strip" aria-label="Platform metrics">
          <div className="telemetry-cell">
            <span className="telemetry-label">Games</span>
            <span className="telemetry-value">05</span>
          </div>
          <div className="telemetry-cell">
            <span className="telemetry-label">Swarms</span>
            <span className="telemetry-value">{String(swarmCount).padStart(2, '0')}</span>
          </div>
          <div className="telemetry-cell">
            <span className="telemetry-label">Specs</span>
            <span className="telemetry-value">{String(translationCount).padStart(2, '0')}</span>
          </div>
        </div>
      </header>

      <div className="hub-grid">
        {GAME_REGISTRY.map((game) => {
          const top = topScores[game.slug];
          return (
            <article key={game.slug} className="game-card">
              <div className="game-card-head">
                <span className={tagClass(game.slug)}>{game.category}</span>
                <span className="mono controls-note">MAX {game.maxScore.toLocaleString()}</span>
              </div>

              <div>
                <h3 className="game-card-title">{game.title}</h3>
                <p className="game-card-desc">{game.subtitle}</p>
              </div>

              <div className="game-card-meta">
                <span>
                  Top:{' '}
                  <strong className="game-card-score">
                    {top ? `${top.score.toLocaleString()} (${top.player_handle})` : 'No run yet'}
                  </strong>
                </span>
                <button
                  type="button"
                  className="arcade-btn arcade-btn-primary"
                  onClick={() => onSelect(game.slug)}
                >
                  <span>Play</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <div className="studio-callout-row">
        <div className="studio-callout">
          <div>
            <h3>Agent Swarm Orchestrator</h3>
            <p>
              Break a game idea into Map, Gameplay, Visuals, and QA lanes using Swarm, Zerg, or
              Megacook presets.
            </p>
          </div>
          <button
            type="button"
            className="arcade-btn"
            onClick={() => onSelect('swarm')}
          >
            <Workflow size={15} aria-hidden="true" />
            <span>Open Board</span>
          </button>
        </div>

        <div className="studio-callout">
          <div>
            <h3>Prompt Translator</h3>
            <p>
              Convert casual direction into precise engineering briefs with coyote time, hitstop,
              AABB, and GI terminology.
            </p>
          </div>
          <button
            type="button"
            className="arcade-btn"
            onClick={() => onSelect('translator')}
          >
            <Terminal size={15} aria-hidden="true" />
            <span>Translate</span>
          </button>
        </div>
      </div>
    </section>
  );
}
