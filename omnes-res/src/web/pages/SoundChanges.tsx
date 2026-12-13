import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowRight, ArrowUp, GitFork, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Draft } from 'immer';
import {
  applyRulesToString, deriveDaughter, inventory, previewSet, primaryGloss, spell, syncDaughter, uid,
  type LanguageDoc, type SoundChangeSet, type SyncResult,
} from '../../engine';
import { api } from '../api';
import { toast, update, useLang, useStore } from '../store';
import { Empty, Field, Modal, TextInput, confirmDialog, useDebounced } from '../components/ui';
import { SoundInput } from '../components/lang';
import { RuleStatus } from '../components/RuleEditor';
import { fetchDoc, useProjectLanguages } from '../family';

export default function SoundChanges() {
  const lang = useLang();
  const [selId, setSelId] = useState(lang.soundChanges[0]?.id ?? '');
  const idx = lang.soundChanges.findIndex((s) => s.id === selId);
  const set = idx >= 0 ? lang.soundChanges[idx] : lang.soundChanges[0];
  const i = idx >= 0 ? idx : 0;

  const addSet = () => {
    const id = uid('sc_');
    update((d) => void d.soundChanges.push({ id, name: `${lang.name} → new branch`, rules: [] }));
    setSelId(id);
  };

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Sound changes</h1>
          <p className="muted">
            Ordered rules that turn this language into a daughter language. The table shows what they do to every word. Create the daughter when you’re happy, and sync it later
            when either language changes.
          </p>
        </div>
      </div>

      {lang.branch && <AncestryCard />}

      {!set ? (
        <Empty icon={<GitFork />} title={lang.branch ? `No sound changes from ${lang.name} yet` : 'No sound-change sets yet'}>
          <p>
            {lang.branch ? `Add a set here to branch ${lang.name} further into its own daughters. ` : ''}A set is one path of change, like “Old Velisi → Coastal”. You can have several,
            each making a different daughter.
          </p>
          <button className="btn primary" onClick={addSet}>
            <Plus /> New set
          </button>
        </Empty>
      ) : (
        <>
          <div className="row" style={{ marginBottom: 14 }}>
            {lang.soundChanges.map((s) => (
              <button key={s.id} className={'chip' + (s.id === set.id ? ' on' : '')} onClick={() => setSelId(s.id)}>
                {s.name || 'Untitled'}
              </button>
            ))}
            <button className="chip" onClick={addSet}>
              <Plus /> New set
            </button>
          </div>
          <div className="split">
            <div className="stack loose">
              <SetEditor key={set.id} set={set} i={i} onDeleted={() => setSelId('')} />
              <Daughters set={set} />
            </div>
            <PreviewCard set={set} />
          </div>
        </>
      )}
    </div>
  );
}

