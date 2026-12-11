import type { IsAsync, Unary, UnaryFnUntyped } from "./typing.ts";
import { errorBoundry } from "./composition.ts";
import { isPromise } from "./promise.ts";

const mapWithoutStack = <F extends UnaryFnUntyped>(f: F) =>
(
  xs: Parameters<F>[0][],
): true extends IsAsync<F> ? Promise<Awaited<ReturnType<F>>[]>
  : ReturnType<F>[] => {
  const results = [];
  for (const x of xs) {
    results.push(f(x));
  }
  // @ts-expect-error ts cannot reason about this dynamic ternary
  return results.some(isPromise) ? Promise.all(results) : results;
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
    let anyPromise = false;
    for (const x of xs) {
      const r = f(x);
      if (isPromise(r)) anyPromise = true;
      mapped.push(r);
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
