import { isPromise } from "./promise.ts";
import type { Func, IsAsync, ParamOf, ReturnTypeUnwrapped } from "./typing.ts";

const reduceHelper = <
  State,
  Element,
  Reducer extends
    | ((_1: State, _2: Element) => State)
    | ((_1: State, _2: Element) => Promise<State>),
>(
  reducer: Reducer,
  s: State,
  xs: Element[],
  firstIndex: number,
): ReturnType<Reducer> => {
  let current = s;
  for (let i = firstIndex; i < xs.length; i++) {
    if (isPromise(current)) {
      return current.then((s) =>
        reduceHelper(reducer, s as State, xs, i)
      ) as ReturnType<Reducer>;
    }
    current = reducer(current, xs[i]) as State;
  }
  return current as ReturnType<Reducer>;
};

/** Reduce an array with an initial state (sync or async reducer). */
// deno-lint-ignore no-explicit-any
export const reduce = <F extends (state: any, element: any) => any>(
  reducer: F,
  initial: () => ReturnTypeUnwrapped<F>,
) =>
(
  xs: Parameters<F>[1][],
): IsAsync<F> extends true ? Promise<ReturnTypeUnwrapped<F>>
  : ReturnTypeUnwrapped<F> =>
  reduceHelper(reducer, initial(), xs, 0) as IsAsync<F> extends true
    ? Promise<ReturnTypeUnwrapped<F>>
    : ReturnTypeUnwrapped<F>;

type ExtremeResult<F extends Func> = IsAsync<F> extends true
  ? Promise<ParamOf<F>>
  : ParamOf<F>;

// Incumbent-key loop for min/max (was reduceHelper: key recomputed 4x/step
// sync, 2x async). Calls: 0 for len<=1, else one per element. Ties: min
// replaces unless bestKey<kx; max replaces iff bestKey<kx (as before).
// Async step: Promise.all([bestKey, kx]), continue with resolved keys.
const extremeByKey = <F extends Func>(
  key: F,
  xs: ParamOf<F>[],
  isMin: boolean,
): ExtremeResult<F> => {
  const loop = (
    i: number,
    best: ParamOf<F>,
    bestKey: unknown,
    hasBestKey: boolean,
  ): unknown => {
    for (let idx = i; idx < xs.length; idx++) {
      const x = xs[idx];
      const bk = hasBestKey ? bestKey : key(best);
      const kx = key(x);
      if (isPromise(bk) || isPromise(kx)) {
        return Promise.all([bk, kx]).then(([rbk, rkx]) => {
          const replace = isMin ? !(rbk < rkx) : rbk < rkx;
          return loop(idx + 1, replace ? x : best, replace ? rkx : rbk, true);
        });
      }
      const replace = isMin ? !(bk < kx) : bk < kx;
      if (replace) {
        best = x;
        bestKey = kx;
      } else {
        bestKey = bk;
      }
      hasBestKey = true;
    }
    return best;
  };
  return loop(1, xs[0], undefined, false) as ExtremeResult<F>;
};

/**
 * Get the minimal element by key function (supports async key).
 * @example
 * min((x:number)=>x)([3,1,2]) // 1
 */
export const min =
  <F extends Func>(key: F) => (xs: ParamOf<F>[]): ExtremeResult<F> =>
    extremeByKey(key, xs, true);

/**
 * Get the maximal element by key function (supports async key).
 * @example
 * max((x:number)=>x)([3,1,2]) // 3
 */
export const max =
  <F extends Func>(key: F) => (xs: ParamOf<F>[]): ExtremeResult<F> =>
    extremeByKey(key, xs, false);
