// How a part of speech's forms are laid out in tables: which categories go down the side, across
// the top, as stacked blocks inside a table (a verb's tenses), or as separate tables (mood · voice).

import type { Category, ID, LanguageDoc, LayoutPlace, PartOfSpeech } from './types';
import { posCategories } from './morphology';

export interface FormLayout {
  rows: Category[];
  cols: Category[];
  blocks: Category[];
  tables: Category[];
}

const is = (c: Category, re: RegExp) => re.test(c.name) || re.test(c.id);

/** Where a category goes when the author hasn't said. */
export function autoPlace(c: Category): LayoutPlace {
  if (is(c, /^(case|person|pers|cas)$/i)) return 'rows';
  if (is(c, /^(number|num|nr)$/i)) return 'cols';
  if (is(c, /^(tense|aspect|tns|asp|tense.?aspect)$/i)) return 'blocks';
  return 'tables';
}

/** The layout of a part of speech's forms: the author's choices, the rest placed automatically. */
export function formLayout(lang: LanguageDoc, pos: PartOfSpeech | undefined, cats: Category[] = posCategories(lang, pos)): FormLayout {
  const out: FormLayout = { rows: [], cols: [], blocks: [], tables: [] };
  const chosen = pos?.layout ?? {};
  for (const c of cats) out[chosen[c.id] ?? autoPlace(c)].push(c);
  // Every table needs something down the side: take a block's, a column's or a table's category.
  if (!out.rows.length) {
    const from = out.blocks.length ? out.blocks : out.tables.length ? out.tables : out.cols;
    const c = from.shift();
    if (c) out.rows.push(c);
  }
  return out;
}

/** Same layout with some categories left out (those a value switched off, or fixed to one value). */
export function withoutCats(l: FormLayout, keep: (id: ID) => boolean): FormLayout {
  const f = (cs: Category[]) => cs.filter((c) => keep(c.id));
  const out = { rows: f(l.rows), cols: f(l.cols), blocks: f(l.blocks), tables: f(l.tables) };
  if (!out.rows.length) {
    const from = out.blocks.length ? out.blocks : out.tables.length ? out.tables : out.cols;
    const c = from.shift();
    if (c) out.rows.push(c);
  }
  return out;
}
