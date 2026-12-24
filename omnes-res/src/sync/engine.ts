// Two-way sync between two Omnes Res servers: the Windows app's own (local) and the main one (remote).
//
// For every item (project, language, recording, quiz progress) we remember the version each side
// had at the last sync. An item changed on one side only is copied to the other. Changed on both
// sides: a language is merged word by word, so both sides' edits are kept; only where the same
// word was changed on both sides does the newer edit win (edit times are compared on the remote
// server's clock), and the other version is kept in history on both sides. Other items: the newer wins. A deletion is copied like an edit; when an
// edit and a deletion meet, the newer one wins and a deleted language stays under "Recently deleted".

import type { ItemKind, Manifest } from '../server/sync';
import { describeConflicts, mergeLanguages } from '../engine/merge';
import type { LanguageDoc } from '../engine/types';

/** Each language as it was at the last sync, so edits on both sides can be merged word by word. */
export interface BaseStore {
  get(id: string): Promise<LanguageDoc | undefined>;
  set(id: string, doc: LanguageDoc): Promise<void>;
}

export interface SyncSide {
  /** shown in history labels: "Replaced by a newer edit from <name>" */
  name: string;
  manifest(): Promise<Manifest>;
  get(kind: ItemKind, id: string): Promise<any | null>;
  put(kind: ItemKind, id: string, record: unknown, keep?: string): Promise<{ v?: string; error?: string; projectId?: string }>;
  del(kind: ItemKind, id: string, t: number): Promise<void>;
  snapshot(languageId: string, doc: unknown, label: string): Promise<void>;
}

/** What each side had at the last sync: key "kind:id" → versions ('x' = deleted). */
export interface SyncState {
  items: Record<string, { l: string; r: string }>;
  lastSync?: number;
}

export interface SyncResult {
  pushed: number;
  pulled: number;
  conflicts: { kind: ItemKind; id: string; winner: 'local' | 'remote' }[];
  /** languages changed on both sides and merged, with what was changed in both places (empty: nothing) */
  merged: { id: string; both: string }[];
  errors: string[];
  /** languages this sync wrote or removed on the local side, so an open one can reload */
  changedLocal: string[];
  state: SyncState;
}

const ORDER: ItemKind[] = ['project', 'language', 'audio', 'quiz'];
const DELETED = 'x';
type Entry = { v: string; t: number };

function index(m: Manifest): Map<string, Entry> {
  const out = new Map<string, Entry>();
  for (const d of m.deleted) out.set(`${d.kind}:${d.id}`, { v: DELETED, t: d.t });
  for (const i of m.items) out.set(`${i.kind}:${i.id}`, { v: i.v, t: i.t }); // an item that exists beats an old tombstone
  return out;
}

type QuizRow = { item: string; box: number; due: number; correct: number; wrong: number };
/** Quiz progress changed on both sides: keep, for each item, the side that has seen more answers. */
export function mergeQuiz(a: QuizRow[], b: QuizRow[]): QuizRow[] {
  const m = new Map<string, QuizRow>();
  for (const r of [...a, ...b]) {
    const cur = m.get(r.item);
    const n = (x: QuizRow) => x.correct + x.wrong;
    if (!cur || n(r) > n(cur) || (n(r) === n(cur) && r.due > cur.due)) m.set(r.item, r);
  }
  return [...m.values()];
}

