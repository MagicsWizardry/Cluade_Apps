import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GitFork } from 'lucide-react';
import { ancestry, effectiveLemma, familyTree, lemmaContext, primaryGloss, spell, type LanguageDoc, type TreeNode, type Word } from '../../engine';
import { useLang } from '../store';
import { Empty } from '../components/ui';
import { useFamilyDocs, useProjectLanguages } from '../family';

function Node({ n, current }: { n: TreeNode; current: string }) {
  return (
    <li>
      <Link to={`/l/${n.id}/family`} className={'tree-node' + (n.id === current ? ' on' : '')}>
        <span className="lang">{n.name}</span>
        <span className="small muted">{n.wordCount} words</span>
      </Link>
      {n.children.length > 0 && (
        <ul>
          {n.children.map((c) => (
            <Node key={c.id} n={c} current={current} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** The languages on the path from a root to every leaf below it, in tree order. */
function flatten(n: TreeNode, out: TreeNode[] = []): TreeNode[] {
  out.push(n);
  n.children.forEach((c) => flatten(c, out));
  return out;
}

export default function Family() {
  const lang = useLang();
  const langs = useProjectLanguages();
  const docs = useFamilyDocs();
  const trees = useMemo(() => familyTree(langs?.map((l) => (l.id === lang.id ? { ...l, name: lang.name, wordCount: lang.words.length } : l)) ?? []), [langs, lang]);
  const myTree = trees.find((t) => flatten(t).some((n) => n.id === lang.id));
  const members = myTree ? flatten(myTree) : [];

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Family tree</h1>
          <p className="muted">How the languages in this project descend from each other, and how each word changed along the way.</p>
        </div>
      </div>
      {!langs ? (
        <p className="hint">Loading…</p>
      ) : (
        <div className="split side">
          <div className="card stack">
            <h3>Languages</h3>
            {trees.map((t) => (
              <ul key={t.id} className="tree">
                <Node n={t} current={lang.id} />
              </ul>
            ))}
            <p className="hint">
              Make a daughter from a language’s <Link to={`/l/${lang.id}/sound-changes`}>Sound changes</Link> page.
            </p>
          </div>
          {members.length < 2 ? (
            <Empty icon={<GitFork />} title="No relatives yet">
              <p>
                Once {lang.name} has a parent or a daughter, this page compares their words side by side (cognates), with the sound changes between them.
              </p>
              <Link to={`/l/${lang.id}/sound-changes`} className="btn primary">
                Go to Sound changes
              </Link>
            </Empty>
          ) : !docs ? (
            <p className="hint">Loading the languages…</p>
          ) : (
            <Cognates members={members.map((m) => docs.get(m.id)).filter((d): d is LanguageDoc => !!d)} docs={docs} />
          )}
        </div>
      )}
    </div>
  );
}

/** A table of related words: one row per word in the oldest language, one column per language. */
function Cognates({ members, docs }: { members: LanguageDoc[]; docs: Map<string, LanguageDoc> }) {
  const lang = useLang();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const rows = useMemo(() => {
    // Group every word in the family by its oldest ancestor.
    const groups = new Map<string, { root: Word; rootLang: LanguageDoc; cells: Map<string, Word[]> }>();
    for (const d of members)
      for (const w of d.words) {
        const chain = ancestry(docs, d, w);
        const top = chain[0];
        if (!members.includes(top.lang)) continue;
        const key = top.lang.id + ':' + top.word.id;
        let g = groups.get(key);
        if (!g) groups.set(key, (g = { root: top.word, rootLang: top.lang, cells: new Map() }));
        const list = g.cells.get(d.id) ?? [];
        list.push(w);
        g.cells.set(d.id, list);
      }
    return { groups: [...groups.values()] };
  }, [members, docs]);

  const ctxs = useMemo(() => new Map(members.map((d) => [d.id, lemmaContext(d)])), [members]);
  const form = (d: LanguageDoc, w: Word) => effectiveLemma(w, ctxs.get(d.id) ?? lemmaContext(d));
  const changedFromParent = (w: Word, d: LanguageDoc) => {
    if (w.origin.type !== 'inherited') return false;
    const o = w.origin;
    const pd = docs.get(o.parentLanguageId);
    const pw = pd?.words.find((x) => x.id === o.parentWordId);
    return !!pd && !!pw && form(pd, pw) !== form(d, w);
  };
  const ql = q.trim().toLowerCase();
  const filtered = rows.groups.filter(
    (g) => !ql || primaryGloss(g.root).toLowerCase().includes(ql) || [...g.cells.entries()].some(([id, ws]) => ws.some((w) => spell(form(docs.get(id)!, w), docs.get(id)!.orthography).toLowerCase().includes(ql))),
  );
  filtered.sort((a, b) => primaryGloss(a.root).localeCompare(primaryGloss(b.root)));
  const shown = filtered.slice(0, 300);

  return (
    <div className="card stack">
      <div className="row between">
        <h3>Related words</h3>
        <input className="input sm" style={{ maxWidth: 220 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a word or meaning…" aria-label="Find a word" />
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="tbl compact">
          <thead>
            <tr>
              <th>Meaning</th>
              {members.map((m) => (
                <th key={m.id} style={m.id === lang.id ? { color: 'var(--accent)' } : undefined}>
                  {m.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((g) => {
              const key = g.rootLang.id + g.root.id;
              return (
                <Fragment key={key}>
                  <tr onClick={() => setOpen(open === key ? null : key)} style={{ cursor: 'pointer' }}>
                    <td className="small">{primaryGloss(g.root)}</td>
                    {members.map((m) => (
                      <td key={m.id}>
                        {(g.cells.get(m.id) ?? []).map((w) => (
                          <Link key={w.id} to={`/l/${m.id}/dictionary/${w.id}`} className={'lang' + (changedFromParent(w, m) ? ' cognate-changed' : '')} title={changedFromParent(w, m) ? 'changed from its parent' : undefined} onClick={(e) => e.stopPropagation()} style={{ marginRight: 6 }}>
                            {spell(form(m, w), m.orthography)}
                          </Link>
                        ))}
                        {!g.cells.get(m.id) && <span className="faint">—</span>}
                      </td>
                    ))}
                  </tr>
                  {open === key && (
                    <tr>
                      <td colSpan={members.length + 1}>
                        <WordLineage docs={docs} members={members} cells={g.cells} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {filtered.length > shown.length && <p className="hint">Showing {shown.length} of {filtered.length}.</p>}
      <p className="hint">Click a row to see the sound changes between generations. Words a daughter made up itself have their own row.</p>
    </div>
  );
}

function WordLineage({ docs, members, cells }: { docs: Map<string, LanguageDoc>; members: LanguageDoc[]; cells: Map<string, Word[]> }) {
  return (
    <div className="stack tight">
      {members.flatMap((m) =>
        (cells.get(m.id) ?? [])
          .filter((w) => w.origin.type === 'inherited')
          .map((w) => {
            const chain = ancestry(docs, m, w);
            const prev = chain[chain.length - 2];
            return (
              <div key={w.id} className="small">
                <b>{prev?.lang.name}</b> <span className="ipa">/{prev?.word.lemma}/</span> → <b>{m.name}</b> <span className="ipa">/{w.lemma}/</span>
                {w.origin.type === 'inherited' && w.origin.history.length > 0 && (
                  <span className="hint">
                    {' '}
                    ·{' '}
                    {w.origin.history.map((s, k) => (
                      <span key={k}>
                        {k > 0 && ', '}
                        {s.rule}
                      </span>
                    ))}
                  </span>
                )}
                {w.origin.type === 'inherited' && w.origin.evolved !== undefined && w.origin.evolved !== w.lemma && <span className="hint"> · edited by hand (rules give /{w.origin.evolved}/)</span>}
              </div>
            );
          }),
      )}
    </div>
  );
}
