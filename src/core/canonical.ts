// Objects frozen all the way down by freezeDeep can never change, so their canonical
// text can be remembered. Rules that fingerprint the same frozen records many times a
// week (model bindings, policy evidence) then pay for each record once.
const deepFrozen = new WeakSet<object>();
const canonicalText = new WeakMap<object, string>();
const MEMO_TEXT_LIMIT = 65_536;
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Nonfinite number.');
    if (value === undefined || typeof value === 'function' || typeof value === 'bigint') throw new Error('Unsupported state value.');
    return JSON.stringify(value);
  }
  const remember = deepFrozen.has(value);
  if (remember) { const known = canonicalText.get(value); if (known !== undefined) return known; }
  let text: string;
  if (Array.isArray(value)) text = '[' + value.map(canonicalStringify).join(',') + ']';
  else {
    const obj = value as Record<string, unknown>;
    text = '{' + Object.keys(obj).sort().map(key => JSON.stringify(key) + ':' + canonicalStringify(obj[key])).join(',') + '}';
  }
  if (remember && text.length <= MEMO_TEXT_LIMIT) canonicalText.set(value, text);
  return text;
}
export function hashText(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
}
export function canonicalStateHash(state: unknown): string { return hashText(canonicalStringify(state)); }
export function freezeDeep<T>(value: T): Readonly<T> {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    let deep = true;
    for (const child of Object.values(value as Record<string, unknown>)) {
      freezeDeep(child);
      // A child frozen elsewhere may still hold mutable descendants.
      if (child && typeof child === 'object' && !deepFrozen.has(child)) deep = false;
    }
    Object.freeze(value);
    if (deep) deepFrozen.add(value);
  }
  return value;
}

const frozenResults = new WeakMap<object, Map<string, unknown>>();
/** Remember a pure result derived only from one deep-frozen record (plus whatever is
 * spelled out in `key`). A mutable record is never cached: the result is recomputed,
 * so rules behave the same on live states and only read snapshots get the saving. */
export function rememberFor<T>(record: object, key: string, compute: () => T): T {
  if (!deepFrozen.has(record)) return compute();
  let known = frozenResults.get(record);
  if (!known) frozenResults.set(record, known = new Map());
  if (!known.has(key)) known.set(key, freezeDeep(compute()));
  return known.get(key) as T;
}