export async function sync(local: SyncSide, remote: SyncSide, prev: SyncState, bases?: BaseStore): Promise<SyncResult> {
  const [lm, rm] = await Promise.all([local.manifest(), remote.manifest()]);
  // local time + offset ≈ remote time, so a PC clock a few minutes off doesn't flip "newer".
  const offset = rm.now - lm.now;
  const L = index(lm);
  const R = index(rm);
  const state: SyncState = { items: { ...prev.items }, lastSync: prev.lastSync };
  const res: SyncResult = { pushed: 0, pulled: 0, conflicts: [], merged: [], errors: [], changedLocal: [], state };
  const keys = [...new Set([...L.keys(), ...R.keys()])].sort((a, b) => ORDER.indexOf(a.split(':')[0] as ItemKind) - ORDER.indexOf(b.split(':')[0] as ItemKind));

  for (const key of keys) {
    const [kind, ...rest] = key.split(':') as [ItemKind, ...string[]];
    const id = rest.join(':');
    const l = L.get(key);
    const r = R.get(key);
    const s = state.items[key];
    const lv = l?.v ?? '';
    const rv = r?.v ?? '';
    const lCh = s ? lv !== s.l : !!l;
    const rCh = s ? rv !== s.r : !!r;
    if (!lCh && !rCh) continue;
    try {
      if (lv === DELETED && rv === DELETED) {
        state.items[key] = { l: DELETED, r: DELETED };
        continue;
      }
      if (!l || !r || !lCh || !rCh) {
        // changed on one side only (or new on one side)
        const fromLocal = lCh && (!rCh || !r);
        if (fromLocal ? !l : !r) continue;
        await copy(fromLocal ? 'local' : 'remote', false);
        continue;
      }
      // changed on both sides
      if (lv === rv && (kind !== 'language' || l.t === r.t)) {
        state.items[key] = { l: lv, r: rv }; // same content
        continue;
      }
      if (kind === 'quiz' && lv !== DELETED && rv !== DELETED) {
        const [a, b] = await Promise.all([local.get('quiz', id), remote.get('quiz', id)]);
        const rows = mergeQuiz(a?.rows ?? [], b?.rows ?? []);
        const [x, y] = await Promise.all([local.put('quiz', id, { languageId: id, rows }), remote.put('quiz', id, { languageId: id, rows })]);
        if (x.v && y.v) state.items[key] = { l: x.v, r: y.v };
        continue;
      }
      const winner = l.t + offset > r.t ? 'local' : 'remote';
      if (kind === 'language' && lv !== DELETED && rv !== DELETED) {
        // e.g. reconnecting after a disconnect: both copies may already be the same
        const [a, b] = await Promise.all([local.get('language', id), remote.get('language', id)]);
        if (a && b && JSON.stringify(a.doc) === JSON.stringify(b.doc)) {
          state.items[key] = { l: lv, r: rv };
          await bases?.set(id, a.doc);
          continue;
        }
        if (a?.doc && b?.doc && bases) {
          // edited on both sides: merge word by word; where the same word changed on both, the newer edit wins
          const base = await bases.get(id);
          const m = mergeLanguages(base, a.doc, b.doc, winner === 'local' ? 'mine' : 'theirs');
          const both = describeConflicts(m.conflicts);
          if (m.conflicts.length) {
            const loser = winner === 'local' ? b.doc : a.doc;
            const label = `Before merging: ${both} changed here and on ${winner === 'local' ? remote.name : local.name}`;
            await Promise.all([local.snapshot(id, loser, label), remote.snapshot(id, loser, label)]);
          }
          const at = Math.max(a.updated ?? 0, (b.updated ?? 0) - offset);
          const [x, y] = await Promise.all([local.put('language', id, { ...a, doc: m.doc, updated: at }), remote.put('language', id, { ...b, doc: m.doc, updated: Math.round(at + offset) })]);
          if (!x.v || !y.v) throw new Error(x.error ?? y.error ?? 'no version');
          state.items[key] = { l: x.v, r: y.v };
          await bases.set(id, m.doc);
          res.merged.push({ id, both });
          res.pushed++;
          res.pulled++;
          res.changedLocal.push(id);
          continue;
        }
      }
      res.conflicts.push({ kind, id, winner });
      await copy(winner, true);
    } catch (e) {
      res.errors.push(`${kind} ${id}: ${(e as Error).message}`);
    }

    async function copy(from: 'local' | 'remote', conflict: boolean) {
      const src = from === 'local' ? local : remote;
      const dst = from === 'local' ? remote : local;
      const se = (from === 'local' ? l : r)!;
      const de = from === 'local' ? r : l;
      const record = (dstV: string) => {
        state.items[key] = from === 'local' ? { l: se.v, r: dstV } : { l: dstV, r: se.v };
        if (from === 'local') res.pushed++;
        else {
          res.pulled++;
          if (kind === 'language') res.changedLocal.push(id);
        }
      };
      if (se.v === DELETED) {
        // a language deleted here goes to "Recently deleted" on the other side too
        await dst.del(kind, id, from === 'local' ? se.t + offset : se.t - offset);
        record(DELETED);
        return;
      }
      const rec = await src.get(kind, id);
      if (!rec) return; // gone since the manifest was read; the next sync sees it
      // edit times travel in the receiving side's clock
      if (typeof rec.updated === 'number') rec.updated = Math.round(from === 'local' ? rec.updated + offset : rec.updated - offset);
      let keep: string | undefined;
      if (conflict && kind === 'language' && de && de.v !== DELETED) {
        // the losing version is kept in history on both sides
        const loser = await dst.get('language', id);
        keep = `Replaced by a newer edit from ${src.name}`;
        if (loser?.doc) await src.snapshot(id, loser.doc, `Older edit from ${dst.name}, replaced by this one`);
      }
      let out = await dst.put(kind, id, rec, keep);
      if (out.error === 'project missing' && out.projectId) {
        // the language's project isn't there (new, or deleted there): bring it across first
        const p = await src.get('project', out.projectId);
        if (!p) throw new Error('its project no longer exists');
        const po = await dst.put('project', out.projectId, p);
        const pk = `project:${out.projectId}`;
        if (po.v) state.items[pk] = from === 'local' ? { l: po.v, r: po.v } : { l: po.v, r: po.v };
        out = await dst.put(kind, id, rec, keep);
      }
      if (out.error === 'language missing') return; // its language was deleted; nothing to attach it to
      if (out.error || !out.v) throw new Error(out.error ?? 'no version');
      record(out.v);
      if (kind === 'language' && rec.doc) await bases?.set(id, rec.doc);
    }
  }
  state.lastSync = Date.now();
  return res;
}