function SetEditor({ set, i, onDeleted }: { set: SoundChangeSet; i: number; onDeleted: () => void }) {
  const lang = useLang();
  const edit = (fn: (d: Draft<SoundChangeSet>) => void, key?: string) => update((d) => fn(d.soundChanges[i]), key);
  const preview = useMemo(() => previewSet(lang, set), [lang, set]);
  const [test, setTest] = useState('');
  const inv = inventory(lang);
  const active = set.rules.filter((r) => r.enabled).map((r) => r.rule);
  const res = test ? applyRulesToString(active, test, lang, inv) : null;
  const move = (j: number, dir: -1 | 1) =>
    edit((d) => {
      const k = j + dir;
      if (k < 0 || k >= d.rules.length) return;
      [d.rules[j], d.rules[k]] = [d.rules[k], d.rules[j]];
    });

  return (
    <div className="card stack">
      <div className="row nowrap">
        <div className="grow">
          <TextInput value={set.name} onChange={(v) => edit((d) => void (d.name = v), 'scname' + set.id)} ariaLabel="Set name" />
        </div>
        <button
          className="btn ghost icon sm"
          aria-label="Delete set"
          onClick={async () => {
            if (!(await confirmDialog(`Delete “${set.name}”? Daughter languages keep their words.`, { danger: true, ok: 'Delete' }))) return;
            update((d) => void d.soundChanges.splice(i, 1));
            onDeleted();
          }}
        >
          <Trash2 />
        </button>
      </div>
      <p className="hint">Rules run top to bottom; each one sees the result of the ones above. Untick a rule to try the set without it.</p>
      {set.rules.length === 0 && <p className="hint">No rules yet. Try “k becomes h between vowels” or “o &gt; u / _#”.</p>}
      {set.rules.map((r, j) => (
        <div key={r.id} className="rule-row with-check">
          <input type="checkbox" checked={r.enabled} aria-label="Rule enabled" onChange={(e) => edit((d) => void (d.rules[j].enabled = e.target.checked))} />
          <div className="stack tight grow" style={{ opacity: r.enabled ? 1 : 0.55 }}>
            <TextInput className="sm lang" value={r.rule} placeholder="t becomes tʃ before i" onChange={(v) => edit((d) => void (d.rules[j].rule = v))} ariaLabel="Rule" />
            <div className="row between" style={{ gap: 6 }}>
              <RuleStatus rule={r.rule} lang={lang} />
              {r.enabled && r.rule.trim() && <span className="hint">{preview.ruleHits.get(r.rule) ?? 0} words</span>}
            </div>
            <TextInput className="sm" value={r.note ?? ''} placeholder="note (optional): when, why…" onChange={(v) => edit((d) => void (d.rules[j].note = v || undefined))} ariaLabel="Note" />
          </div>
          <div className="row nowrap" style={{ gap: 0 }}>
            <button className="btn ghost icon sm" onClick={() => move(j, -1)} aria-label="Move up">
              <ArrowUp />
            </button>
            <button className="btn ghost icon sm" onClick={() => move(j, 1)} aria-label="Move down">
              <ArrowDown />
            </button>
            <button className="btn ghost icon sm" onClick={() => edit((d) => void d.rules.splice(j, 1))} aria-label="Delete rule">
              <Trash2 />
            </button>
          </div>
        </div>
      ))}
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => edit((d) => void d.rules.push({ id: uid('scr_'), rule: '', enabled: true }))}>
        <Plus /> Add rule
      </button>
      <details>
        <summary className="hint" style={{ cursor: 'pointer' }}>
          How to write rules
        </summary>
        <div className="hint stack tight" style={{ marginTop: 6 }}>
          <span>
            Plain English: <span className="mono">k becomes h between vowels</span>, <span className="mono">final o becomes u</span> (write it as{' '}
            <span className="mono">o becomes u at the end</span>), <span className="mono">e is inserted at the start before s</span>,{' '}
            <span className="mono">h is lost</span>.
          </span>
          <span>
            Notation: <span className="mono">k &gt; h / V_V</span> · <span className="mono">{'{p,t,k} > {b,d,g} / V_V'}</span> · <span className="mono">V &gt; ∅ / _#</span> ·{' '}
            <span className="mono">s &gt; h ! _t</span> (! = except). <b>_</b> is the sound, <b>#</b> the word edge, capitals are your sound groups.
          </span>
          <span>New sounds a rule produces (like h or x) are added to the daughter’s inventory automatically.</span>
        </div>
      </details>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: '1 1 180px' }}>
          <SoundInput value={test} onChange={setTest} placeholder="test any word" size="sm" hideHint />
        </div>
        {res && (
          <div className="stack tight" style={{ flex: '2 1 220px' }}>
            <div>
              <span className="lang" style={{ fontWeight: 700 }}>
                {spell(res.segs.join(''), lang.orthography)}
              </span>{' '}
              <span className="ipa small">/{res.segs.join('')}/</span>
            </div>
            {res.steps.map((s, k) => (
              <div key={k} className="hint">
                {s.before} → {s.after} <span className="faint">({s.rule})</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function PreviewCard({ set }: { set: SoundChangeSet }) {
  const lang = useLang();
  const deferredSet = useDebounced(set, 200);
  const p = useMemo(() => previewSet(lang, deferredSet), [lang, deferredSet]);
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const ql = q.trim().toLowerCase();
  const rows = p.rows
    .filter((r) => !onlyChanged || r.changed)
    .filter((r) => !ql || spell(r.before, lang.orthography).toLowerCase().includes(ql) || r.after.includes(ql) || primaryGloss(r.word).toLowerCase().includes(ql));
  const shown = rows.slice(0, 300);
  return (
    <div className="card stack sticky-col">
      <div className="row between">
        <h3>What changes</h3>
        <span className="small muted">
          {p.changed} of {p.rows.length} words change
        </span>
      </div>
      {p.errors.length > 0 && (
        <div className="err stack tight">
          {p.errors.map((e) => (
            <span key={e}>{e}</span>
          ))}
        </div>
      )}
      {(p.newSounds.length > 0 || p.lostSounds.length > 0) && (
        <div className="row small">
          {p.newSounds.length > 0 && (
            <span>
              New sounds: <span className="ipa">{p.newSounds.join(' ')}</span>
            </span>
          )}
          {p.lostSounds.length > 0 && (
            <span className="muted">
              No longer used: <span className="ipa">{p.lostSounds.join(' ')}</span>
            </span>
          )}
        </div>
      )}
      <div className="row">
        <input className="input sm grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter words…" aria-label="Filter words" />
        <label className="check small">
          <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} /> Only changed
        </label>
      </div>
      {rows.length === 0 ? (
        <p className="hint">{p.rows.length ? 'No words match.' : 'This language has no words yet.'}</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="tbl compact">
            <thead>
              <tr>
                <th>Word</th>
                <th />
                <th>Becomes</th>
                <th>Meaning</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <FragmentRow key={r.word.id} open={open === r.word.id} onToggle={() => setOpen(open === r.word.id ? null : r.word.id)} r={r} lang={lang} />
              ))}
            </tbody>
          </table>
          {rows.length > shown.length && <p className="hint">Showing {shown.length} of {rows.length}. Filter to see others.</p>}
        </div>
      )}
    </div>
  );
}

function FragmentRow({ r, lang, open, onToggle }: { r: ReturnType<typeof previewSet>['rows'][number]; lang: LanguageDoc; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr onClick={onToggle} style={{ cursor: r.steps.length ? 'pointer' : undefined }}>
        <td>
          <span className="lang">{spell(r.before, lang.orthography)}</span> <span className="ipa faint small">/{r.before}/</span>
        </td>
        <td className="faint">
          <ArrowRight style={{ width: 14 }} />
        </td>
        <td>
          <span className={r.changed ? 'diff-after' : 'lang'}>{spell(r.after, lang.orthography)}</span> <span className="ipa faint small">/{r.after}/</span>
        </td>
        <td className="small muted">{primaryGloss(r.word)}</td>
      </tr>
      {open && r.steps.length > 0 && (
        <tr>
          <td colSpan={4}>
            <div className="stack tight hint">
              {r.steps.map((s, k) => (
                <span key={k}>
                  <span className="ipa">{s.before}</span> → <span className="ipa">{s.after}</span> <span className="faint">({s.rule})</span>
                </span>
              ))}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function Daughters({ set }: { set: SoundChangeSet }) {
  const lang = useLang();
  const langs = useProjectLanguages();
  const loadProjects = useStore((s) => s.loadProjects);
  const nav = useNavigate();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const daughters = (langs ?? []).filter((l) => l.parentId === lang.id);

  const create = async () => {
    if (!name?.trim()) return;
    setBusy(true);
    try {
      await useStore.getState().saveNow();
      const child = deriveDaughter(lang, set, name.trim());
      const { id } = await api.createLanguage(child);
      await loadProjects();
      setName(null);
      toast(`Created ${child.name} with ${child.words.length} words`);
      nav(`/l/${id}/sound-changes`);
    } catch (e) {
      toast(`Couldn’t create it: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card stack">
      <div className="row between">
        <h3>Daughter languages</h3>
        <button className="btn sm primary" onClick={() => setName(set.name.split('→').pop()?.trim() || `New ${lang.name}`)}>
          <GitFork /> Create daughter
        </button>
      </div>
      {daughters.length === 0 ? (
        <p className="hint">None yet. A daughter starts as a copy of this language with every word run through the rules on the left. Its grammar, tags and scripts are copied too, and you can change them freely.</p>
      ) : (
        <div className="stack tight">
          {daughters.map((d) => (
            <Link key={d.id} to={`/l/${d.id}/sound-changes`} className="row between word-row" style={{ textDecoration: 'none' }}>
              <span className="lang">{d.name}</span>
              <span className="small muted">{d.wordCount} words</span>
            </Link>
          ))}
          <Link to={`/l/${lang.id}/family`} className="small">
            See the family tree
          </Link>
        </div>
      )}
      {name !== null && (
        <Modal
          title="Create a daughter language"
          onClose={() => setName(null)}
          footer={
            <>
              <button className="btn" onClick={() => setName(null)}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy || !name.trim()} onClick={create}>
                Create
              </button>
            </>
          }
        >
          <div className="stack">
            <Field label="Name">
              <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
            </Field>
            <p className="hint">
              Uses “{set.name}” ({set.rules.filter((r) => r.enabled).length} rules) on all {lang.words.length} words. Each word remembers where it came from, so you can see its full history
              and sync it again later.
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}

function AncestryCard() {
  const lang = useLang();
  const langs = useProjectLanguages();
  const parentSummary = langs?.find((l) => l.id === lang.branch!.fromLanguageId);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [busy, setBusy] = useState(false);
  const inherited = lang.words.filter((w) => w.origin.type === 'inherited').length;

  const check = async () => {
    if (!parentSummary) return;
    setBusy(true);
    try {
      const parent = await fetchDoc(parentSummary.id);
      const set = parent.soundChanges.find((s) => s.id === lang.branch!.soundChangeSetId);
      const rules = set ?? { id: lang.branch!.soundChangeSetId ?? 'snapshot', name: 'saved rules', rules: lang.branch!.rules ?? [] };
      if (!set) toast('The rule set was deleted in the parent; using the rules saved at the last sync');
      setResult(syncDaughter(parent, lang, rules));
    } catch (e) {
      toast(`Couldn’t load the parent: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card stack" style={{ marginBottom: 18 }}>
      <div className="row between">
        <div className="stack tight">
          <h3>
            Descends from{' '}
            {parentSummary ? (
              <Link to={`/l/${parentSummary.id}/sound-changes`} className="lang">
                {parentSummary.name}
              </Link>
            ) : (
              'a language that was deleted'
            )}
          </h3>
          <span className="small muted">
            {inherited} inherited words
            {lang.branch!.syncedAt ? ` · last synced ${new Date(lang.branch!.syncedAt).toLocaleString()}` : ''}
          </span>
        </div>
        <div className="row">
          <Link to={`/l/${lang.id}/family`} className="btn sm">
            Family tree
          </Link>
          <button className="btn sm primary" disabled={!parentSummary || busy} onClick={check}>
            <RefreshCw /> Sync with parent
          </button>
        </div>
      </div>
      <p className="hint">
        Syncing re-applies the parent’s rules to its current words. Words you haven’t edited here follow along, words you changed by hand are kept, and new parent words are added.
      </p>
      {result && <SyncModal result={result} onClose={() => setResult(null)} />}
    </div>
  );
}

function SyncModal({ result, onClose }: { result: SyncResult; onClose: () => void }) {
  const lang = useLang();
  const replace = useStore((s) => s.replace);
  const { counts } = result;
  const total = counts.update + counts.add;
  const label = { update: 'Updated', add: 'New', kept: 'Kept (edited here)', orphan: 'Parent word deleted' } as const;
  return (
    <Modal
      wide
      title="Sync with parent"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={() => {
              replace(result.doc, total ? `Synced: ${counts.update} updated, ${counts.add} added` : 'Already up to date');
              onClose();
            }}
          >
            {total ? `Apply ${total} changes` : 'Mark as synced'}
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="row small">
          <span>{counts.update} updated</span>·<span>{counts.add} new</span>·<span>{counts.kept} kept</span>·<span>{counts.orphan} without a parent word</span>
        </div>
        {result.newSounds.length > 0 && (
          <p className="small">
            New sounds added to the inventory: <span className="ipa">{result.newSounds.join(' ')}</span>
          </p>
        )}
        {result.changes.length === 0 ? (
          <p className="hint">Nothing to change. Everything already matches the parent and its rules.</p>
        ) : (
          <div style={{ overflowX: 'auto', maxHeight: '55vh' }}>
            <table className="tbl compact">
              <thead>
                <tr>
                  <th>Change</th>
                  <th>Here now</th>
                  <th>From the rules</th>
                  <th>Meaning</th>
                </tr>
              </thead>
              <tbody>
                {result.changes.slice(0, 500).map((c, k) => (
                  <tr key={k}>
                    <td className="small">{label[c.kind]}</td>
                    <td>{c.before !== undefined ? <span className={c.kind === 'update' ? 'diff-before' : 'lang'}>{spell(c.before, lang.orthography)}</span> : '—'}</td>
                    <td>{c.after !== undefined ? <span className={c.kind === 'kept' ? 'lang muted' : 'diff-after'}>{spell(c.after, lang.orthography)}</span> : '—'}</td>
                    <td className="small muted">{c.parentWord ? primaryGloss(c.parentWord) : c.childWord ? primaryGloss(c.childWord) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {counts.kept > 0 && <p className="hint">Kept words show what the rules would give now. To accept that, open the word and type it in.</p>}
      </div>
    </Modal>
  );
}
