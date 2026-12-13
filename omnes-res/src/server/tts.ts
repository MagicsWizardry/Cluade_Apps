/**
 * IPA text-to-speech through espeak-ng.
 *
 * espeak-ng does not read IPA directly; it reads its own phoneme names, which
 * differ per voice. At first use we ask each voice which IPA each phoneme name
 * produces, build a reverse map, and for every word pick the voice that covers
 * the most of its sounds.
 */
import { spawn, spawnSync } from 'node:child_process';

const VOICES = ['en', 'fi', 'tr', 'sv', 'fr', 'de', 'es', 'it', 'pl', 'ru', 'hi', 'ar'];

let available: boolean | null = null;
const maps = new Map<string, Map<string, string>>();

export function ttsAvailable(): boolean {
  if (available === null) {
    try {
      available = spawnSync('espeak-ng', ['--version']).status === 0;
    } catch {
      available = false;
    }
  }
  return available;
}

function candidates(): string[] {
  const chars: string[] = [];
  for (let c = 33; c < 127; c++) {
    const ch = String.fromCharCode(c);
    if (!'[] '.includes(ch)) chars.push(ch);
  }
  const out: string[] = [];
  for (const m of ['', '"', '-', '#', '^', '*', '~', ';']) for (const c of chars) out.push(c + m);
  out.push('tS', 'dZ', 'ts', 'dz', 'kx', 'pf', 'tl#', 'hw', 'aI', 'aU', 'eI', 'oU', 'OI');
  return out;
}

const norm = (s: string) => s.normalize('NFC').replace(/ɡ/g, 'g').replace(/[ˈˌ\s]/g, '');

function probe(voice: string): Map<string, string> {
  const hit = maps.get(voice);
  if (hit) return hit;
  const cands = candidates();
  const input = cands.map((c) => `[[${c}]].`).join('\n') + '\n';
  const res = spawnSync('espeak-ng', ['-v', voice, '-q', '--ipa'], { input, encoding: 'utf8', timeout: 10000 });
  const lines = (res.stdout ?? '').split('\n');
  const map = new Map<string, string>();
  if (lines.length >= cands.length) {
    cands.forEach((c, i) => {
      const ipa = norm(lines[i] ?? '');
      if (!ipa || /[0-9a-zA-Z]{2,}/.test(ipa) && ipa.length > 3 || /\d/.test(ipa)) return;
      if (!map.has(ipa)) map.set(ipa, c);
    });
  }
  maps.set(voice, map);
  return map;
}

interface Converted {
  voice: string;
  text: string;
  covered: number;
  total: number;
}

function convert(ipa: string, voice: string): Converted {
  const map = probe(voice);
  const s = ipa.normalize('NFD').normalize('NFC').replace(/ɡ/g, 'g');
  let text = '';
  let covered = 0;
  let total = 0;
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === 'ˈ' || ch === 'ˌ') {
      text += ch === 'ˈ' ? "'" : ',';
      i++;
      continue;
    }
    if (ch === '.' || ch === '+' || ch === '-') {
      i++;
      continue;
    }
    if (ch === ' ') {
      text += ' ';
      i++;
      continue;
    }
    if (ch === 'ː') {
      text += ':';
      i++;
      continue;
    }
    let matched = false;
    for (let len = Math.min(4, s.length - i); len > 0; len--) {
      const sub = s.slice(i, i + len);
      const m = map.get(sub);
      if (m) {
        text += m;
        i += len;
        covered++;
        total++;
        matched = true;
        break;
      }
    }
    if (!matched) {
      // Drop unknown modifiers silently; count unknown base sounds.
      if (!/\p{M}|[ʰʷʲˠˤʼⁿ]/u.test(ch)) total++;
      i++;
    }
  }
  return { voice, text, covered, total };
}

export function bestConversion(ipa: string, preferred?: string): Converted {
  const voices = preferred && VOICES.includes(preferred) ? [preferred, ...VOICES.filter((v) => v !== preferred)] : VOICES;
  let best: Converted | null = null;
  for (const v of voices) {
    const c = convert(ipa, v);
    if (!best || c.covered - c.total > best.covered - best.total) best = c;
    if (c.covered === c.total) break;
  }
  return best!;
}

export function synthesize(ipa: string, opts: { speed?: number; voice?: string } = {}): Promise<{ wav: Buffer; voice: string; text: string }> {
  const c = bestConversion(ipa, opts.voice);
  const speed = Math.max(80, Math.min(260, Math.round(opts.speed ?? 130)));
  return new Promise((resolve, reject) => {
    const p = spawn('espeak-ng', ['-v', c.voice, '-s', String(speed), '--stdout', `[[${c.text}]]`]);
    const chunks: Buffer[] = [];
    p.stdout.on('data', (d) => chunks.push(d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve({ wav: Buffer.concat(chunks), voice: c.voice, text: c.text }) : reject(new Error('espeak-ng failed'))));
  });
}
