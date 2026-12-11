import type { IsAsync, Unary, UnaryFnUntyped } from "./typing.ts";
import { errorBoundry } from "./composition.ts";
import { isPromise } from "./promise.ts";

const mapWithoutStack = <F extends UnaryFnUntyped>(f: F) =>
(
  xs: Parameters<F>[0][],
): true extends IsAsync<F> ? Promise<Awaited<ReturnType<F>>[]>
  : ReturnType<F>[] => {
  const results: ReturnType<F>[] = [];
  if (Array.isArray(xs)) {
    // Preallocated indexed loop replacing the push/for-of loop (iterator
    // protocol per element + growth copies). Length is re-read every
    // iteration and elements are read by index, mirroring ArrayIterator
    // behaviour when f mutates xs mid-loop (appends are visited, holes
    // read as undefined, shrink stops the loop); results.length = i
    // drops preallocated trailing holes if xs shrank.
    results.length = xs.length;
    let i = 0;
    for (; i < xs.length; i++) {
      results[i] = f(xs[i]);
    }
    results.length = i;
  } else {
    // Non-array iterables (typed by the signature as arrays, but the old
    // for-of loop accepted any iterable at runtime): same push loop.
    for (const x of xs as unknown as Iterable<Parameters<F>[0]>) {
      results.push(f(x));
    }
  }
  // Promise scan deferred until after ALL f calls, breaking at the first
  // promise -- the old results.some(isPromise) access pattern and timing
  // (result getters are not observed interleaved with f calls).
  let anyPromise = false;
  for (const r of results) {
    if (isPromise(r)) {
      anyPromise = true;
      break;
    }
  }
  // @ts-expect-error ts cannot reason about this dynamic ternary
  return anyPromise ? Promise.all(results) : results;
};

/**
 * Map over an array with a function, auto-flattening Promises.
 * @example
 * await map(async (x:number)=>x+1)([1,2]) // [2,3]
 */
export const map: typeof mapWithoutStack = (...fs) =>
  errorBoundry(mapWithoutStack(...fs));

/**
 * Run a function for each element (collects pending Promises if returned).
 * @example
 * await each(async (x:number)=>console.log(x))([1,2])
 */
export const each = <F extends UnaryFnUntyped>(f: F) =>
(
  xs: Parameters<F>[0][],
): true extends IsAsync<F> ? Promise<void> : void => {
  const results = [];
  for (const x of xs) {
    const result = f(x);
    if (isPromise(result)) results.push(result);
  }
  if (results.length) {
    return Promise.all(results).then() as unknown as true extends IsAsync<F>
      ? Promise<void>
      : void;
  }
  return undefined as unknown as true extends IsAsync<F> ? Promise<void> : void;
};

// Array.prototype.concat spreadability: @@isConcatSpreadable if present
// (HasProperty then Get, as in the spec), else Array.isArray.
const isConcatSpreadable = (b: unknown): boolean => {
  if (b === null || (typeof b !== "object" && typeof b !== "function")) {
    return false;
  }
  if (!(Symbol.isConcatSpreadable in b)) return Array.isArray(b);
  return !!(b as { [Symbol.isConcatSpreadable]?: unknown })[
    Symbol.isConcatSpreadable
  ];
};

// Append every chunk into one fresh array in a single pass. Replaces the
// old reduce((a, b) => a.concat(b), () => []) fold, which re-copied the
// whole accumulator for every chunk (O(total^2) copying). Concat
// semantics preserved per chunk: spreadable chunks contribute indexed
// elements 0..length-1 with holes preserved (missing index -> length
// grows without a slot, exactly what concat produces); non-spreadable
// chunks (non-arrays without the flag, arrays with the flag false) are
// appended whole.
const flattenChunks = (chunks: unknown[]): unknown[] => {
  const result: unknown[] = [];
  for (const chunk of chunks) {
    if (!isConcatSpreadable(chunk)) {
      result.push(chunk);
      continue;
    }
    const rawLength = (chunk as { length: unknown }).length;
    const len = Math.max(0, Math.floor(Number(rawLength)) || 0);
    for (let i = 0; i < len; i++) {
      if (i in (chunk as object)) {
        result.push((chunk as Record<number, unknown>)[i]);
      } else {
        result.length += 1;
      }
    }
  }
  return result;
};

/**
 * Map and flatten one level (map then concat).
 * @example
 * mapCat((x:number)=>[x,x])([1,2]) // [1,1,2,2]
 */
export const mapCat = <T, G>(f: Unary<T, G>) => {
  // Phase 1 (collect): f called once per element, in order, all calls
  // synchronous up front -- exactly the old map(f) phase, including its
  // errorBoundry layer. If any result is a gamla promise, Promise.all
  // over the collected results (assimilating thenables as map did).
  // Chunk REFERENCES are collected and only read in phase 2, so a chunk
  // array mutated by a later f call (shared/mutated chunk) is read with
  // its final contents, as the old map-then-concat timing did.
  const collectMapped = errorBoundry((xs: T[]) => {
    const mapped: unknown[] = [];
    for (const x of xs) {
      mapped.push(f(x));
    }
    // Deferred scan, as in mapWithoutStack above (old map phase used
    // results.some(isPromise) after collecting all results).
    let anyPromise = false;
    for (const r of mapped) {
      if (isPromise(r)) {
        anyPromise = true;
        break;
      }
    }
    return anyPromise ? Promise.all(mapped) : mapped;
  });
  // Phase 2 (flatten) sits OUTSIDE collectMapped's errorBoundry and
  // inside the outer one (the old pipe layer): f throws/rejects get two
  // location suffixes (map + pipe layers), flatten-phase throws get one
  // (pipe layer) -- suffix counts of the old composition.
  return errorBoundry((xs: T[]): G => {
    const mapped = collectMapped(xs);
    return (isPromise(mapped)
      ? mapped.then((subs) => flattenChunks(subs))
      : flattenChunks(mapped)) as G;
  });
};
