// Objects frozen all the way down by freezeDeep can never change, so their canonical
// text can be remembered. Rules that fingerprint the same frozen records many times a
// week (model bindings, policy evidence) then pay for each record once.
const deepFrozen = new WeakSet<object>();
const canonicalText = new WeakMap<object, string>();
const MEMO_TEXT_LIMIT = 65_536;
const keyTokens = new Map<string, string>();
function keyToken(key: string): string {
  const existing = keyTokens.get(key);
  if (existing !== undefined) return existing;
  const token = JSON.stringify(key) + ':';
  if (key.length <= 64 && keyTokens.size < 4096) keyTokens.set(key, token);
  return token;
}

export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Nonfinite number.');
    if (value === undefined || typeof value === 'function' || typeof value === 'bigint') throw new Error('Unsupported state value.');
    return JSON.stringify(value);
  }
  const remember = deepFrozen.has(value);
  if (remember) { const known = canonicalText.get(value); if (known !== undefined) return known; }
  let text: string;
  if (Array.isArray(value)) {
    text = '[';
    for (let index = 0; index < value.length; index++) {
      if (index > 0) text += ',';
      if (index in value) text += canonicalStringify(value[index]);
    }
    text += ']';
  } else {
    const obj = value as Record<string, unknown>;
    text = '{';
    let separator = '';
    for (const key of Object.keys(obj).sort()) {
      text += separator + keyToken(key) + canonicalStringify(obj[key]);
      separator = ',';
    }
    text += '}';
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
function assertCanonicalPrimitive(value: unknown): void {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Nonfinite number.');
  if (value === undefined || typeof value === 'function' || typeof value === 'bigint') throw new Error('Unsupported state value.');
}
/** True when two values have the same canonical text, without building it: objects
 * are compared key by key in any order, arrays in order. It stops at the first
 * difference, so use it for "are these two records the same?" and keep
 * canonicalStateHash for fingerprints that are stored or shown. */
export function canonicalEqual(a: unknown, b: unknown): boolean {
  if (a === null || typeof a !== 'object' || b === null || typeof b !== 'object') {
    if (a === null || typeof a !== 'object') assertCanonicalPrimitive(a);
    if (b === null || typeof b !== 'object') assertCanonicalPrimitive(b);
    return a === b;
  }
  if (a === b) return true;
  const arrayA = Array.isArray(a), arrayB = Array.isArray(b);
  if (arrayA !== arrayB) return false;
  if (arrayA) {
    const left = a as unknown[], right = b as unknown[];
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i++) if (!canonicalEqual(left[i], right[i])) return false;
    return true;
  }
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>, keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  for (const key of keys) if (!Object.prototype.propertyIsEnumerable.call(right, key) || !canonicalEqual(left[key], right[key])) return false;
  return true;
}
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

const NON_PLAIN_CLONE = Symbol();
// Only graphs copied here have both a plain prototype and immutable descendants.
// Object.freeze alone is insufficient, e.g. a frozen Date can still be changed.
const plainCopies = new WeakSet<object>();
export const isImmutableCopy = (value: object) => plainCopies.has(value);

/** Copy and freeze an already owned graph of plain records in one traversal.
 * The caller can use native structured cloning for objects with internal state. */
export function cloneFrozenPlain<T extends object>(value: T): Readonly<T> | undefined {
  if (plainCopies.has(value)) return value;
  const copies = new WeakMap<object, object>();
  const copy = (source: unknown, depth = 0): unknown => {
    if (source === null || typeof source !== 'object') {
      if (typeof source === 'symbol' || typeof source === 'function') throw NON_PLAIN_CLONE;
      return source;
    }
    if (depth<=2 && plainCopies.has(source)) return source;
    const previous = copies.get(source);
    if (previous) return previous;
    const array = Array.isArray(source);
    const prototype = Object.getPrototypeOf(source);
    if (prototype !== (array ? Array.prototype : Object.prototype) && prototype !== null) throw NON_PLAIN_CLONE;
    const result = (array ? new Array(source.length) : {}) as Record<string, unknown>;
    copies.set(source, result);
    for (const key of Object.keys(source)) {
      if (key === '__proto__') throw NON_PLAIN_CLONE;
      result[key] = copy((source as Record<string, unknown>)[key],depth+1);
    }
    Object.freeze(result);
    if (depth<=2) plainCopies.add(result);
    deepFrozen.add(result);
    return result;
  };
  try {
    const root = copy(value) as Readonly<T>;
    plainCopies.add(root);
    return root;
  }
  catch (error) { if (error === NON_PLAIN_CLONE) return undefined; throw error; }
}

// Built-in handlers return fresh slice records or descendants from their
// immutable input. Adopt those records directly. Extension modules, unusual
// prototypes and strict validation keep the isolated copy path.
export function adoptSlice<T extends object>(value:T): T | undefined {
  function adopt(v:object, depth:number):boolean {
    if (plainCopies.has(v)) return true;
    const proto=Object.getPrototypeOf(v);
    if (proto!==Object.prototype && proto!==Array.prototype && proto!==null) return false;
    const fields=v as Record<string,unknown>;
    for (const key of Object.keys(fields)) {
      const child=fields[key];
      if (child && typeof child==='object' && !adopt(child,depth+1)) return false;
    }
    Object.freeze(v);
    deepFrozen.add(v);
    if (depth<=2) plainCopies.add(v);
    return true;
  }
  return adopt(value,0) ? value : undefined;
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

/** Materialize a private, mutable settlement graph. The simulation produces
 * plain JSON records. Keep shared references and fall back for unusual inputs. */
export function copySettlement<T extends object>(root:T):T{
  const seen=new Map<object,object>();
  function copy(value:unknown):unknown{
    if(value===null || typeof value!=='object')return value;
    const existing=seen.get(value);
    if(existing)return existing;
    const array=Array.isArray(value);
    if(Object.getPrototypeOf(value)!==(array?Array.prototype:Object.prototype))throw NON_PLAIN_CLONE;
    const target=(array?new Array(value.length):{}) as Record<string,unknown>;
    seen.set(value,target);
    const record=value as Record<string,unknown>;
    for(const k of Object.keys(record)){
      if(k==='__proto__')throw NON_PLAIN_CLONE;
      target[k]=copy(record[k]);
    }
    return target;
  }
  try{return copy(root) as T;}
  catch(err){if(err!==NON_PLAIN_CLONE)throw err;return structuredClone(root);}
}
