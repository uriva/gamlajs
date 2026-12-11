import { allmap, anymap, concat } from "./array.ts";
import { errorBoundry, identity, pipe } from "./composition.ts";
import { isPromise } from "./promise.ts";
import type {
  AnyAsync,
  CompatibleInputs,
  Func,
  ParamOf,
  ReturnTypeUnwrapped,
  Union,
} from "./typing.ts";

type Results<Functions extends Func[]> = {
  [i in keyof Functions]: ReturnTypeUnwrapped<Functions[i]>;
};

type JuxtOutput<Functions extends Func[]> = Functions extends
  AnyAsync<Functions> ? Promise<Results<Functions>> : Results<Functions>;

// deno-lint-ignore no-explicit-any
type ArrayOfOneOf<T extends any[]> = Union<Union<T>>[];

type AwaitedResults<Fs extends Func[]> = Fs extends
  [infer First extends Func, ...infer Rest extends Func[]]
  ? [ReturnTypeUnwrapped<First>, ...AwaitedResults<Rest>]
  : [];

type juxtCatOutput<Functions extends Func[]> = Functions extends
  AnyAsync<Functions> ? Promise<ArrayOfOneOf<AwaitedResults<Functions>>>
  : ArrayOfOneOf<Results<Functions>>;

/** Apply multiple functions to the same input(s) and collect results. */
export const juxt =
  <Fs extends Func[], Args extends unknown[] = Parameters<Fs[0]>>(
    ...fs: CompatibleInputs<Fs, Args>
  ) =>
  (...x: Args): JuxtOutput<Fs> => {
    const result = [];
    let anyAsync = false;
    for (const f of fs) {
      result.push(f(...x));
      anyAsync = anyAsync || isPromise(result[result.length - 1]);
    }
    // @ts-expect-error reason=ts does not understand me :_(
    return anyAsync ? Promise.all(result) : result;
  };

type PairOut<A, R> = R extends Promise<infer PR> ? Promise<[A, PR]> : [A, R];

/** Pair input with f(input) on the right. */
export const pairRight = <A, R>(f: (a: A) => R) => (a: A): PairOut<A, R> =>
  juxt(identity<A>, f)(a) as unknown as PairOut<A, R>;

/** Pair f(input) with input on the right. */
export const pairLeft = <A, R>(f: (a: A) => R) => (a: A): PairOut<A, R> =>
  juxt(f, identity<A>)(a) as unknown as PairOut<A, R>;

/** Map an array of inputs by a parallel array of functions. */
export const stack = <Functions extends Func[]>(
  ...functions: Functions
): (
  _: { [i in keyof Functions]: ParamOf<Functions[i]> },
) => JuxtOutput<Functions> => {
  // Apply stage under its own errorBoundry (builder frame: see filter).
  const buildApply = () =>
    errorBoundry((pairs: [Func, unknown][]) => {
      const results: unknown[] = [];
      for (const [f, x] of pairs) {
        results.push(f(x));
      }
      let anyPromise = false;
      for (const r of results) {
        if (isPromise(r)) {
          anyPromise = true;
          break;
        }
      }
      return anyPromise ? Promise.all(results) : results;
    });
  const applyPairs = buildApply();
  // Outer layer. Pair-build: both lengths read once (Math.min:
  // NaN->none, fractional i<min), functions[i] before values[i], all
  // values read before any f call. Throws here: 1 suffix; f: 2.
  const buildOuter = () =>
    errorBoundry(
      (values: { [i in keyof Functions]: ParamOf<Functions[i]> }) => {
        const minLen = Math.min(
          functions.length,
          (values as { length: unknown }).length as number,
        );
        const pairs: [Func, unknown][] = [];
        for (let i = 0; i < minLen; i++) {
          pairs.push([
            functions[i]!,
            (values as Record<number, unknown>)[i],
          ]);
        }
        return applyPairs(pairs);
      },
    );
  return buildOuter() as unknown as (
    _: { [i in keyof Functions]: ParamOf<Functions[i]> },
  ) => JuxtOutput<Functions>;
};

/** Apply multiple functions and then concat their results. */
export const juxtCat = <
  Fs extends Func[],
  Args extends unknown[] = Parameters<Fs[0]>,
>(...fs: CompatibleInputs<Fs, Args>): (..._: Args) => juxtCatOutput<Fs> =>
  // @ts-expect-error too complex
  pipe(juxt(...fs), concat);

/** True if all functions return truthy for the same args. */
export const alljuxt = <Fs extends Func[]>(
  ...fs: Fs
) =>
(
  ...xs: Parameters<Fs[0]>
): Fs extends AnyAsync<Fs> ? Promise<boolean> : boolean =>
  // @ts-expect-error cannot infer
  allmap((f) => f(...xs))(fs);

/** True if any function returns truthy for the same args. */
export const anyjuxt = <Fs extends Func[]>(
  ...fs: Fs
) =>
(
  ...xs: Parameters<Fs[0]>
): Fs extends AnyAsync<Fs> ? Promise<boolean> : boolean =>
  // @ts-expect-error cannot infer
  anymap((f) => f(...xs))(fs);
