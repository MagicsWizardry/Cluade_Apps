import { useEffect, useMemo, useRef, useState } from 'react';
import { Dices, RotateCcw, Check, X } from 'lucide-react';
import {
  bundleLabel, dictionaryEntries, fold, lemmaContext, paradigm, PTCP, spell, type DictEntry, type LanguageDoc,
} from '../../engine';
import { api, QuizItem } from '../api';
import { useLang } from '../store';
import { confirmDialog, Empty, Field, Seg } from '../components/ui';
import { PlayButton } from '../components/lang';

type Mode = 'vocab' | 'forms' | 'mixed';
type Dir = 'both' | 'c2e' | 'e2c';
type Answer = 'type' | 'choose';

interface Card {
  item: string;
  prompt: string;
  promptIsLang: boolean;
  sub: string;
  answers: string[];
  answerIsLang: boolean;
  display: string;
  ipa?: string;
  choices?: string[];
}

const DAY = 86400000;
const INTERVALS = [0, 1, 2, 4, 8, 16, 32];

function shuffle<T>(a: T[]): T[] {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

function buildCards(lang: LanguageDoc, entries: DictEntry[], mode: Mode, dir: Dir, answer: Answer): Card[] {
  const ctx = lemmaContext(lang);
  const cards: Card[] = [];
  const glossOf = (e: DictEntry) => e.word.meanings.map((m) => m.gloss.trim()).filter(Boolean);
  for (const e of entries) {
    const glosses = glossOf(e);
    if (!glosses.length) continue;
    const pos = lang.grammar.partsOfSpeech.find((p) => p.id === e.word.posId);
    if (mode !== 'forms') {
      if (dir !== 'e2c')
        cards.push({ item: `v:${e.word.id}:c2e`, prompt: e.spelling, promptIsLang: true, sub: pos?.name ?? '', answers: glosses, answerIsLang: false, display: glosses.join('; '), ipa: e.lemma });
      if (dir !== 'c2e')
        cards.push({ item: `v:${e.word.id}:e2c`, prompt: glosses[0], promptIsLang: false, sub: pos?.name ?? '', answers: [e.spelling], answerIsLang: true, display: e.spelling, ipa: e.lemma });
    }
    if (mode !== 'vocab') {
      for (const c of paradigm(lang, e.word, ctx)) {
        if (c.form.missing) continue;
        const sp = spell(c.form.ipa, lang.orthography);
        cards.push({
          item: `f:${e.word.id}:${c.key}`,
          prompt: e.spelling,
          promptIsLang: true,
          sub: `${glosses[0]} → ${bundleLabel(lang, c.bundle, 'name')}`,
          answers: [sp],
          answerIsLang: true,
          display: sp,
          ipa: c.form.ipa,
        });
      }
      // a verb's participles: "praise → present active participle, accusative singular feminine"
      for (const d of pos?.participles ?? []) {
        const pw = ctx.byId.get(`${e.word.id}${PTCP}${d.id}`);
        if (!pw) continue;
        for (const c of paradigm(lang, pw, ctx)) {
          if (c.form.missing) continue;
          const sp = spell(c.form.ipa, lang.orthography);
          cards.push({
            item: `f:${e.word.id}:${PTCP}${d.id}:${c.key}`,
            prompt: e.spelling,
            promptIsLang: true,
            sub: `${glosses[0]} → ${d.name}, ${bundleLabel(lang, c.bundle, 'name')}`,
            answers: [sp],
            answerIsLang: true,
            display: sp,
            ipa: c.form.ipa,
          });
        }
      }
    }
  }
  if (answer === 'choose') {
    for (const c of cards) {
      const pool = cards.filter((x) => x.item !== c.item && x.answerIsLang === c.answerIsLang && x.display !== c.display && (c.item.startsWith('f:') ? x.item.startsWith('f:') && x.item.split(':')[1] === c.item.split(':')[1] : true));
      const fallback = cards.filter((x) => x.item !== c.item && x.answerIsLang === c.answerIsLang && x.display !== c.display);
      const ds = [...new Set(shuffle(pool.length >= 3 ? pool : fallback).map((x) => x.display))].slice(0, 3);
      c.choices = shuffle([c.display, ...ds]);
    }
  }
  return cards;
}

function matches(input: string, card: Card): 'exact' | 'close' | 'wrong' {
  const a = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!a) return 'wrong';
  const norm = (s: string) => s.trim().toLowerCase().replace(/^(to|a|an|the) /, '').replace(/[()]/g, '');
  for (const ans of card.answers) {
    if (a === ans.trim().toLowerCase() || norm(a) === norm(ans)) return 'exact';
  }
  for (const ans of card.answers) if (fold(a) === fold(ans) || ans.toLowerCase().split(/[;,]/).map((x) => norm(x)).includes(norm(a))) return 'close';
  return 'wrong';
}

