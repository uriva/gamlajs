import { complement, errorBoundry, pipe } from "./composition.ts";
import { isPromise } from "./promise.ts";
import type { Func, IsAsync, ParamOf } from "./typing.ts";

type ConstrainedTyping<F extends Func> = F extends
  ((value: ParamOf<F>) => value is infer S) ? S[]
  : ParamOf<F>[];

type FilterResult<F extends Func> = true extends IsAsync<F>
  ? Promise<ConstrainedTyping<F>>
  : ConstrainedTyping<F>;

// Single-pass loop. f: once/element, in order, all sync up front. Tail
// entry is Promise.all([x, f(x)]) iff isPromise(x)||isPromise(f(x));
// {v}/DROPPED entries shield sync-kept thenables from assimilation in
// the final Promise.all. Double errorBoundry: f errors get 2 suffixes.
// Sentinel: a Symbol equals no element value, so kept undefined/null survive.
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
// Builder frames: suffix locations land in this module (distinct lines).
const filterInner = <F extends Func>(f: F) => errorBoundry(f);
const filterOuter = <F extends Func>(f: F) => errorBoundry(filterInner(f));
export const filter = <F extends Func>(f: F): (
  _: ParamOf<F>[],
) => FilterResult<F> => filterOuter(filterWithoutStack(f));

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
