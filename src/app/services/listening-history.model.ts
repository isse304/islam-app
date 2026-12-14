export type ListeningKind = 'verse' | 'range' | 'surah';

/** once: a single pass · count: N passes · hours: loop for a duration · nonstop: loop until stopped */
export type ListeningMode = 'once' | 'count' | 'hours' | 'nonstop';

/**
 * completed: reached the end, the time limit or the repeat count
 * stopped:   the listener pressed stop or started something else
 * left:      the page was closed or navigated away (a resume point is kept)
 * A play with no reason was cut off without warning, e.g. the browser was killed.
 */
export type ListeningEndReason = 'completed' | 'stopped' | 'left';

export interface ListeningPlay {
  startedAt: number;
  listenedMs: number;
  /** Last ayah heard, and when that was recorded. */
  lastVerse?: number | null;
  lastAt?: number;
  endedAt?: number;
  endReason?: ListeningEndReason;
}

export interface ListeningSequence {
  id: string;
  surah: number;
  surahEnglish: string;
  surahArabic: string;
  reciterId: number;
  reciterName: string;
  kind: ListeningKind;
  startVerse: number | null;
  endVerse: number | null;
  mode: ListeningMode;
  hours: number | null;
  repeatCount: number | null;
  /** Newest first. */
  plays: ListeningPlay[];
  updatedAt?: number;
}

export type ListeningSequenceInput = Omit<ListeningSequence, 'id' | 'plays' | 'updatedAt'>;

export interface ActiveListeningPlay {
  sequenceId: string;
  startedAt: number;
}

/** Everything needed to pick a recitation back up at the exact spot it stopped. */
export interface ListeningResumePoint {
  sequenceId: string;
  playStartedAt: number;
  sequence: ListeningSequenceInput;
  audioUrl: string | null;
  /** Ayah that was playing. Null when it is not known (whole-surah audio without timings). */
  verse: number | null;
  /** Offset inside the audio file that was playing. */
  positionSec: number;
  passesDone: number;
  /** Listening time still owed in "hours" mode. */
  remainingMs: number | null;
  savedAt: number;
}

export const MAX_SEQUENCES = 60;
export const MAX_PLAYS_PER_SEQUENCE = 200;
const PLAYING_NOW_WINDOW_MS = 2 * 60 * 1000;

export function sequenceSignature(item: ListeningSequenceInput): string {
  return [
    item.surah,
    item.kind,
    item.startVerse ?? '',
    item.endVerse ?? '',
    item.reciterId,
    item.mode,
    item.mode === 'hours' ? item.hours ?? '' : '',
    item.mode === 'count' ? item.repeatCount ?? '' : '',
  ].join('|');
}

export function lastPlayedAt(sequence: ListeningSequence): number {
  return sequence.plays[0]?.startedAt ?? 0;
}

export function totalListenedMs(sequence: ListeningSequence): number {
  return sequence.plays.reduce((sum, play) => sum + (play.listenedMs || 0), 0);
}

export function sortSequences(sequences: ListeningSequence[]): ListeningSequence[] {
  return [...sequences].sort((a, b) => lastPlayedAt(b) - lastPlayedAt(a)).slice(0, MAX_SEQUENCES);
}

export function isValidSequence(item: unknown): item is ListeningSequence {
  const seq = item as ListeningSequence;
  return !!seq && typeof seq.id === 'string' && typeof seq.surah === 'number' && Array.isArray(seq.plays);
}

/** Combines two copies of the same play recorded on different devices. */
export function mergePlay(a: ListeningPlay, b: ListeningPlay): ListeningPlay {
  const newer = (b.lastAt ?? 0) > (a.lastAt ?? 0) ? b : a;
  const merged: ListeningPlay = {
    startedAt: a.startedAt,
    listenedMs: Math.max(a.listenedMs || 0, b.listenedMs || 0),
  };
  if (newer.lastVerse != null) merged.lastVerse = newer.lastVerse;
  else if (a.lastVerse != null || b.lastVerse != null) merged.lastVerse = a.lastVerse ?? b.lastVerse;
  if (newer.lastAt != null) merged.lastAt = newer.lastAt;

  const ended = [a, b]
    .filter((play) => play.endedAt != null)
    .sort((x, y) => (y.endedAt ?? 0) - (x.endedAt ?? 0))[0];
  // A play that was resumed after it ended has newer progress than its recorded end.
  const resumedSince = !!ended && (merged.lastAt ?? 0) > (ended.endedAt ?? 0) && newer.endedAt == null;
  if (ended && !resumedSince) {
    merged.endedAt = ended.endedAt;
    if (ended.endReason) merged.endReason = ended.endReason;
  }
  return merged;
}