export default function Quiz() {
  const lang = useLang();
  const [mode, setMode] = useState<Mode>('vocab');
  const [dir, setDir] = useState<Dir>('both');
  const [answerMode, setAnswerMode] = useState<Answer>('type');
  const [posId, setPosId] = useState('');
  const [tagId, setTagId] = useState('');
  const [count, setCount] = useState(20);
  const [states, setStates] = useState<Map<string, QuizItem>>(new Map());
  const [session, setSession] = useState<{ cards: Card[]; i: number; results: { card: Card; ok: boolean }[] } | null>(null);
  const [input, setInput] = useState('');
  const [feedback, setFeedback] = useState<{ result: 'exact' | 'close' | 'wrong'; picked?: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.quiz(lang.id).then((items) => setStates(new Map(items.map((i) => [i.item, i])))).catch(() => {});
  }, [lang.id]);

  const entries = useMemo(
    () => dictionaryEntries(lang).filter((e) => (!posId || e.word.posId === posId) && (!tagId || e.word.tags.includes(tagId))),
    [lang, posId, tagId],
  );
  const pool = useMemo(() => buildCards(lang, entries, mode, dir, answerMode), [lang, entries, mode, dir, answerMode]);
  const now = Date.now();
  const due = pool.filter((c) => (states.get(c.item)?.due ?? 0) <= now);
  const learned = pool.filter((c) => (states.get(c.item)?.box ?? 0) >= 3).length;

  const start = (cards?: Card[]) => {
    const order = cards ?? [
      ...shuffle(due.filter((c) => states.has(c.item))),
      ...shuffle(due.filter((c) => !states.has(c.item))),
      ...shuffle(pool.filter((c) => !due.includes(c))).sort((a, b) => (states.get(a.item)?.due ?? 0) - (states.get(b.item)?.due ?? 0)),
    ];
    setSession({ cards: order.slice(0, count), i: 0, results: [] });
    setInput('');
    setFeedback(null);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const record = (card: Card, ok: boolean) => {
    const prev = states.get(card.item) ?? { item: card.item, box: 0, due: 0, correct: 0, wrong: 0 };
    const box = ok ? Math.min(prev.box + 1, INTERVALS.length - 1) : 0;
    const next: QuizItem = { item: card.item, box, due: Date.now() + INTERVALS[box] * DAY, correct: prev.correct + (ok ? 1 : 0), wrong: prev.wrong + (ok ? 0 : 1) };
    setStates(new Map(states).set(card.item, next));
    api.saveQuiz(lang.id, [next]).catch(() => {});
  };

  const check = (picked?: string) => {
    if (!session || feedback) return;
    const card = session.cards[session.i];
    const result = picked !== undefined ? (picked === card.display ? 'exact' : 'wrong') : matches(input, card);
    setFeedback({ result, picked });
    record(card, result !== 'wrong');
    setSession({ ...session, results: [...session.results, { card, ok: result !== 'wrong' }] });
  };
  const next = () => {
    if (!session) return;
    setSession({ ...session, i: session.i + 1 });
    setInput('');
    setFeedback(null);
    setTimeout(() => inputRef.current?.focus(), 30);
  };

  if (session && session.i < session.cards.length) {
    const card = session.cards[session.i];
    return (
      <div className="content">
        <div className="stack" style={{ maxWidth: 640, margin: '0 auto' }}>
          <div className="row between">
            <span className="muted small">
              {session.i + 1} / {session.cards.length}
            </span>
            <button className="btn sm ghost" onClick={() => setSession(null)}>
              End
            </button>
          </div>
          <div className="progress">
            <div style={{ width: `${(session.i / session.cards.length) * 100}%` }} />
          </div>
          <div className="card quiz-card stack">
            <span className="muted small">{card.item.startsWith('f:') ? 'Give the form' : card.answerIsLang ? `In ${lang.name}` : 'In English'}</span>
            <div className="row" style={{ justifyContent: 'center' }}>
              <div className={'quiz-prompt' + (card.promptIsLang ? ' lang' : '')} style={card.promptIsLang ? undefined : { fontFamily: 'var(--ui)' }}>
                {card.prompt}
              </div>
              {card.promptIsLang && !card.item.startsWith('f:') && <PlayButton ipa={card.ipa ?? ''} size="md" />}
            </div>
            <div className="muted">{card.sub}</div>
            {card.choices ? (
              <div className="choices">
                {card.choices.map((c) => (
                  <button
                    key={c}
                    className={'btn' + (card.answerIsLang ? ' lang' : '') + (feedback ? (c === card.display ? ' right' : c === feedback.picked ? ' wrong' : '') : '')}
                    onClick={() => (feedback ? next() : check(c))}
                  >
                    {c}
                  </button>
                ))}
              </div>
            ) : (
              <form
                className="row nowrap"
                onSubmit={(e) => {
                  e.preventDefault();
                  feedback ? next() : check();
                }}
              >
                <input
                  ref={inputRef}
                  className={'input' + (card.answerIsLang ? ' lang' : '')}
                  style={{ height: 44, fontSize: '1.1rem' }}
                  value={input}
                  readOnly={!!feedback}
                  autoCapitalize="off"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Your answer"
                />
                <button className="btn primary" style={{ height: 44 }} type="submit">
                  {feedback ? 'Next' : 'Check'}
                </button>
              </form>
            )}
            {feedback && (
              <div className={'banner ' + (feedback.result === 'wrong' ? 'bad' : 'info')} style={{ justifyContent: 'center' }}>
                {feedback.result === 'wrong' ? <X style={{ width: 16 }} /> : <Check style={{ width: 16 }} />}
                {feedback.result === 'exact' ? 'Right!' : feedback.result === 'close' ? 'Right — check the exact spelling:' : 'The answer is'}
                {feedback.result !== 'exact' && <b className={card.answerIsLang ? 'lang' : ''}>{card.display}</b>}
                {card.ipa && card.answerIsLang && <span className="ipa">/{card.ipa}/</span>}
              </div>
            )}
            {feedback && card.choices && (
              <button className="btn primary" onClick={next} autoFocus>
                Next
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (session) {
    const right = session.results.filter((r) => r.ok).length;
    const wrong = session.results.filter((r) => !r.ok);
    return (
      <div className="content">
        <div className="card quiz-card stack" style={{ maxWidth: 640, margin: '0 auto' }}>
          <h1>
            {right} / {session.results.length}
          </h1>
          <p className="muted">{right === session.results.length ? 'Perfect round.' : 'Missed cards come back sooner.'}</p>
          {wrong.length > 0 && (
            <div className="chips" style={{ justifyContent: 'center' }}>
              {wrong.map((w) => (
                <span key={w.card.item} className="chip bad">
                  <span className={w.card.promptIsLang ? 'lang' : ''}>{w.card.prompt}</span> → <b className={w.card.answerIsLang ? 'lang' : ''}>{w.card.display}</b>
                </span>
              ))}
            </div>
          )}
          <div className="row" style={{ justifyContent: 'center' }}>
            {wrong.length > 0 && (
              <button className="btn" onClick={() => start(shuffle(wrong.map((w) => w.card)))}>
                Practice the missed ones
              </button>
            )}
            <button className="btn primary" onClick={() => start()}>
              Another round
            </button>
            <button className="btn ghost" onClick={() => setSession(null)}>
              Settings
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Quiz</h1>
          <p className="muted">Practice vocabulary and inflected forms. Cards you know come back less often (spaced repetition).</p>
        </div>
      </div>
      <div className="card stack" style={{ maxWidth: 720 }}>
        <Field label="Practice">
          <Seg<Mode> value={mode} onChange={setMode} options={[{ value: 'vocab', label: 'Vocabulary' }, { value: 'forms', label: 'Grammar forms' }, { value: 'mixed', label: 'Both' }]} />
        </Field>
        {mode !== 'forms' && (
          <Field label="Direction">
            <Seg<Dir> value={dir} onChange={setDir} options={[{ value: 'both', label: 'Both ways' }, { value: 'c2e', label: `${lang.name} → English` }, { value: 'e2c', label: `English → ${lang.name}` }]} />
          </Field>
        )}
        <Field label="Answer by">
          <Seg<Answer> value={answerMode} onChange={setAnswerMode} options={[{ value: 'type', label: 'Typing' }, { value: 'choose', label: 'Multiple choice' }]} />
        </Field>
        <div className="fields">
          <Field label="Part of speech">
            <select className="input" value={posId} onChange={(e) => setPosId(e.target.value)}>
              <option value="">All</option>
              {lang.grammar.partsOfSpeech.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tag">
            <select className="input" value={tagId} onChange={(e) => setTagId(e.target.value)}>
              <option value="">All</option>
              {lang.tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Cards per round">
            <select className="input" value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {[10, 20, 30, 50, 100].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </Field>
        </div>
        {pool.length === 0 ? (
          <Empty icon={<Dices />} title="Nothing to practice yet">
            <span className="small">Add words with meanings{mode !== 'vocab' ? ' and inflection classes' : ''} to the dictionary.</span>
          </Empty>
        ) : (
          <div className="row between">
            <span className="muted small">
              {pool.length} cards · {due.length} due · {learned} learned
            </span>
            <div className="row">
              <button
                className="btn ghost sm"
                onClick={async () => {
                  if (await confirmDialog('Reset all quiz progress for this language?', { danger: true, ok: 'Reset' })) {
                    await api.resetQuiz(lang.id);
                    setStates(new Map());
                  }
                }}
              >
                <RotateCcw /> Reset progress
              </button>
              <button className="btn primary" onClick={() => start()}>
                Start
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
