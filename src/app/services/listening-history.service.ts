import { Injectable } from '@angular/core';

export type ListeningKind = 'verse' | 'range' | 'surah';

export interface ListeningSession {
  id: string;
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
  private readonly storageKey = 'quran_listening_history_v1';
  private readonly maxEntries = 40;

  list(): ListeningSession[] {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item) => item && typeof item.surah === 'number' && item.kind);
    } catch {
      return [];
    }
  }

  remember(entry: Omit<ListeningSession, 'id' | 'playedAt'>): ListeningSession {
    const session: ListeningSession = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      playedAt: Date.now(),
    };
    const signature = this.signature(session);
    const next = [
      session,
      ...this.list().filter((item) => this.signature(item) !== signature),
    ].slice(0, this.maxEntries);
    this.write(next);
    return session;
  }

  remove(id: string): void {
    this.write(this.list().filter((item) => item.id !== id));
  }

  clear(): void {
    try {
      localStorage.removeItem(this.storageKey);
    } catch {
      /* storage unavailable */
    }
  }

  private write(entries: ListeningSession[]): void {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(entries));
    } catch {
      /* storage unavailable */
    }
  }

  private signature(item: Pick<ListeningSession, 'surah' | 'kind' | 'startVerse' | 'endVerse' | 'reciterId' | 'hours' | 'repeat'>): string {
    return [
      item.surah,
      item.kind,
      item.startVerse ?? '',
      item.endVerse ?? '',
      item.reciterId,
      item.hours ?? '',
      item.repeat ? 1 : 0,
    ].join('|');
  }
}