// --------------------------------------------------------------------- HTTP

/** A server reached over HTTP. `headers` carries the device token for the remote side. */
export function httpSide(base: string, name: string, headers: Record<string, string> = {}, fetchImpl: typeof fetch = fetch): SyncSide {
  const url = (p: string) => base.replace(/\/+$/, '') + p;
  const call = async (method: string, p: string, body?: unknown) => {
    const r = await fetchImpl(url(p), {
      method,
      headers: { ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (r.status === 401) throw Object.assign(new Error('Not signed in to the server'), { status: 401 });
    const data = r.status === 204 ? {} : await r.json().catch(() => ({}));
    return { status: r.status, data };
  };
  return {
    name,
    async manifest() {
      const r = await call('GET', '/api/sync/manifest');
      if (r.status !== 200) throw new Error(`manifest: HTTP ${r.status}`);
      return r.data as Manifest;
    },
    async get(kind, id) {
      const r = await call('GET', `/api/sync/item/${kind}/${encodeURIComponent(id)}`);
      return r.status === 200 ? r.data : null;
    },
    async put(kind, id, record, keep) {
      const r = await call('PUT', `/api/sync/item/${kind}/${encodeURIComponent(id)}`, { record, keep });
      if (r.status === 200) return { v: r.data.v };
      return { error: r.data.error ?? `HTTP ${r.status}`, projectId: r.data.projectId };
    },
    async del(kind, id, t) {
      const r = await call('POST', `/api/sync/delete/${kind}/${encodeURIComponent(id)}`, { t });
      if (r.status !== 200) throw new Error(`delete: HTTP ${r.status}`);
    },
    async snapshot(languageId, doc, label) {
      await call('POST', `/api/sync/snapshot/${encodeURIComponent(languageId)}`, { doc, label });
    },
  };
}
