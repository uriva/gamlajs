import { complement, errorBoundry, pipe } from "./composition.ts";
import { isPromise } from "./promise.ts";
import type { Func, IsAsync, ParamOf } from "./typing.ts";

type ConstrainedTyping<F extends Func> = F extends
  ((value: ParamOf<F>) => value is infer S) ? S[]
  : ParamOf<F>[];

type FilterResult<F extends Func> = true extends IsAsync<F>
  ? Promise<ConstrainedTyping<F>>
  : ConstrainedTyping<F>;

// Direct single-pass loop. This replaces the old
// pipe(map(pairRight(f)), filter-by-second, map(head)) composition, which
// allocated a [value, predicateResult] pair per element and made three
// passes over the array (plus two extra errorBoundry wrappers at
// construction time). Semantics preserved: f is called once per element,
// in order, all calls happen synchronously up front (even on the async
// path, exactly as the old map(pairRight(f)) did), kept elements are those
// with a truthy predicate result, in input order. Only if some predicate
// result -- or some element itself -- is a gamla promise does the loop
// switch to collecting a `tail` and Promise.all-ing it. That switch
// mirrors the old juxt(identity, f) per element exactly: juxt returned
// Promise.all([x, f(x)]) whenever identity's result (x itself) or f's
// result was a promise, so promise-like elements were awaited and their
// rejection rejected the whole filter even when the predicate dropped
// the element. Tail entries are { v } wrappers (or the DROPPED sentinel)
// so the final Promise.all cannot itself assimilate a synchronously kept
// thenable element the way the old pair arrays protected it. Elements
// kept synchronously before the first promise are already in `result`
// and precede the whole tail.
// Kept at module scope so the public `filter` can wrap it in errorBoundry
// exactly as the old inner/outer layers did.
const DROPPED = Symbol("gamla.filter.dropped");

const filterWithoutStack =
  <F extends Func>(f: F) => (xs: ParamOf<F>[]): FilterResult<F> => {
    const result: ParamOf<F>[] = [];
    let tail: unknown[] | null = null;
    for (const x of xs) {
      const check = f(x);
      const promise = isPromise(check);
      const elemPromise = isPromise(x);
      if (tail === null && !promise && !elemPromise) {
        if (check) result.push(x);
      } else {
        if (tail === null) tail = [];
        if (promise || elemPromise) {
          tail.push(
            Promise.all([x, check] as unknown[]).then(([xv, b]) =>
              b ? { v: xv } : DROPPED
            ),
          );
        } else {
          tail.push(check ? { v: x } : DROPPED);
        }
      }
    }
    if (tail === null) return result as unknown as FilterResult<F>;
    return Promise.all(tail).then((resolved) => {
      const kept: ParamOf<F>[] = [...result];
      for (const v of resolved) {
        if (v !== DROPPED) kept.push((v as { v: ParamOf<F> }).v);
      }
      return kept;
    }) as unknown as FilterResult<F>;
  };

/** Filter an array by predicate; supports async and type guards.
 * @example filter((x:number)=>x>1)([1,2,3]) // [2,3]
 */
export const filter = <F extends Func>(f: F): (
  _: ParamOf<F>[],
) => FilterResult<F> => errorBoundry(errorBoundry(filterWithoutStack(f)));

/** Find first element matching predicate (async supported).
 * @example await find(async (x:number)=>x>1)([1,2,3]) // 2
 */
export const find = <F extends Func>(
  predicate: F,
) =>
(xs: ParamOf<F>[]): true extends IsAsync<F> ? Promise<ParamOf<F> | undefined>
  : ParamOf<F> | undefined => {
  const asyncResults: Promise<ParamOf<F>>[] = [];
  for (const x of xs) {
    const result = predicate(x);
    if (isPromise(result)) {
      asyncResults.push(
        result.then((predicateResult) =>
          new Promise((resolve, reject) =>
            predicateResult ? resolve(x) : reject(new Error("failed check"))
          )
        ),
      );
    } else if (result) return x;
  }
  // @ts-ignore ts cannot reason about this. error only in node not in deno.
  return asyncResults.length
    ? Promise.any(asyncResults).catch(() => undefined)
    // @ts-ignore ts cannot reason about this. error only in deno not in node.
    : undefined;
};

/** Remove elements matching predicate.
 * @example remove((x:number)=>x%2===0)([1,2,3]) // [1,3]
 */
export const remove = <F extends Func>(
  f: F,
): true extends IsAsync<F> ? (x: ParamOf<F>[]) => Promise<ParamOf<F>[]>
  : (x: ParamOf<F>[]) => ParamOf<F>[] =>
  // @ts-expect-error compiler cannot infer
  filter(complement(f));

type Primitive = string | number | boolean | null | undefined;

const toContainmentCheck = <T>(xs: T[]): (k: T) => boolean => {
  const set = new Set(xs);
  return (k: T): boolean => set.has(k);
};

/** Intersect arrays by a key function.
 * @example intersectBy((x:{id:number})=>x.id)([[{id:1}],[{id:1},{id:2}]]) // [{id:1}]
 */
export const intersectBy =
  <T>(f: (x: T) => Primitive) => (arrays: T[][]): T[] =>
    arrays.reduce((current, next) =>
      current.filter(pipe(f, toContainmentCheck(next.map(f))))
    );

/** Remove null values from an array and narrow the type.
 * @example removeNulls([1,null,2]) // [1,2]
 */
export const removeNulls = <T>(x: (T | null)[]): Exclude<T, null>[] =>
  x.filter(<T>(x: T | null): x is Exclude<T, null> => x !== null);
