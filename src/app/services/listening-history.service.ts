import { Injectable, NgZone } from '@angular/core';
import { Auth, onAuthStateChanged } from '@angular/fire/auth';
import { Firestore, collection, deleteDoc, doc, onSnapshot, setDoc } from '@angular/fire/firestore';
import { BehaviorSubject, Subject } from 'rxjs';
import {
  ActiveListeningPlay,
  ListeningEndReason,
  ListeningKind,
  ListeningPlay,
  ListeningResumePoint,
  ListeningSequence,
  ListeningSequenceInput,
  MAX_PLAYS_PER_SEQUENCE,
  formatDuration,
  formatHours,
  isPlayingNow,
  isValidSequence,
  lastPlayedAt,
  mergeSequence,
  modeLabel,
  playEndTime,
  playStatus,
  sameSequence,
  sequenceSignature,
  sortSequences,
  totalListenedMs,
  versesLabel,
} from './listening-history.model';

export * from './listening-history.model';

/**
 * device:  not signed in, so history stays in this browser
 * syncing: signed in, changes are on their way to the account
 * synced:  this browser and the account match
 * error:   the account could not be reached; history is kept in this browser meanwhile
 */
export type ListeningSyncState = 'device' | 'syncing' | 'synced' | 'error';

interface SyncMeta {
  /** Account the history in this browser belongs to. Null until someone signs in. */
  uid: string | null;
  /** Sequences confirmed to exist in the account. */
  known: string[];
  /** Sequences changed here and not yet saved to the account. */
  dirty: string[];
  /** Sequences removed here and not yet removed from the account. */
  removed: string[];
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

/**
 * Listening history lives in localStorage so it works offline and without an account.
 * When someone is signed in it is also mirrored to `users/{uid}/listening_history` in
 * Firestore, which is what makes a recitation played on a phone show up on a desktop.
 */
@Injectable({
  providedIn: 'root',
})
export class ListeningHistoryService {
  private readonly storageKey = 'quran_listening_history_v2';
  private readonly legacyKey = 'quran_listening_history_v1';
  private readonly metaKey = 'quran_listening_sync_v1';
  private readonly resumeKey = 'quran_listening_resume_v1';
  /** Progress is saved locally every few seconds; the account copy is refreshed this often. */
  private readonly pushIntervalMs = 45000;

  private cache: ListeningSequence[] | null = null;
  private uid: string | null = null;
  private stopRemote: (() => void) | null = null;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPushAt = 0;

  private readonly changes = new Subject<void>();
  /** Emits whenever the stored history changes, including changes arriving from another device. */
  readonly changes$ = this.changes.asObservable();
  readonly syncState$ = new BehaviorSubject<ListeningSyncState>('device');

  static readonly formatHours = formatHours;
  static readonly formatDuration = formatDuration;

