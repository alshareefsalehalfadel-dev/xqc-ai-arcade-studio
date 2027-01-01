import { useEffect, useMemo, useState } from 'react';
import type {
  SwarmLane,
  SwarmPreset,
  SwarmSession,
  SwarmStatus,
  SwarmTaskStatus,
} from '../../shared/types.ts';

export interface SwarmBoardProps {
  sessions: SwarmSession[];
  loading: boolean;
  error: string | null;
  onCreate: (input: { title: string; preset: SwarmPreset; idea: string }) => Promise<void>;
  onUpdate: (
    id: string,
    patch: { status?: SwarmStatus; lanes?: SwarmLane[] },
  ) => Promise<void>;
}

const PRESET_OPTIONS: ReadonlyArray<{
  value: SwarmPreset;
  label: string;
  desc: string;
}> = [
  { value: 'swarm', label: 'Swarm', desc: 'Balanced 4-lane execution' },
  { value: 'zerg', label: 'Zerg', desc: 'Rapid prototype velocity (0.65x)' },
  { value: 'megacook', label: 'Megacook', desc: 'Deep polish + extra QA tasks' },
];

const STATUS_OPTIONS: ReadonlyArray<{ value: SwarmStatus; label: string }> = [
  { value: 'running', label: 'Running' },
  { value: 'completed', label: 'Completed' },
  { value: 'archived', label: 'Archived' },
];

function cycleTaskStatus(current: SwarmTaskStatus): SwarmTaskStatus {
  if (current === 'todo') return 'active';
  if (current === 'active') return 'done';
  return 'todo';
}

