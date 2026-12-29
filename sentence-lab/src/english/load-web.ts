/** The parser's model over the network, for the page. Fetched once; reading with it is then immediate. */
import binary from '../../model/english.bin?url';
import info from '../../model/english.json?url';
import { loadEnglish, type English } from './model';

let loading: Promise<English> | undefined;
export const englishFromWeb = (): Promise<English> => (loading ??= Promise.all([fetch(info).then((r) => r.json()), fetch(binary).then((r) => r.arrayBuffer())]).then(([i, weights]) => loadEnglish({ info: i, weights })));
