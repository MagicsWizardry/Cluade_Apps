/** The parser's model over the network, for the page. Fetched once (the browser keeps it); reading with it is then immediate. */
import { ENGLISH, loadEnglish, type English } from './model';

let loading: Promise<English> | undefined;
const get = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r; };
export const englishFromWeb = (folder = '/assets'): Promise<English> =>
  (loading ??= Promise.all([get(`${folder}/${ENGLISH}.json`).then((r) => r.json()), get(`${folder}/${ENGLISH}.bin`).then((r) => r.arrayBuffer())])
    .then(([info, weights]) => loadEnglish({ info, weights }))
    // (offline just then: the next one to ask tries again)
    .catch((e) => { loading = undefined; throw e; }));