/** Combines two copies of the same sequence so that no play from either device is lost. */
export function mergeSequence(a: ListeningSequence, b: ListeningSequence): ListeningSequence {
  const base = (b.updatedAt ?? 0) > (a.updatedAt ?? 0) ? b : a;
  const plays = new Map<number, ListeningPlay>();
  for (const play of [...a.plays, ...b.plays]) {
    if (!play || typeof play.startedAt !== 'number') continue;
    const existing = plays.get(play.startedAt);
    plays.set(play.startedAt, existing ? mergePlay(existing, play) : { ...play });
  }
  return {
    ...base,
    plays: [...plays.values()].sort((x, y) => y.startedAt - x.startedAt).slice(0, MAX_PLAYS_PER_SEQUENCE),
    updatedAt: Math.max(a.updatedAt ?? 0, b.updatedAt ?? 0),
  };
}

export function sameSequence(a: ListeningSequence, b: ListeningSequence): boolean {
  return JSON.stringify(normalizeSequence(a)) === JSON.stringify(normalizeSequence(b));
}

function normalizeSequence(sequence: ListeningSequence): unknown {
  return {
    id: sequence.id,
    reciterName: sequence.reciterName,
    surahEnglish: sequence.surahEnglish,
    plays: sequence.plays.map((play) => [
      play.startedAt,
      play.listenedMs || 0,
      play.lastVerse ?? null,
      play.lastAt ?? null,
      play.endedAt ?? null,
      play.endReason ?? null,
    ]),
  };
}

export function versesLabel(sequence: Pick<ListeningSequence, 'kind' | 'startVerse' | 'endVerse'>): string {
  if (sequence.kind === 'surah') return 'whole surah';
  if (sequence.kind === 'verse' || sequence.startVerse === sequence.endVerse) {
    return `ayah ${sequence.startVerse}`;
  }
  return `ayahs ${sequence.startVerse}–${sequence.endVerse}`;
}

export function modeLabel(sequence: Pick<ListeningSequence, 'mode' | 'hours' | 'repeatCount'>): string {
  switch (sequence.mode) {
    case 'count':
      return `${sequence.repeatCount ?? 1}× each time`;
    case 'hours':
      return `for ${formatHours(sequence.hours ?? 0)}`;
    case 'nonstop':
      return 'nonstop';
    default:
      return 'once';
  }
}

export function isPlayingNow(play: ListeningPlay, now = Date.now()): boolean {
  return !play.endReason && play.lastAt != null && now - play.lastAt < PLAYING_NOW_WINDOW_MS;
}

/** When the play stopped, or when it was last known to be playing. */
export function playEndTime(play: ListeningPlay): number | null {
  return play.endedAt ?? play.lastAt ?? null;
}

/** How a play ended and the last ayah heard. Empty for plays recorded before this was tracked. */
export function playStatus(play: ListeningPlay, now = Date.now()): string {
  if (playEndTime(play) == null) return '';
  const ayah = play.lastVerse ? `ayah ${play.lastVerse}` : '';
  if (isPlayingNow(play, now)) return ayah ? `Playing now · ${ayah}` : 'Playing now';
  const how =
    play.endReason === 'completed' ? 'Finished'
    : play.endReason === 'stopped' ? 'Stopped by you'
    : play.endReason === 'left' ? 'Stopped when the page closed'
    : 'Cut off';
  return ayah ? `${how} at ${ayah}` : how;
}

export function formatHours(hours: number): string {
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h && m) return `${h} h ${m} min`;
  if (h) return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  return `${m} min`;
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h) return `${h}h ${m}m ${s}s`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}