  constructor(
    private firestore: Firestore,
    private auth: Auth,
    private zone: NgZone,
  ) {
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (event) => {
        if (event.key !== this.storageKey) return;
        this.cache = null;
        this.zone.run(() => this.changes.next());
      });
    }
    try {
      onAuthStateChanged(this.auth, (user) => this.zone.run(() => this.onAccount(user?.uid ?? null)));
    } catch {
      /* without auth the history simply stays on this device */
    }
  }

  get syncState(): ListeningSyncState {
    return this.syncState$.value;
  }

  list(): ListeningSequence[] {
    return sortSequences(this.read());
  }

  find(id: string): ListeningSequence | undefined {
    return this.read().find((item) => item.id === id);
  }

  startPlay(input: ListeningSequenceInput): ActiveListeningPlay {
    const id = sequenceSignature(input);
    const startedAt = Date.now();
    const all = this.read();
    const existing = all.find((item) => item.id === id);
    const play: ListeningPlay = { startedAt, listenedMs: 0, lastAt: startedAt };
    const sequence: ListeningSequence = {
      ...input,
      id,
      plays: [play, ...(existing?.plays ?? [])].slice(0, MAX_PLAYS_PER_SEQUENCE),
      updatedAt: startedAt,
    };
    this.write(sortSequences([sequence, ...all.filter((item) => item.id !== id)]));
    this.markDirty(id, true);
    return { sequenceId: id, startedAt };
  }

  /** Reopens an earlier play so that resumed listening adds to it instead of starting a new entry. */
  continuePlay(point: Pick<ListeningResumePoint, 'sequenceId' | 'playStartedAt'>): ActiveListeningPlay | null {
    const all = this.read();
    const sequence = all.find((item) => item.id === point.sequenceId);
    const play = sequence?.plays.find((item) => item.startedAt === point.playStartedAt);
    if (!sequence || !play) return null;
    delete play.endedAt;
    delete play.endReason;
    play.lastAt = Date.now();
    sequence.updatedAt = play.lastAt;
    this.write(all);
    this.markDirty(sequence.id, true);
    return { sequenceId: sequence.id, startedAt: play.startedAt };
  }

  /** Records progress on a play: extra listened time, the last ayah heard, and how it ended. */
  updatePlay(
    active: ActiveListeningPlay,
    patch: { addMs?: number; lastVerse?: number | null; endReason?: ListeningEndReason },
  ): void {
    const all = this.read();
    const sequence = all.find((item) => item.id === active.sequenceId);
    const play = sequence?.plays.find((item) => item.startedAt === active.startedAt);
    if (!sequence || !play) return;
    const now = Date.now();
    if (patch.addMs && patch.addMs > 0) play.listenedMs = (play.listenedMs || 0) + Math.round(patch.addMs);
    if (patch.lastVerse != null) play.lastVerse = patch.lastVerse;
    play.lastAt = now;
    if (patch.endReason) {
      play.endedAt = now;
      play.endReason = patch.endReason;
    }
    sequence.updatedAt = now;
    this.write(all);
    this.markDirty(sequence.id, !!patch.endReason);
  }

  remove(id: string): void {
    this.write(this.read().filter((item) => item.id !== id));
    const meta = this.readMeta();
    if (meta.known.includes(id) && !meta.removed.includes(id)) meta.removed.push(id);
    meta.known = meta.known.filter((item) => item !== id);
    meta.dirty = meta.dirty.filter((item) => item !== id);
    this.writeMeta(meta);
    if (this.getResumePoint()?.sequenceId === id) this.clearResumePoint();
    this.pushPending();
  }

  clear(): void {
    const meta = this.readMeta();
    meta.removed = [...new Set([...meta.removed, ...meta.known])];
    meta.known = [];
    meta.dirty = [];
    this.writeMeta(meta);
    try {
      localStorage.removeItem(this.legacyKey);
    } catch {
      /* storage unavailable */
    }
    this.write([]);
    this.clearResumePoint();
    this.pushPending();
  }

  /** Sends anything not yet saved to the account. Safe to call often. */
  flush(): void {
    this.pushPending();
  }

  getResumePoint(): ListeningResumePoint | null {
    try {
      const raw = localStorage.getItem(this.resumeKey);
      if (!raw) return null;
      const point = JSON.parse(raw) as ListeningResumePoint;
      return point && point.sequence && typeof point.sequence.surah === 'number' ? point : null;
    } catch {
      return null;
    }
  }

  saveResumePoint(point: ListeningResumePoint): void {
    try {
      localStorage.setItem(this.resumeKey, JSON.stringify(point));
    } catch {
      /* storage unavailable */
    }
  }

  clearResumePoint(): void {
    try {
      localStorage.removeItem(this.resumeKey);
    } catch {
      /* storage unavailable */
    }
  }

  lastPlayedAt(sequence: ListeningSequence): number {
    return lastPlayedAt(sequence);
  }

  totalListenedMs(sequence: ListeningSequence): number {
    return totalListenedMs(sequence);
  }

  title(sequence: Pick<ListeningSequence, 'surah' | 'surahEnglish' | 'kind' | 'startVerse' | 'endVerse'>): string {
    const name = sequence.surahEnglish || `Surah ${sequence.surah}`;
    return `${name} · ${versesLabel(sequence)}`;
  }

  versesLabel(sequence: Pick<ListeningSequence, 'kind' | 'startVerse' | 'endVerse'>): string {
    return versesLabel(sequence);
  }

  modeLabel(sequence: Pick<ListeningSequence, 'mode' | 'hours' | 'repeatCount'>): string {
    return modeLabel(sequence);
  }

  playStatus(play: ListeningPlay): string {
    return playStatus(play);
  }

  playEndTime(play: ListeningPlay): number | null {
    return playEndTime(play);
  }

  isPlayingNow(play: ListeningPlay): boolean {
    return isPlayingNow(play);
  }

  // ── Account sync ──────────────────────────────────────────────────────────

  private onAccount(uid: string | null): void {
    this.stopRemote?.();
    this.stopRemote = null;
    this.uid = uid;
    if (!uid) {
      this.syncState$.next('device');
      return;
    }

    const meta = this.readMeta();
    if (meta.uid && meta.uid !== uid) {
      // Another account used this browser. Its history is already in that account.
      this.write([]);
      this.clearResumePoint();
      this.writeMeta({ uid, known: [], dirty: [], removed: [] });
    } else if (!meta.uid) {
      // History recorded before signing in joins the account.
      this.writeMeta({ uid, known: [], dirty: this.read().map((item) => item.id), removed: [] });
    }

    this.syncState$.next('syncing');
    try {
      this.stopRemote = onSnapshot(
        collection(this.firestore, `users/${uid}/listening_history`),
        (snapshot) => {
          const remote: ListeningSequence[] = [];
          snapshot.forEach((item) => {
            const data = item.data();
            if (isValidSequence(data)) remote.push(data);
          });
          this.zone.run(() => this.onRemote(uid, remote, !snapshot.metadata.fromCache));
        },
        (error) => {
          console.warn('[ListeningHistory] Could not read history from the account:', error);
          this.zone.run(() => this.syncState$.next('error'));
        },
      );
    } catch (error) {
      console.warn('[ListeningHistory] Could not start account sync:', error);
      this.syncState$.next('error');
    }
  }

  private onRemote(uid: string, remote: ListeningSequence[], fromServer: boolean): void {
    if (uid !== this.uid) return;
    const meta = this.readMeta();
    const local = new Map(this.read().map((item) => [item.id, item]));
    const known = new Set(meta.known);
    const dirty = new Set(meta.dirty);
    const removed = new Set(meta.removed);
    const next: ListeningSequence[] = [];
    const seen = new Set<string>();

    for (const theirs of remote) {
      if (removed.has(theirs.id)) continue;
      seen.add(theirs.id);
      known.add(theirs.id);
      const mine = local.get(theirs.id);
      if (!mine) {
        next.push(theirs);
        continue;
      }
      const merged = mergeSequence(mine, theirs);
      next.push(merged);
      if (sameSequence(merged, theirs)) dirty.delete(theirs.id);
      else dirty.add(theirs.id);
    }

    for (const mine of local.values()) {
      if (seen.has(mine.id)) continue;
      const removedElsewhere = fromServer && known.has(mine.id) && !dirty.has(mine.id);
      if (removedElsewhere) {
        known.delete(mine.id);
        continue;
      }
      next.push(mine);
      dirty.add(mine.id);
    }

    this.writeMeta({ uid, known: [...known], dirty: [...dirty], removed: [...removed] });
    this.write(sortSequences(next));
    if (dirty.size || removed.size) this.pushPending();
    else if (fromServer) this.syncState$.next('synced');
  }

  private markDirty(id: string, pushNow: boolean): void {
    const meta = this.readMeta();
    if (!meta.dirty.includes(id)) {
      meta.dirty.push(id);
      this.writeMeta(meta);
    }
    if (!this.uid) return;
    if (pushNow || Date.now() - this.lastPushAt >= this.pushIntervalMs) {
      this.pushPending();
    } else if (this.pushTimer == null) {
      // A locked phone can hold timers back; the check above still runs on the next progress save.
      this.pushTimer = setTimeout(() => this.pushPending(), this.pushIntervalMs);
    }
  }

  private pushPending(): void {
    if (this.pushTimer != null) {
      clearTimeout(this.pushTimer);
      this.pushTimer = null;
    }
    const uid = this.uid;
    if (!uid) return;
    const meta = this.readMeta();
    if (!meta.dirty.length && !meta.removed.length) return;
    this.lastPushAt = Date.now();
    this.syncState$.next('syncing');
    const path = `users/${uid}/listening_history`;
    const local = new Map(this.read().map((item) => [item.id, item]));
    const jobs: Promise<void>[] = [];

    for (const id of meta.removed) {
      jobs.push(
        deleteDoc(doc(this.firestore, path, this.docId(id))).then(() => {
          const latest = this.readMeta();
          latest.removed = latest.removed.filter((item) => item !== id);
          this.writeMeta(latest);
        }),
      );
    }

    for (const id of meta.dirty) {
      const sequence = local.get(id);
      if (!sequence) {
        meta.dirty = meta.dirty.filter((item) => item !== id);
        this.writeMeta(meta);
        continue;
      }
      const sentAt = sequence.updatedAt ?? 0;
      // JSON round trip drops undefined fields, which Firestore rejects.
      const payload = JSON.parse(JSON.stringify(sequence));
      jobs.push(
        setDoc(doc(this.firestore, path, this.docId(id)), payload).then(() => {
          const latest = this.readMeta();
          if (!latest.known.includes(id)) latest.known.push(id);
          const current = this.read().find((item) => item.id === id);
          // Keep it marked if it changed again while this save was in flight.
          if ((current?.updatedAt ?? 0) <= sentAt) latest.dirty = latest.dirty.filter((item) => item !== id);
          this.writeMeta(latest);
        }),
      );
    }

    Promise.all(jobs)
      .then(() => {
        if (uid !== this.uid) return;
        const latest = this.readMeta();
        this.zone.run(() => this.syncState$.next(latest.dirty.length || latest.removed.length ? 'syncing' : 'synced'));
      })
      .catch((error) => {
        console.warn('[ListeningHistory] Could not save history to the account:', error);
        if (uid === this.uid) this.zone.run(() => this.syncState$.next('error'));
      });
  }

  /** Firestore document ids cannot contain "/"; the signature uses "|" which is kept readable as "_". */
  private docId(id: string): string {
    return id.replace(/[^A-Za-z0-9.-]/g, '_');
  }

  // ── Local storage ─────────────────────────────────────────────────────────

  private read(): ListeningSequence[] {
    if (this.cache) return this.cache;
    let stored: ListeningSequence[] = [];
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        stored = Array.isArray(parsed) ? parsed.filter(isValidSequence) : [];
      } else {
        stored = this.migrateLegacy();
      }
    } catch {
      stored = [];
    }
    this.cache = stored;
    return stored;
  }

  private write(entries: ListeningSequence[]): void {
    this.cache = entries;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(entries));
    } catch {
      /* storage unavailable */
    }
    this.changes.next();
  }

  private readMeta(): SyncMeta {
    try {
      const raw = localStorage.getItem(this.metaKey);
      const meta = raw ? JSON.parse(raw) : null;
      if (meta && typeof meta === 'object') {
        return {
          uid: typeof meta.uid === 'string' ? meta.uid : null,
          known: Array.isArray(meta.known) ? meta.known : [],
          dirty: Array.isArray(meta.dirty) ? meta.dirty : [],
          removed: Array.isArray(meta.removed) ? meta.removed : [],
        };
      }
    } catch {
      /* fall through to a fresh record */
    }
    return { uid: null, known: [], dirty: [], removed: [] };
  }

  private writeMeta(meta: SyncMeta): void {
    try {
      localStorage.setItem(this.metaKey, JSON.stringify(meta));
    } catch {
      /* storage unavailable */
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
      const id = sequenceSignature(input);
      const play: ListeningPlay = { startedAt: item.playedAt, listenedMs: 0 };
      const existing = byId.get(id);
      if (existing) existing.plays.push(play);
      else byId.set(id, { ...input, id, plays: [play] });
    }
    const migrated = [...byId.values()];
    migrated.forEach((item) => item.plays.sort((a, b) => b.startedAt - a.startedAt));
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(migrated));
      localStorage.removeItem(this.legacyKey);
    } catch {
      /* storage unavailable */
    }
    return migrated;
  }
}
