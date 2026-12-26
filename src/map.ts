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
    // Indexed loop, length re-read per iteration (appends during f are
    // visited, shrink stops); trim preallocated holes if xs shrank.
    results.length = xs.length;
    let i = 0;
    for (; i < xs.length; i++) {
      results[i] = f(xs[i]);
    }
    results.length = i;
  } else {
    // Non-array iterables: push loop.
    for (const x of xs as unknown as Iterable<Parameters<F>[0]>) {
      results.push(f(x));
    }
  }
  // Deferred promise scan: after all f calls, break at first promise.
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
  let results: Promise<unknown>[] | null = null;
  for (const x of xs) {
    const result = f(x);
    if (isPromise(result)) (results ??= []).push(result);
  }
  if (results) {
    return Promise.all(results).then() as unknown as true extends IsAsync<F>
      ? Promise<void>
      : void;
  }
  return undefined as unknown as true extends IsAsync<F> ? Promise<void> : void;
};

// Array.prototype.concat spreadability (ES IsConcatSpreadable):
// @@isConcatSpreadable if defined, else Array.isArray.
const isConcatSpreadable = (b: unknown): boolean => {
  if (b === null || (typeof b !== "object" && typeof b !== "function")) {
    return false;
  }
  const spreadable = (b as { [Symbol.isConcatSpreadable]?: unknown })[
    Symbol.isConcatSpreadable
  ];
  return spreadable !== undefined ? Boolean(spreadable) : Array.isArray(b);
};

// One-pass flatten. Concat semantics: spreadable chunks copied by
// index with holes preserved; non-spreadable chunks appended whole.
const flattenChunks = (chunks: unknown[]): unknown[] => {
  const result: unknown[] = [];
  for (const chunk of chunks) {
    if (!isConcatSpreadable(chunk)) {
      result.push(chunk);
      continue;
    }
    const rawLength = (chunk as { length: unknown }).length;
    const num = Math.floor(rawLength as number);
    const len = num > 0 ? num : 0;
    if (len > 0xffffffff - result.length) {
      throw new RangeError("Invalid array length");
    }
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
export const mapCat = <T, G>(f: Unary<T, G>): (xs: T[]) => G =>
  errorBoundry((xs: T[]): G => {
    const mapped: unknown[] = [];
    for (const x of xs) {
      mapped.push(f(x));
    }
    let anyPromise = false;
    for (const r of mapped) {
      if (isPromise(r)) {
        anyPromise = true;
        break;
      }
    }
    return (anyPromise
      ? Promise.all(mapped).then(flattenChunks)
      : flattenChunks(mapped)) as G;
  });
