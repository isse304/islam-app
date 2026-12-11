import { Injectable } from '@angular/core';

export type ListeningKind = 'verse' | 'range' | 'surah';

/** once: a single pass · count: N passes · hours: loop for a duration · nonstop: loop until stopped */
export type ListeningMode = 'once' | 'count' | 'hours' | 'nonstop';

export interface ListeningPlay {
  startedAt: number;
  listenedMs: number;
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
}

export type ListeningSequenceInput = Omit<ListeningSequence, 'id' | 'plays'>;

export interface ActiveListeningPlay {
  sequenceId: string;
  startedAt: number;
}

interface LegacyListeningSession {
  playedAt: number;
  surah: number;
  surahEnglish: string;
  surahArabic: string;
  reciterId: number;
  reciterName: string;
  kind: ListeningKind;
  startVerse: number | null;
  endVerse: number | null;
  repeat: boolean;
  hours: number | null;
}

@Injectable({
  providedIn: 'root',
})
export class ListeningHistoryService {
  private readonly storageKey = 'quran_listening_history_v2';
  private readonly legacyKey = 'quran_listening_history_v1';
  private readonly maxSequences = 60;
  private readonly maxPlaysPerSequence = 200;

  list(): ListeningSequence[] {
    return this.read().sort((a, b) => this.lastPlayedAt(b) - this.lastPlayedAt(a));
  }

  find(id: string): ListeningSequence | undefined {
    return this.read().find((item) => item.id === id);
  }

  startPlay(input: ListeningSequenceInput): ActiveListeningPlay {
    const id = this.signature(input);
    const startedAt = Date.now();
    const all = this.read();
    const existing = all.find((item) => item.id === id);
    const play: ListeningPlay = { startedAt, listenedMs: 0 };
    const sequence: ListeningSequence = {
      ...input,
      id,
      plays: [play, ...(existing?.plays ?? [])].slice(0, this.maxPlaysPerSequence),
    };
    const next = [sequence, ...all.filter((item) => item.id !== id)]
      .sort((a, b) => this.lastPlayedAt(b) - this.lastPlayedAt(a))
      .slice(0, this.maxSequences);
    this.write(next);
    return { sequenceId: id, startedAt };
  }

  addListened(active: ActiveListeningPlay, ms: number): void {
    if (!(ms > 0)) return;
    const all = this.read();
    const play = all
      .find((item) => item.id === active.sequenceId)
      ?.plays.find((item) => item.startedAt === active.startedAt);
    if (!play) return;
    play.listenedMs += ms;
    this.write(all);
  }

  remove(id: string): void {
    this.write(this.read().filter((item) => item.id !== id));
  }

  clear(): void {
    try {
      localStorage.removeItem(this.storageKey);
      localStorage.removeItem(this.legacyKey);
    } catch {
      /* storage unavailable */
    }
  }

  lastPlayedAt(sequence: ListeningSequence): number {
    return sequence.plays[0]?.startedAt ?? 0;
  }

  totalListenedMs(sequence: ListeningSequence): number {
    return sequence.plays.reduce((sum, play) => sum + (play.listenedMs || 0), 0);
  }

  title(sequence: ListeningSequence): string {
    const name = sequence.surahEnglish || `Surah ${sequence.surah}`;
    return `${name} · ${this.versesLabel(sequence)}`;
  }

  versesLabel(sequence: ListeningSequence): string {
    if (sequence.kind === 'surah') return 'whole surah';
    if (sequence.kind === 'verse' || sequence.startVerse === sequence.endVerse) {
      return `ayah ${sequence.startVerse}`;
    }
    return `ayahs ${sequence.startVerse}–${sequence.endVerse}`;
  }

  modeLabel(sequence: Pick<ListeningSequence, 'mode' | 'hours' | 'repeatCount'>): string {
    switch (sequence.mode) {
      case 'count':
        return `${sequence.repeatCount ?? 1}× each time`;
      case 'hours':
        return `for ${ListeningHistoryService.formatHours(sequence.hours ?? 0)}`;
      case 'nonstop':
        return 'nonstop';
      default:
        return 'once';
    }
  }

  static formatHours(hours: number): string {
    const totalMinutes = Math.round(hours * 60);
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    if (h && m) return `${h} h ${m} min`;
    if (h) return `${h} ${h === 1 ? 'hour' : 'hours'}`;
    return `${m} min`;
  }

  static formatDuration(ms: number): string {
    const totalSeconds = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    if (h) return `${h}h ${m}m ${s}s`;
    if (m) return `${m}m ${s}s`;
    return `${s}s`;
  }

  private read(): ListeningSequence[] {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed)
          ? parsed.filter((item) => item && typeof item.surah === 'number' && Array.isArray(item.plays))
          : [];
      }
      return this.migrateLegacy();
    } catch {
      return [];
    }
  }

  private migrateLegacy(): ListeningSequence[] {
    const raw = localStorage.getItem(this.legacyKey);
    if (!raw) return [];
    const legacy: LegacyListeningSession[] = JSON.parse(raw);
    if (!Array.isArray(legacy)) return [];
    const byId = new Map<string, ListeningSequence>();
    for (const item of legacy) {
      if (!item || typeof item.surah !== 'number' || !item.kind) continue;
      const input: ListeningSequenceInput = {
        surah: item.surah,
        surahEnglish: item.surahEnglish,
        surahArabic: item.surahArabic,
        reciterId: item.reciterId,
        reciterName: item.reciterName,
        kind: item.kind,
        startVerse: item.startVerse,
        endVerse: item.endVerse,
        mode: item.hours != null ? 'hours' : item.repeat ? 'nonstop' : 'once',
        hours: item.hours,
        repeatCount: null,
      };
      const id = this.signature(input);
      const play: ListeningPlay = { startedAt: item.playedAt, listenedMs: 0 };
      const existing = byId.get(id);
      if (existing) existing.plays.push(play);
      else byId.set(id, { ...input, id, plays: [play] });
    }
    const migrated = [...byId.values()];
    migrated.forEach((item) => item.plays.sort((a, b) => b.startedAt - a.startedAt));
    this.write(migrated);
    localStorage.removeItem(this.legacyKey);
    return migrated;
  }

  private write(entries: ListeningSequence[]): void {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(entries));
    } catch {
      /* storage unavailable */
    }
  }

  private signature(item: ListeningSequenceInput): string {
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
}
