import { hashText } from './canonical';

/** A seeded draw for game outcomes, not cryptography. The same seed and key always
 * give the same value, and nothing is saved: a key is meant to be used once, such as
 * one case of one evaluation. For a draw that should differ each week, put the week
 * in the key. */
export function drawOnce(seed: string, key: string): number {
  if (!key || key.length > 160 || key === '__proto__' || key === 'constructor' || key === 'prototype') throw new Error('Invalid random stream key.');
  let x = parseInt(hashText(seed + ':' + key), 16) || 0x9e3779b9;
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
  return x / 4294967296;
}
