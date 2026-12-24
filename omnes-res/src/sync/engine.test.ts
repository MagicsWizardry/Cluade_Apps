import { describe, expect, it } from 'vitest';
import { mergeQuiz, sync, type BaseStore, type SyncSide } from './engine';

/** An in-memory side whose clock runs `skew` ms off. Only languages, for clock tests. */
function fakeSide(name: string, skew: number) {
  const now = () => Date.now() + skew;
  const items = new Map<string, { doc: any; updated: number; v: number }>();
  const snaps: { id: string; label: string; doc: any }[] = [];
  const side: SyncSide = {
    name,
    async manifest() {
      return { now: now(), items: [...items].map(([id, x]) => ({ kind: 'language' as const, id, v: `${x.v}@${x.updated}`, t: x.updated })), deleted: [] };
    },
    async get(_k, id) {
      const x = items.get(id);
      return x ? { doc: structuredClone(x.doc), updated: x.updated } : null;
    },
    async put(_k, id, rec: any, keep) {
      const cur = items.get(id);
      if (cur && keep) snaps.push({ id, label: keep, doc: cur.doc });
      const v = (cur?.v ?? 0) + 1;
      items.set(id, { doc: rec.doc, updated: rec.updated, v });
      return { v: `${v}@${rec.updated}` };
    },
    async del() {},
    async snapshot(id, doc, label) {
      snaps.push({ id, label, doc });
    },
  };
  const edit = (id: string, text: string, at = now()) => {
    const cur = items.get(id);
    items.set(id, { doc: { text }, updated: at, v: (cur?.v ?? 0) + 1 });
  };
  return { side, items, snaps, edit };
}

describe('sync engine', () => {
  it('a PC clock running an hour slow does not make its newer edit lose', async () => {
    const pc = fakeSide('this PC', -3600_000);
    const srv = fakeSide('the server', 0);
    srv.edit('l1', 'start');
    let { state } = await sync(pc.side, srv.side, { items: {} });
    expect(pc.items.get('l1')!.doc.text).toBe('start');
    // the server copy is edited first, the PC copy a moment later (but its clock says an hour earlier)
    srv.edit('l1', 'server edit');
    await new Promise((r) => setTimeout(r, 5));
    pc.edit('l1', 'pc edit');
    const res = await sync(pc.side, srv.side, state);
    state = res.state;
    expect(res.conflicts).toEqual([{ kind: 'language', id: 'l1', winner: 'local' }]);
    expect(srv.items.get('l1')!.doc.text).toBe('pc edit');
    expect(srv.snaps).toEqual([{ id: 'l1', label: 'Replaced by a newer edit from this PC', doc: { text: 'server edit' } }]);
    expect(pc.snaps[0].label).toBe('Older edit from the server, replaced by this one');
    // the edit time arrives in the server's clock
    expect(Math.abs(srv.items.get('l1')!.updated - Date.now())).toBeLessThan(1000);
    // and nothing is left to do
    const again = await sync(pc.side, srv.side, state);
    expect(again.pushed + again.pulled + again.conflicts.length).toBe(0);
  });

  it('a PC clock running fast does not make its older edit win', async () => {
    const pc = fakeSide('this PC', 3600_000);
    const srv = fakeSide('the server', 0);
    srv.edit('l1', 'start');
    const { state } = await sync(pc.side, srv.side, { items: {} });
    pc.edit('l1', 'pc edit');
    await new Promise((r) => setTimeout(r, 5));
    srv.edit('l1', 'server edit');
    const res = await sync(pc.side, srv.side, state);
    expect(res.conflicts[0].winner).toBe('remote');
    expect(pc.items.get('l1')!.doc.text).toBe('server edit');
  });

  it('merges a language edited on both sides word by word, keeping both edits', async () => {
    const pc = fakeSide('this PC', 0);
    const srv = fakeSide('the server', 0);
    const store = new Map<string, any>();
    const bases: BaseStore = { get: async (id) => store.get(id), set: async (id, d) => void store.set(id, structuredClone(d)) };
    const w = (id: string, lemma: string, gloss: string) => ({ id, lemma, meanings: [{ gloss }] });
    srv.items.set('l1', { doc: { words: [w('a', 'ar', 'that'), w('b', 'er', 'this')] }, updated: Date.now(), v: 1 });
    let { state } = await sync(pc.side, srv.side, { items: {} }, bases);
    // the connector adds a word on the server; the PC edits another word
    const sd = structuredClone(srv.items.get('l1')!.doc);
    sd.words.push(w('c', 'pes', 'own'));
    srv.items.set('l1', { doc: sd, updated: Date.now(), v: 2 });
    await new Promise((r) => setTimeout(r, 5));
    const pd = structuredClone(pc.items.get('l1')!.doc);
    pd.words[0].meanings = [{ gloss: 'that one' }];
    pc.items.set('l1', { doc: pd, updated: Date.now(), v: pc.items.get('l1')!.v + 1 });
    const res = await sync(pc.side, srv.side, state, bases);
    state = res.state;
    expect(res.merged).toEqual([{ id: 'l1', both: '' }]);
    for (const side of [pc, srv]) {
      const d = side.items.get('l1')!.doc;
      expect(d.words.map((x: any) => x.id)).toEqual(['a', 'b', 'c']);
      expect(d.words[0].meanings[0].gloss).toBe('that one');
    }
    expect(srv.snaps).toEqual([]);
    const again = await sync(pc.side, srv.side, state, bases);
    expect(again.pushed + again.pulled + again.conflicts.length).toBe(0);
  });

  it('keeps the other version in history when the same word changed on both sides', async () => {
    const pc = fakeSide('this PC', 0);
    const srv = fakeSide('the server', 0);
    const store = new Map<string, any>();
    const bases: BaseStore = { get: async (id) => store.get(id), set: async (id, d) => void store.set(id, structuredClone(d)) };
    srv.items.set('l1', { doc: { words: [{ id: 'a', lemma: 'ar', meanings: [{ gloss: 'that' }] }] }, updated: Date.now(), v: 1 });
    const { state } = await sync(pc.side, srv.side, { items: {} }, bases);
    srv.items.set('l1', { doc: { words: [{ id: 'a', lemma: 'ar', meanings: [{ gloss: 'server' }] }] }, updated: Date.now(), v: 2 });
    await new Promise((r) => setTimeout(r, 5));
    pc.items.set('l1', { doc: { words: [{ id: 'a', lemma: 'ar', meanings: [{ gloss: 'pc' }] }] }, updated: Date.now(), v: pc.items.get('l1')!.v + 1 });
    const res = await sync(pc.side, srv.side, state, bases);
    expect(res.merged).toEqual([{ id: 'l1', both: '“ar”' }]);
    expect(srv.items.get('l1')!.doc.words[0].meanings[0].gloss).toBe('pc');
    expect(srv.snaps[0]).toMatchObject({ label: 'Before merging: “ar” changed here and on the server', doc: { words: [{ meanings: [{ gloss: 'server' }] }] } });
  });

  it('merges quiz progress item by item', () => {
    const a = [{ item: 'x', box: 3, due: 1, correct: 4, wrong: 0 }];
    const b = [
      { item: 'x', box: 1, due: 2, correct: 1, wrong: 0 },
      { item: 'y', box: 1, due: 2, correct: 0, wrong: 1 },
    ];
    expect(mergeQuiz(a, b)).toEqual([a[0], b[1]]);
  });
});
