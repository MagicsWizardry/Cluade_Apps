import { useEffect, useMemo, useRef, useState } from 'react';
import { Volume2, Mic, Square, Trash2, Upload, Keyboard, Search } from 'lucide-react';
import {
  CHARACTER_SETS,
  GLYPH_BOX,
  BASELINE,
  inventory,
  ipaToGlyphs,
  read,
  spell,
  strokeToSvgPath,
  textToGlyphs,
  type Glyph,
  type LanguageDoc,
  type Script,
  type Word,
  dictionaryEntries,
  describe,
  searchDictionary,
} from '../../engine';
import { api } from '../api';
import { toast, update, useLang, useStore } from '../store';
import { Popover, pickFile } from './ui';

// ------------------------------------------------------ focus + insertion

let lastField: HTMLInputElement | HTMLTextAreaElement | null = null;
document.addEventListener('focusin', (e) => {
  const t = e.target as HTMLElement;
  if (t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && ['text', 'search', ''].includes(t.type))) lastField = t;
});

export function insertText(text: string, el: HTMLInputElement | HTMLTextAreaElement | null = lastField): boolean {
  if (!el || !document.body.contains(el)) return false;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const next = el.value.slice(0, start) + text + el.value.slice(end);
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, next);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.focus();
  el.setSelectionRange(start + text.length, start + text.length);
  return true;
}

// ------------------------------------------------------------ sound input

/**
 * Input for a sound string. In spelling mode you type in your own
 * orthography and see the IPA below; in IPA mode you type IPA directly
 * with a row of your sounds to tap.
 */
