import type {
  GameSlug,
  GhostPoint,
  GhostRun,
  LeaderboardEntry,
  MatchedTerm,
  PromptTranslationRecord,
  SwarmLane,
  SwarmPreset,
  SwarmSession,
  SwarmStatus,
  TrackId,
} from '../shared/types.ts';

async function readJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data;
}

export async function fetchHealth(): Promise<{ status: string; db: string }> {
  const res = await fetch('/health');
  return readJson(res);
}

export async function fetchAllTopScores(): Promise<Record<GameSlug, LeaderboardEntry | null>> {
  const res = await fetch('/api/leaderboard?game=all');
  const data = await readJson<{ topByGame: Record<GameSlug, LeaderboardEntry | null> }>(res);
  return data.topByGame;
}

export async function fetchLeaderboard(game: GameSlug): Promise<LeaderboardEntry[]> {
  const res = await fetch(`/api/leaderboard?game=${encodeURIComponent(game)}`);
  const data = await readJson<{ entries: LeaderboardEntry[] }>(res);
  return data.entries;
}

export async function submitLeaderboardScore(input: {
  game_slug: GameSlug;
  player_handle: string;
  score: number;
  metadata: Record<string, unknown>;
}): Promise<LeaderboardEntry> {
  const res = await fetch('/api/leaderboard', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ entry: LeaderboardEntry }>(res);
  return data.entry;
}

export async function fetchGhosts(trackId: TrackId): Promise<GhostRun[]> {
  const res = await fetch(`/api/ghosts?track_id=${encodeURIComponent(trackId)}`);
  const data = await readJson<{ ghosts: GhostRun[] }>(res);
  return data.ghosts;
}

export async function submitGhostRun(input: {
  track_id: TrackId;
  player_handle: string;
  lap_ms: number;
  path: GhostPoint[];
}): Promise<GhostRun> {
  const res = await fetch('/api/ghosts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ ghost: GhostRun }>(res);
  return data.ghost;
}

export async function fetchSwarms(): Promise<SwarmSession[]> {
  const res = await fetch('/api/swarms');
  const data = await readJson<{ sessions: SwarmSession[] }>(res);
  return data.sessions;
}

export async function createSwarmSession(input: {
  title: string;
  preset: SwarmPreset;
  idea: string;
}): Promise<SwarmSession> {
  const res = await fetch('/api/swarms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ session: SwarmSession }>(res);
  return data.session;
}

export async function updateSwarmSession(
  id: string,
  patch: { status?: SwarmStatus; lanes?: SwarmLane[] },
): Promise<SwarmSession> {
  const res = await fetch(`/api/swarms/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await readJson<{ session: SwarmSession }>(res);
  return data.session;
}

export async function fetchTranslations(): Promise<PromptTranslationRecord[]> {
  const res = await fetch('/api/translations');
  const data = await readJson<{ translations: PromptTranslationRecord[] }>(res);
  return data.translations;
}

export async function createTranslation(rawInput: string): Promise<{
  translation: PromptTranslationRecord;
  matchedTerms: MatchedTerm[];
  engine: string;
}> {
  const res = await fetch('/api/translations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw_input: rawInput }),
  });
  return readJson(res);
}
