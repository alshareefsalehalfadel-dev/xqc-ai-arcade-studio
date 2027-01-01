import { useEffect, useRef, useState } from 'react';
import type { MatchedTerm, PromptTranslationRecord } from '../../shared/types.ts';

export interface PromptTranslatorProps {
  history: PromptTranslationRecord[];
  loading: boolean;
  error: string | null;
  onTranslate: (
    rawInput: string,
  ) => Promise<{
    translation: PromptTranslationRecord;
    matchedTerms: MatchedTerm[];
    engine: string;
  } | null>;
}

const EXAMPLE_CHIPS: ReadonlyArray<{ label: string; prompt: string }> = [
  {
    label: 'Lighting + Forgiving Jump',
    prompt: 'Make the lighting look real and make the jump feel forgiving with an early jump trigger.',
  },
  {
    label: 'Drift Boost + Ghost Replay',
    prompt: 'Add snappy drifting with turn boost, race against best run ghost replay, and instant restart.',
  },
  {
    label: 'Creepy CCTV + Anti-Cheat',
    prompt: 'Give it a creepy office CCTV vibe, smooth 60fps across monitors, and stop score cheaters.',
  },
];

export function PromptTranslator({
  history,
  loading,
  error,
  onTranslate,
}: PromptTranslatorProps) {
  const [rawInput, setRawInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activeRecord, setActiveRecord] = useState<PromptTranslationRecord | null>(
    () => history[0] ?? null,
  );
  const [matchedTerms, setMatchedTerms] = useState<MatchedTerm[]>([]);
  const [engineLabel, setEngineLabel] = useState<string>('local-lexicon');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!activeRecord && history.length > 0) {
      setActiveRecord(history[0] ?? null);
    }
  }, [activeRecord, history]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const clean = rawInput.trim();
    if (clean.length < 3 || clean.length > 1200) {
      setLocalError('Enter between 3 and 1200 characters describing the game feel you want.');
      return;
    }

    setLocalError(null);
    setSubmitting(true);
    try {
      const result = await onTranslate(clean);
      if (result) {
        setActiveRecord(result.translation);
        setMatchedTerms(result.matchedTerms);
        setEngineLabel(result.engine);
        setRawInput('');
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Translation request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!activeRecord) return;
    try {
      await navigator.clipboard.writeText(activeRecord.translated_spec);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      setLocalError('Clipboard access unavailable. Select the specification text to copy manually.');
    }
  };

  const handlePickHistory = (record: PromptTranslationRecord) => {
    setActiveRecord(record);
    setMatchedTerms([]);
    setEngineLabel('d1-history');
    setCopied(false);
  };

  const displayedError = localError ?? error;

  return (
    <div className="translator-layout">
      <div className="studio-panel">
        <form className="studio-form" onSubmit={handleSubmit}>
          <div className="field-label">
            <span>Quick Examples</span>
            <div className="translator-examples">
              {EXAMPLE_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className="example-chip"
                  onClick={() => setRawInput(chip.prompt)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          <label className="field-label">
            <span>Casual Description</span>
            <textarea
              className="text-area"
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              placeholder="Describe the vibe or mechanic in plain language (e.g. punchy hits, drifting, fair hitboxes)..."
              maxLength={1200}
              required
            />
          </label>

          <div className="status-select-row">
            <span className="controls-note">
              Converts casual playtest language into structured engineering requirements.
            </span>
            <button
              type="submit"
              className="arcade-btn arcade-btn-primary"
              disabled={loading || submitting}
            >
              {submitting ? 'Translating...' : 'Translate to Spec'}
            </button>
          </div>
        </form>

        {displayedError ? <div className="studio-error">{displayedError}</div> : null}

        {activeRecord ? (
          <>
            <section className="spec-output" aria-label="Translated engineering specification">
              <header className="spec-header">
                <div className="game-hud-row">
                  <strong className="mono">Engineering Spec Brief</strong>
                  <span className="tag-pill">{engineLabel}</span>
                </div>
                <button
                  type="button"
                  className="arcade-btn arcade-btn-sage"
                  onClick={handleCopy}
                >
                  {copied ? 'Copied' : 'Copy Spec'}
                </button>
              </header>
              <pre>{activeRecord.translated_spec}</pre>
            </section>

            {activeRecord.tags.length > 0 ? (
              <div className="tag-row" aria-label="Specification tags">
                {activeRecord.tags.map((tag) => (
                  <span key={tag} className="tag-pill">
                    {tag}
                  </span>
                ))}
              </div>
            ) : null}

            {matchedTerms.length > 0 ? (
              <div className="term-list" aria-label="Matched technical terms">
                {matchedTerms.map((term) => (
                  <article key={`${term.tag}-${term.casual}`} className="term-card">
                    <span className="controls-note mono">{term.casual} →</span>
                    <strong>{term.technical}</strong>
                    <span className="controls-note">{term.explanation}</span>
                  </article>
                ))}
              </div>
            ) : null}
          </>
        ) : (
          <div className="empty-state">
            Submit a casual prompt or click a quick example to generate an engineering brief.
          </div>
        )}
      </div>

      <aside className="studio-panel" aria-label="Translation history">
        <div className="spec-header">
          <strong className="mono">Saved History ({history.length})</strong>
          <span className="controls-note">D1 persisted</span>
        </div>

        {history.length === 0 ? (
          <div className="empty-state">
            {loading ? 'Loading history...' : 'No saved translations yet.'}
          </div>
        ) : (
          <div className="history-list">
            {history.map((record) => (
              <button
                key={record.id}
                type="button"
                className={`history-item ${
                  activeRecord?.id === record.id ? 'session-pill-active' : ''
                }`}
                onClick={() => handlePickHistory(record)}
              >
                <span>{record.raw_input}</span>
                {record.tags.length > 0 ? (
                  <div className="tag-row">
                    {record.tags.slice(0, 5).map((tag) => (
                      <span key={tag} className="tag-pill">
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}
              </button>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}