export function SoundInput(props: {
  value: string;
  onChange: (ipa: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  onEnter?: () => void;
  size?: 'sm' | 'lg';
  hideHint?: boolean;
  ariaLabel?: string;
  /** keep the spelling/IPA switch and the IPA keys out of the Tab order (quick entry) */
  tabThrough?: boolean;
}) {
  const lang = useLang();
  const mode = useStore((s) => s.prefs.inputMode);
  const setPrefs = useStore((s) => s.setPrefs);
  const [text, setText] = useState(() => (mode === 'ipa' ? props.value : spell(props.value, lang.orthography)));
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const inv = inventory(lang);

  // The last value this input sent out; any other value came from outside (e.g. a picked suggestion) and is shown.
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (!focused || props.value !== sent.current) {
      setText(mode === 'ipa' ? props.value : spell(props.value, lang.orthography));
      sent.current = props.value;
    }
  }, [props.value, mode, lang.orthography, focused]);

  const unknown = mode === 'spelling' ? [...new Set(read(text, lang.orthography).unknown)] : [];
  const onText = (t: string) => {
    setText(t);
    const ipa = mode === 'ipa' ? t.normalize('NFC') : read(t, lang.orthography).ipa.normalize('NFC');
    sent.current = ipa;
    props.onChange(ipa);
  };

  return (
    <div className="stack tight" style={{ gap: 4 }}>
      <div className="row nowrap" style={{ gap: 6 }}>
        <input
          ref={ref}
          className={'input lang ' + (props.size === 'sm' ? 'sm' : '')}
          style={props.size === 'lg' ? { height: 44, fontSize: '1.3rem', fontWeight: 700 } : undefined}
          value={text}
          placeholder={props.placeholder ?? (mode === 'ipa' ? 'IPA' : 'spelling')}
          autoFocus={props.autoFocus}
          aria-label={props.ariaLabel}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && props.onEnter?.()}
        />
        <button
          type="button"
          className="btn sm ghost"
          tabIndex={props.tabThrough ? -1 : undefined}
          title={mode === 'ipa' ? 'Typing IPA — switch to your spelling' : 'Typing your spelling — switch to IPA'}
          onClick={() => setPrefs({ inputMode: mode === 'ipa' ? 'spelling' : 'ipa' })}
        >
          {mode === 'ipa' ? 'IPA' : 'Aa'}
        </button>
      </div>
      {!props.hideHint && (
        <div className="hint row" style={{ gap: 6 }}>
          {mode === 'spelling' ? <span className="ipa">/{props.value || ' '}/</span> : <span className="lang">{spell(props.value, lang.orthography) || ' '}</span>}
          {unknown.length > 0 && <span className="err">No spelling rule for: {unknown.join(' ')}</span>}
        </div>
      )}
      {mode === 'ipa' && focused && (
        <div className="kbd-row" onMouseDown={(e) => e.preventDefault()}>
          {inv.symbols
            .slice()
            .sort()
            .map((s) => (
              <button key={s} type="button" className="sound sm" tabIndex={props.tabThrough ? -1 : undefined} onClick={() => insertText(s, ref.current)}>
                {s}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

/** Spelling + IPA display of a word. */
export function Spelled({ ipa, lang, ipaToo = false, className }: { ipa: string; lang: LanguageDoc; ipaToo?: boolean; className?: string }) {
  return (
    <span className={className}>
      <span className="lang">{spell(ipa, lang.orthography)}</span>
      {ipaToo && <span className="ipa small"> /{ipa}/</span>}
    </span>
  );
}

// ----------------------------------------------------------- palettes

export function CharPaletteButton() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={btn} className="btn ghost icon" title="Special characters" aria-label="Special characters" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        <Keyboard />
      </button>
      {open && (
        <Popover anchor={btn.current} onClose={() => setOpen(false)}>
          <CharPalette compact />
        </Popover>
      )}
    </>
  );
}

export function CharPalette({ compact = false }: { compact?: boolean }) {
  const lang = useStore((s) => s.lang);
  const sets = useMemo(() => {
    const own = lang ? [...new Set(lang.orthography.entries.map((e) => e.spelling).filter((s) => /[^a-z]/i.test(s)))] : [];
    const sounds = lang ? lang.phonology.phonemes.map((p) => p.ipa) : [];
    return [
      ...(own.length ? [{ name: 'Letters in your spelling', chars: own }] : []),
      ...(sounds.length ? [{ name: 'Your sounds (IPA)', chars: sounds }] : []),
      ...CHARACTER_SETS,
    ];
  }, [lang]);
  const click = async (c: string) => {
    if (insertText(c)) return;
    try {
      await navigator.clipboard.writeText(c);
      toast(`Copied ${c}`);
    } catch {
      toast('Click a text field first, then a character');
    }
  };
  return (
    <div className="stack" onMouseDown={(e) => e.preventDefault()}>
      {compact && <p className="hint">Tap to insert at the cursor (or copy if no field is focused).</p>}
      {sets.map((s) => (
        <div key={s.name} className="stack tight">
          <div className="label">{s.name}</div>
          <div className="char-grid">
            {s.chars.map((c) => (
              <button key={c} type="button" onClick={() => click(c)} title={c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}>
                {/\p{M}/u.test(c) ? '◌' + c : c}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ audio

const ttsCache = new Map<string, string>();
let current: HTMLAudioElement | null = null;

export async function playUrl(url: string) {
  current?.pause();
  current = new Audio(url);
  await current.play();
}

export function PlayButton({ ipa, word, size = 'sm' }: { ipa: string; word?: Word; size?: 'sm' | 'md' }) {
  const tts = useStore((s) => s.session?.tts);
  const speed = useStore((s) => s.prefs.ttsSpeed);
  const [busy, setBusy] = useState(false);
  const rec = word?.audio?.[0];
  if (!tts && !rec) return null;
  const play = async () => {
    try {
      setBusy(true);
      if (rec) return await playUrl(`/api/audio/${rec}`);
      const key = ipa + '|' + speed;
      let url = ttsCache.get(key);
      if (!url) {
        url = URL.createObjectURL(await api.tts(ipa, speed));
        ttsCache.set(key, url);
      }
      await playUrl(url);
    } catch (e) {
      toast('Could not play: ' + (e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      className={'btn ghost icon ' + (size === 'sm' ? 'sm' : '')}
      onClick={(e) => {
        e.stopPropagation();
        play();
      }}
      title={rec ? 'Play your recording' : 'Play (synthetic voice)'}
      aria-label="Play pronunciation"
      disabled={busy || !ipa}
    >
      <Volume2 />
    </button>
  );
}

/** Plays sounds one at a time with a short pause between them; press again to stop. */
export function PlaySequenceButton({ items, label }: { items: string[]; label: string }) {
  const tts = useStore((s) => s.session?.tts);
  const speed = useStore((s) => s.prefs.ttsSpeed);
  const [playing, setPlaying] = useState(false);
  const stop = useRef(false);
  if (!tts || !items.length) return null;
  const run = async () => {
    if (playing) {
      stop.current = true;
      current?.pause();
      return;
    }
    stop.current = false;
    setPlaying(true);
    try {
      for (const ipa of items) {
        if (stop.current) break;
        const key = ipa + '|' + speed;
        let url = ttsCache.get(key);
        if (!url) ttsCache.set(key, (url = URL.createObjectURL(await api.tts(ipa, speed))));
        if (stop.current) break;
        await playUrl(url);
        const a = current;
        await new Promise<void>((done) => {
          if (!a || a.ended || a.paused) return done();
          a.addEventListener('ended', () => done(), { once: true });
          a.addEventListener('pause', () => done(), { once: true });
        });
        await new Promise((r) => setTimeout(r, 450));
      }
    } catch (e) {
      toast('Could not play: ' + (e instanceof Error ? e.message : e));
    } finally {
      setPlaying(false);
    }
  };
  return (
    <button type="button" className="btn sm" onClick={run}>
      {playing ? <Square /> : <Volume2 />} {playing ? 'Stop' : label}
    </button>
  );
}

export function TtsButton({ ipa, label }: { ipa: string; label?: string }) {
  const tts = useStore((s) => s.session?.tts);
  const speed = useStore((s) => s.prefs.ttsSpeed);
  if (!tts) return null;
  return (
    <button
      type="button"
      className="btn sm"
      onClick={async () => {
        try {
          const key = ipa + '|' + speed;
          let url = ttsCache.get(key);
          if (!url) ttsCache.set(key, (url = URL.createObjectURL(await api.tts(ipa, speed))));
          await playUrl(url);
        } catch (e) {
          toast('Could not play: ' + (e instanceof Error ? e.message : e));
        }
      }}
    >
      <Volume2 /> {label ?? 'Synthetic voice'}
    </button>
  );
}

export function Recordings({ word }: { word: Word }) {
  const lang = useLang();
  const [recording, setRecording] = useState<MediaRecorder | null>(null);
  const canRecord = typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

  const save = async (blob: Blob) => {
    try {
      const { id } = await api.uploadAudio(lang.id, word.id, blob);
      update((d) => {
        const w = d.words.find((x) => x.id === word.id);
        if (w) w.audio = [...(w.audio ?? []), id];
      });
      toast('Recording saved');
    } catch (e) {
      toast('Upload failed: ' + (e instanceof Error ? e.message : e));
    }
  };
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        save(new Blob(chunks, { type: mr.mimeType || 'audio/webm' }));
        setRecording(null);
      };
      mr.start();
      setRecording(mr);
    } catch {
      toast('Microphone not available');
    }
  };
  const remove = async (id: string) => {
    update((d) => {
      const w = d.words.find((x) => x.id === word.id);
      if (w) w.audio = (w.audio ?? []).filter((a) => a !== id);
    });
    api.deleteAudio(id).catch(() => {});
  };
  return (
    <div className="stack tight">
      <div className="row">
        {(word.audio ?? []).map((id, i) => (
          <span key={id} className="chip">
            <button className="x" style={{ opacity: 1 }} onClick={() => playUrl(`/api/audio/${id}`)} aria-label="Play recording">
              <Volume2 />
            </button>
            Recording {i + 1}
            <button className="x" onClick={() => remove(id)} aria-label="Delete recording">
              <Trash2 />
            </button>
          </span>
        ))}
        {canRecord &&
          (recording ? (
            <button className="btn sm danger" onClick={() => recording.stop()}>
              <Square /> Stop
            </button>
          ) : (
            <button className="btn sm" onClick={start}>
              <Mic /> Record
            </button>
          ))}
        <button
          className="btn sm ghost"
          onClick={async () => {
            const f = await pickFile('audio/*');
            if (f) save(f);
          }}
        >
          <Upload /> Upload audio
        </button>
      </div>
      {!canRecord && <p className="hint">Recording needs HTTPS (e.g. via Tailscale Serve or HexOS Anywhere). You can still upload audio files.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- scripts

export function GlyphSvg({ glyph, size = 64, color = 'currentColor' }: { glyph: Glyph; size?: number; color?: string }) {
  return (
    <svg viewBox={`0 0 ${GLYPH_BOX} ${GLYPH_BOX}`} width={size} height={size} aria-hidden>
      <GlyphShapes glyph={glyph} color={color} />
    </svg>
  );
}

export function GlyphShapes({ glyph, color = 'currentColor', dx = 0 }: { glyph: Glyph; color?: string; dx?: number }) {
  return (
    <g transform={dx ? `translate(${dx} 0)` : undefined}>
      {glyph.paths.map((d, i) => (
        <path key={'p' + i} d={d} fill={color} />
      ))}
      {glyph.strokes.map((s, i) => (
        <path key={'s' + i} d={strokeToSvgPath(s)} stroke={color} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ))}
    </g>
  );
}

/** Render text (spelling) or IPA in a custom script. */
export function ScriptText({ script, text, ipa, size = 28, lang }: { script: Script; text?: string; ipa?: string; size?: number; lang: LanguageDoc }) {
  const tokens = useMemo(() => (ipa !== undefined ? ipaToGlyphs(ipa, script, lang) : textToGlyphs(text ?? '', script, lang)), [script, text, ipa, lang]);
  let x = 0;
  const items: React.JSX.Element[] = [];
  let lastStart = 0;
  let lastAdv = 0;
  const ordered = script.direction === 'rtl' ? [...tokens].reverse() : tokens;
  ordered.forEach((t, i) => {
    if (t.kind === 'space') {
      x += script.spaceWidth;
      return;
    }
    if (t.kind === 'missing') {
      items.push(
        <text key={i} x={x + 150} y={BASELINE} fontSize={600} fill="var(--bad)" fontFamily="var(--lang)">
          {t.text}
        </text>,
      );
      x += 450;
      return;
    }
    if (t.glyph.combining) {
      items.push(<GlyphShapes key={i} glyph={t.glyph} dx={lastStart + (lastAdv - GLYPH_BOX) / 2} />);
      return;
    }
    items.push(<GlyphShapes key={i} glyph={t.glyph} dx={x} />);
    lastStart = x;
    lastAdv = t.glyph.advance;
    x += t.glyph.advance;
  });
  const width = Math.max(x, 1);
  return (
    <svg className="script-text" viewBox={`0 0 ${width} ${GLYPH_BOX}`} height={size} width={(width / GLYPH_BOX) * size} role="img" aria-label={text ?? ipa}>
      {items}
    </svg>
  );
}

// ------------------------------------------------------------ word picker

export function WordPicker({ onPick, posId, placeholder = 'Find a word…', exclude }: { onPick: (w: Word) => void; posId?: string; placeholder?: string; exclude?: string[] }) {
  const lang = useLang();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const hits = useMemo(() => {
    if (!q.trim()) return dictionaryEntries(lang).filter((e) => !posId || e.word.posId === posId).slice(0, 8).map((e) => ({ entry: e }));
    return searchDictionary(lang, { query: q, direction: 'both', posId }).slice(0, 8);
  }, [q, lang, posId]);
  return (
    <div style={{ position: 'relative' }}>
      <div className="row nowrap" style={{ gap: 6 }}>
        <Search style={{ width: 15, color: 'var(--text-3)' }} />
        <input
          className="input sm"
          value={q}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          // after a pick the box keeps the focus with its list closed: typing or clicking opens it for the next one
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
        />
      </div>
      {open && (
        <div className="card" style={{ position: 'absolute', zIndex: 50, left: 0, right: 0, top: 36, padding: 4, maxHeight: 260, overflow: 'auto' }}>
          {hits.filter((h) => !exclude?.includes(h.entry.word.id)).map((h) => (
            <div
              key={h.entry.word.id}
              className="word-row"
              style={{ padding: '6px 8px' }}
              onMouseDown={(e) => {
                e.preventDefault();
                onPick(h.entry.word);
                setQ('');
                setOpen(false);
              }}
            >
              <span className="head">{h.entry.spelling}</span>
              <span className="gloss">{h.entry.word.meanings[0]?.gloss}</span>
            </div>
          ))}
          {hits.length === 0 && <div className="hint" style={{ padding: 8 }}>No matches</div>}
        </div>
      )}
    </div>
  );
}

export function SoundTitle({ ipa }: { ipa: string }) {
  return <span title={describe(ipa)}>{ipa}</span>;
}
