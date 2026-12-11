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
    const len = Math.max(0, Math.floor(rawLength as number) || 0);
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
  // Collect: all f calls sync up front; chunk refs read only in flatten
  // (shared-chunk mutations by later f calls stay visible). Promise.all
  // if any result isPromise.
  const buildCollect = () =>
    errorBoundry((xs: T[]) => {
      const mapped: unknown[] = [];
      for (const x of xs) {
        mapped.push(f(x));
      }
      // Deferred scan as in mapWithoutStack.
      let anyPromise = false;
      for (const r of mapped) {
        if (isPromise(r)) {
          anyPromise = true;
          break;
        }
      }
      return anyPromise ? Promise.all(mapped) : mapped;
    });
  const collectMapped = buildCollect();
  // Flatten outside collect's errorBoundry, inside outer: f errors
  // 2 suffixes, flatten errors 1.
  const buildOuter = () =>
    errorBoundry((xs: T[]): G => {
      const mapped = collectMapped(xs);
      return (isPromise(mapped)
        ? mapped.then((subs) => flattenChunks(subs))
        : flattenChunks(mapped)) as G;
    });
  return buildOuter();
};
