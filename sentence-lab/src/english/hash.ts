/** The two hashes the model was trained with. They must give the same numbers as the originals, bit for bit. */
const M = 0xffffffffffffffffn;
const utf8 = new TextEncoder();

/** MurmurHash2, 64-bit: a string's id in the model's vocabulary */
export function stringId(s: string): bigint {
  const b = utf8.encode(s);
  const m = 0xc6a4a7935bd1e995n;
  let h = (1n ^ (BigInt(b.length) * m)) & M;
  const whole = b.length >> 3;
  for (let i = 0; i < whole; i++) {
    let k = 0n;
    for (let j = 7; j >= 0; j--) k = (k << 8n) | BigInt(b[i * 8 + j]);
    k = (k * m) & M;
    k ^= k >> 47n;
    k = (k * m) & M;
    h = ((h ^ k) * m) & M;
  }
  const rest = b.length & 7;
  if (rest) {
    let k = 0n;
    for (let j = rest - 1; j >= 0; j--) k = (k << 8n) | BigInt(b[whole * 8 + j]);
    h = ((h ^ k) * m) & M;
  }
  h ^= h >> 47n;
  h = (h * m) & M;
  return h ^ (h >> 47n);
}

/** MurmurHash3, 128-bit, of one id: the four rows of a table that make up its vector */
export function rowsOf(id: bigint, seed: number, rows: number): number[] {
  const mix = (h: bigint) => {
    h ^= h >> 33n;
    h = (h * 0xff51afd7ed558ccdn) & M;
    h ^= h >> 33n;
    h = (h * 0xc4ceb9fe1a85ec53n) & M;
    return h ^ (h >> 33n);
  };
  let h1 = (id * 0x87c37b91114253d5n) & M;
  h1 = ((h1 << 31n) | (h1 >> 33n)) & M;
  h1 = (h1 * 0x4cf5ad432745937fn) & M;
  h1 ^= BigInt(seed) ^ 8n;
  let h2 = BigInt(seed) ^ 8n;
  h1 = (h1 + h2) & M;
  h2 = (h2 + h1) & M;
  h1 = mix(h1);
  h2 = mix(h2);
  h1 = (h1 + h2) & M;
  h2 = (h2 + h1) & M;
  const n = BigInt(rows);
  return [h1 & 0xffffffffn, h1 >> 32n, h2 & 0xffffffffn, h2 >> 32n].map((x) => Number(x % n));
}
