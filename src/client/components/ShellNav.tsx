import {
  Crosshair,
  Gauge,
  LayoutGrid,
  MonitorCheck,
  Shield,
  Terminal,
  Workflow,
  CircleDot,
} from 'lucide-react';
import type { GameSlug } from '../../shared/types.ts';
import { GAME_REGISTRY } from '../games/registry.ts';

export type AppView = 'hub' | 'swarm' | 'translator' | GameSlug;

interface ShellNavProps {
  activeView: AppView;
  onSelect: (view: AppView) => void;
  dbStatus: 'ok' | 'degraded' | 'loading';
}

function gameIcon(slug: GameSlug) {
  switch (slug) {
    case 'western-rob-run':
      return <Crosshair size={16} aria-hidden="true" />;
    case 'pong-master':
      return <CircleDot size={16} aria-hidden="true" />;
    case 'hank-cctv':
      return <MonitorCheck size={16} aria-hidden="true" />;
    case 'asmon-td':
      return <Shield size={16} aria-hidden="true" />;
    case 'ridge-rush':
      return <Gauge size={16} aria-hidden="true" />;
  }
}

export function ShellNav({ activeView, onSelect, dbStatus }: ShellNavProps) {
  const statusLabel =
    dbStatus === 'ok' ? 'D1 Online' : dbStatus === 'loading' ? 'Connecting' : 'D1 Degraded';
  const dotClass =
    dbStatus === 'ok'
      ? 'status-dot'
      : dbStatus === 'loading'
        ? 'status-dot status-dot-warn'
        : 'status-dot status-dot-err';

  return (
    <>
      <aside className="shell-rail" aria-label="Primary navigation">
        <div className="brand-mark">
          <span className="brand-kicker">XQC AI Build Lab</span>
          <h1 className="brand-title">Arcade &amp; Swarm</h1>
        </div>

        <nav className="rail-group" aria-label="Overview">
          <div className="rail-section-label">Launcher</div>
          <button
            type="button"
            className={`nav-item ${activeView === 'hub' ? 'nav-item-active' : ''}`}
            onClick={() => onSelect('hub')}
          >
            <LayoutGrid size={16} aria-hidden="true" />
            <span>Arcade Hub</span>
            <span className="nav-item-key">H</span>
          </button>
        </nav>

        <nav className="rail-group" aria-label="Games">
          <div className="rail-section-label">Playable Suite</div>
          {GAME_REGISTRY.map((g, idx) => (
            <button
              key={g.slug}
              type="button"
              className={`nav-item ${activeView === g.slug ? 'nav-item-active' : ''}`}
              onClick={() => onSelect(g.slug)}
            >
              {gameIcon(g.slug)}
              <span>{g.title}</span>
              <span className="nav-item-key">{idx + 1}</span>
            </button>
          ))}
        </nav>

        <nav className="rail-group" aria-label="Studio">
          <div className="rail-section-label">Workflow Studio</div>
          <button
            type="button"
            className={`nav-item ${activeView === 'swarm' ? 'nav-item-active' : ''}`}
            onClick={() => onSelect('swarm')}
          >
            <Workflow size={16} aria-hidden="true" />
            <span>Swarm Board</span>
            <span className="nav-item-key">S</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeView === 'translator' ? 'nav-item-active' : ''}`}
            onClick={() => onSelect('translator')}
          >
            <Terminal size={16} aria-hidden="true" />
            <span>Prompt Translator</span>
            <span className="nav-item-key">T</span>
          </button>
        </nav>

        <div className="rail-footer">
          <div className="status-dot-row">
            <span className={dotClass} aria-hidden="true" />
            <span>{statusLabel}</span>
          </div>
          <span>60fps Canvas · Local Vision</span>
          <span>Zero External Assets</span>
        </div>
      </aside>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-nav-btn ${activeView === 'hub' ? 'mobile-nav-btn-active' : ''}`}
          onClick={() => onSelect('hub')}
        >
          <LayoutGrid size={18} aria-hidden="true" />
          <span>Arcade</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${
            activeView !== 'hub' && activeView !== 'swarm' && activeView !== 'translator'
              ? 'mobile-nav-btn-active'
              : ''
          }`}
          onClick={() => onSelect('western-rob-run')}
        >
          <Crosshair size={18} aria-hidden="true" />
          <span>Play</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeView === 'swarm' ? 'mobile-nav-btn-active' : ''}`}
          onClick={() => onSelect('swarm')}
        >
          <Workflow size={18} aria-hidden="true" />
          <span>Swarm</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeView === 'translator' ? 'mobile-nav-btn-active' : ''}`}
          onClick={() => onSelect('translator')}
        >
          <Terminal size={18} aria-hidden="true" />
          <span>Prompt</span>
        </button>
      </nav>
    </>
  );
}