export function SwarmBoard({
  sessions,
  loading,
  error,
  onCreate,
  onUpdate,
}: SwarmBoardProps) {
  const [title, setTitle] = useState('');
  const [preset, setPreset] = useState<SwarmPreset>('swarm');
  const [idea, setIdea] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(() => sessions[0]?.id ?? null);
  const [mutating, setMutating] = useState(false);

  useEffect(() => {
    if (sessions.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !sessions.some((s) => s.id === selectedId)) {
      setSelectedId(sessions[0]?.id ?? null);
    }
  }, [selectedId, sessions]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === selectedId) ?? sessions[0] ?? null,
    [selectedId, sessions],
  );

  const metrics = useMemo(() => {
    if (!activeSession) return { done: 0, total: 0, minutes: 0 };
    let done = 0;
    let total = 0;
    let minutes = 0;
    for (const lane of activeSession.lanes) {
      for (const task of lane.tasks) {
        total += 1;
        minutes += task.estimateMin;
        if (task.status === 'done') done += 1;
      }
    }
    return { done, total, minutes };
  }, [activeSession]);

  const handleDispatch = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanIdea = idea.trim();

    if (cleanTitle.length < 3 || cleanTitle.length > 120) {
      setLocalError('Session title must be between 3 and 120 characters.');
      return;
    }
    if (cleanIdea.length < 5 || cleanIdea.length > 800) {
      setLocalError('Game idea brief must be between 5 and 800 characters.');
      return;
    }

    setLocalError(null);
    setSubmitting(true);
    try {
      await onCreate({ title: cleanTitle, preset, idea: cleanIdea });
      setTitle('');
      setIdea('');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not dispatch swarm session.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTaskToggle = async (laneKey: SwarmLane['key'], taskId: string) => {
    if (!activeSession || mutating) return;
    const updatedLanes: SwarmLane[] = activeSession.lanes.map((lane) => {
      if (lane.key !== laneKey) return lane;
      return {
        ...lane,
        tasks: lane.tasks.map((task) => {
          if (task.id !== taskId) return task;
          return { ...task, status: cycleTaskStatus(task.status) };
        }),
      };
    });

    setMutating(true);
    setLocalError(null);
    try {
      await onUpdate(activeSession.id, { lanes: updatedLanes });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to persist task status.');
    } finally {
      setMutating(false);
    }
  };

  const handleSessionStatusChange = async (status: SwarmStatus) => {
    if (!activeSession || activeSession.status === status || mutating) return;
    setMutating(true);
    setLocalError(null);
    try {
      await onUpdate(activeSession.id, { status });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to update session status.');
    } finally {
      setMutating(false);
    }
  };

  const displayedError = localError ?? error;

  return (
    <div className="studio-panel">
      <form className="studio-form" onSubmit={handleDispatch}>
        <div className="studio-grid">
          <label className="field-label">
            <span>Session Title</span>
            <input
              type="text"
              className="text-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Ridge Rush Night Drift Pass"
              maxLength={120}
              required
            />
          </label>

          <div className="field-label">
            <span>Swarm Preset</span>
            <div className="preset-group" role="group" aria-label="Swarm execution preset">
              {PRESET_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`preset-btn ${preset === opt.value ? 'preset-btn-active' : ''}`}
                  onClick={() => setPreset(opt.value)}
                  title={opt.desc}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <label className="field-label">
          <span>Game Idea & Target Feel</span>
          <textarea
            className="text-area"
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="Describe core mechanic, controls, visual constraint, and win condition..."
            maxLength={800}
            required
          />
        </label>

        <div className="status-select-row">
          <span className="controls-note">
            {PRESET_OPTIONS.find((p) => p.value === preset)?.desc} · Persisted to D1 across 4
            parallel specialist lanes.
          </span>
          <button
            type="submit"
            className="arcade-btn arcade-btn-primary"
            disabled={loading || submitting}
          >
            {submitting ? 'Dispatching...' : 'Dispatch Swarm'}
          </button>
        </div>
      </form>

      {displayedError ? <div className="studio-error">{displayedError}</div> : null}

      {sessions.length > 0 ? (
        <div className="session-strip" role="tablist" aria-label="Swarm sessions">
          {sessions.map((session) => {
            const isActive = activeSession?.id === session.id;
            return (
              <button
                key={session.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`session-pill ${isActive ? 'session-pill-active' : ''}`}
                onClick={() => setSelectedId(session.id)}
              >
                <span className="mono">{session.preset.toUpperCase()}</span>
                <span>{session.title}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {!activeSession ? (
        <div className="empty-state">
          {loading
            ? 'Loading swarm sessions from D1...'
            : 'No swarm sessions yet. Dispatch a brief above to generate 4 specialist lanes.'}
        </div>
      ) : (
        <>
          <div className="status-select-row">
            <div className="game-hud-row">
              <span className="game-badge">{activeSession.preset.toUpperCase()}</span>
              <span className="game-badge">
                {metrics.done}/{metrics.total} DONE
              </span>
              <span className="game-badge">EST {metrics.minutes}M</span>
              <span className="controls-note">Click any task card to cycle todo → active → done.</span>
            </div>

            <div className="preset-group" role="group" aria-label="Session status">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`preset-btn ${
                    activeSession.status === opt.value ? 'preset-btn-active' : ''
                  }`}
                  onClick={() => handleSessionStatusChange(opt.value)}
                  disabled={mutating}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="lanes-grid">
            {activeSession.lanes.map((lane) => {
              const laneDone = lane.tasks.filter((t) => t.status === 'done').length;
              return (
                <section key={lane.key} className="lane-card" aria-label={lane.label}>
                  <header className="lane-head">
                    <h4>{lane.label}</h4>
                    <span>
                      {lane.agentRole} · {laneDone}/{lane.tasks.length} done
                    </span>
                  </header>

                  {lane.tasks.map((task) => {
                    const badgeClass =
                      task.status === 'done'
                        ? 'task-status-done'
                        : task.status === 'active'
                          ? 'task-status-active'
                          : 'task-status-todo';

                    return (
                      <button
                        key={task.id}
                        type="button"
                        className="task-item"
                        onClick={() => handleTaskToggle(lane.key, task.id)}
                        disabled={mutating}
                      >
                        <span className={`task-status-badge ${badgeClass}`}>{task.status}</span>
                        <span>{task.title}</span>
                        <span className="controls-note mono">
                          {task.owner} · {task.estimateMin}m
                        </span>
                      </button>
                    );
                  })}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
