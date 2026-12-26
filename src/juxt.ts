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
    const len = fs.length;
    const result = new Array(len);
    let anyAsync = false;
    for (let i = 0; i < len; i++) {
      const r = fs[i](...x);
      result[i] = r;
      if (!anyAsync && isPromise(r)) anyAsync = true;
    }
    // @ts-expect-error reason=ts does not understand me :_(
    return anyAsync ? Promise.all(result) : result;
  };

type PairOut<A, R> = R extends Promise<infer PR> ? Promise<[A, PR]> : [A, R];

/** Pair input with f(input) on the right. */
export const pairRight = <A, R>(f: (a: A) => R) => (a: A): PairOut<A, R> => {
  const r = f(a);
  return (isPromise(a) || isPromise(r)
    ? Promise.all([a, r])
    : [a, r]) as unknown as PairOut<A, R>;
};

/** Pair f(input) with input on the right. */
export const pairLeft = <A, R>(f: (a: A) => R) => (a: A): PairOut<A, R> => {
  const r = f(a);
  return (isPromise(r) || isPromise(a)
    ? Promise.all([r, a])
    : [r, a]) as unknown as PairOut<A, R>;
};

/** Map an array of inputs by a parallel array of functions. */
export const stack = <Functions extends Func[]>(
  ...functions: Functions
): (
  _: { [i in keyof Functions]: ParamOf<Functions[i]> },
) => JuxtOutput<Functions> =>
  errorBoundry(
    (values: { [i in keyof Functions]: ParamOf<Functions[i]> }) => {
      // Read all inputs before calling any function (handles mutation).
      const minLen = Math.min(
        functions.length,
        (values as { length: unknown }).length as number,
      );
      const count = minLen > 0 ? Math.ceil(minLen) : 0;
      const inputs = new Array(count);
      for (let i = 0; i < count; i++) {
        inputs[i] = (values as Record<number, unknown>)[i];
      }
      const results = new Array(count);
      for (let i = 0; i < count; i++) {
        const f = functions[i]!;
        results[i] = f(inputs[i]);
      }
      let anyPromise = false;
      for (const r of results) {
        if (isPromise(r)) {
          anyPromise = true;
          break;
        }
      }
      return anyPromise ? Promise.all(results) : results;
    },
  ) as unknown as (
    _: { [i in keyof Functions]: ParamOf<Functions[i]> },
  ) => JuxtOutput<Functions>;

/** Apply multiple functions and then concat their results. */
export const juxtCat = <
  Fs extends Func[],
  Args extends unknown[] = Parameters<Fs[0]>,
>(...fs: CompatibleInputs<Fs, Args>): (..._: Args) => juxtCatOutput<Fs> =>
  // @ts-expect-error too complex
  pipe(juxt(...fs), concat);

const ANYJUXT_FS = Symbol("gamla.anyjuxt");
const ALLJUXT_FS = Symbol("gamla.alljuxt");

const flattenTagged = (fs: Func[], tag: symbol): Func[] => {
  const flat: Func[] = [];
  for (const f of fs) {
    const inner = (f as unknown as Record<symbol, Func[] | undefined>)[tag];
    if (inner) flat.push(...inner);
    else flat.push(f);
  }
  return flat;
};

// Build a short-circuiting sync/async predicate combinator (anyjuxt/alljuxt).
// Unrolling small arities on the unary fast-path keeps predicate call sites
// monomorphic so V8 can inline them; multi-arg and async fall back cleanly.
const makeJuxtPredicate = (
  rawFs: Func[],
  tag: symbol,
  shortOn: boolean,
  resolveAsync: (promises: Promise<unknown>[]) => Promise<boolean>,
): Func => {
  const flat = flattenTagged(rawFs, tag);
  const len = flat.length;

  const asyncTail = (
    firstPromise: Promise<unknown>,
    start: number,
    args: unknown[],
  ): boolean | Promise<boolean> => {
    const promises: Promise<unknown>[] = [firstPromise];
    for (let i = start; i < len; i++) {
      const r = flat[i](...args);
      if (isPromise(r)) promises.push(r);
      else if (Boolean(r) === shortOn) return shortOn;
    }
    return resolveAsync(promises);
  };

  const runMulti = (args: unknown[]): boolean | Promise<boolean> => {
    for (let i = 0; i < len; i++) {
      const r = flat[i](...args);
      if (isPromise(r)) return asyncTail(r, i + 1, args);
      if (Boolean(r) === shortOn) return shortOn;
    }
    return !shortOn;
  };

  let fn: Func;
  if (len === 0) {
    fn = () => !shortOn;
  } else if (len === 1) {
    const f0 = flat[0];
    fn = function (a?: unknown) {
      if (arguments.length !== 1) {
        const args = new Array(arguments.length);
        for (let i = 0; i < args.length; i++) args[i] = arguments[i];
        return runMulti(args);
      }
      const r = f0(a);
      return isPromise(r) ? asyncTail(r, 1, [a]) : Boolean(r);
    };
  } else if (len === 2) {
    const [f0, f1] = flat;
    fn = function (a?: unknown) {
      if (arguments.length !== 1) {
        const args = new Array(arguments.length);
        for (let i = 0; i < args.length; i++) args[i] = arguments[i];
        return runMulti(args);
      }
      let r = f0(a);
      if (isPromise(r)) return asyncTail(r, 1, [a]);
      if (Boolean(r) === shortOn) return shortOn;
      r = f1(a);
      return isPromise(r) ? asyncTail(r, 2, [a]) : Boolean(r);
    };
  } else if (len === 3) {
    const [f0, f1, f2] = flat;
    fn = function (a?: unknown) {
      if (arguments.length !== 1) {
        const args = new Array(arguments.length);
        for (let i = 0; i < args.length; i++) args[i] = arguments[i];
        return runMulti(args);
      }
      let r = f0(a);
      if (isPromise(r)) return asyncTail(r, 1, [a]);
      if (Boolean(r) === shortOn) return shortOn;
      r = f1(a);
      if (isPromise(r)) return asyncTail(r, 2, [a]);
      if (Boolean(r) === shortOn) return shortOn;
      r = f2(a);
      return isPromise(r) ? asyncTail(r, 3, [a]) : Boolean(r);
    };
  } else if (len === 4) {
    const [f0, f1, f2, f3] = flat;
    fn = function (a?: unknown) {
      if (arguments.length !== 1) {
        const args = new Array(arguments.length);
        for (let i = 0; i < args.length; i++) args[i] = arguments[i];
        return runMulti(args);
      }
      let r = f0(a);
      if (isPromise(r)) return asyncTail(r, 1, [a]);
      if (Boolean(r) === shortOn) return shortOn;
      r = f1(a);
      if (isPromise(r)) return asyncTail(r, 2, [a]);
      if (Boolean(r) === shortOn) return shortOn;
      r = f2(a);
      if (isPromise(r)) return asyncTail(r, 3, [a]);
      if (Boolean(r) === shortOn) return shortOn;
      r = f3(a);
      return isPromise(r) ? asyncTail(r, 4, [a]) : Boolean(r);
    };
  } else if (len === 5) {
    const [f0, f1, f2, f3, f4] = flat;
    fn = function (a?: unknown) {
      if (arguments.length !== 1) {
        const args = new Array(arguments.length);
        for (let i = 0; i < args.length; i++) args[i] = arguments[i];
        return runMulti(args);
      }
      let r = f0(a);
      if (isPromise(r)) return asyncTail(r, 1, [a]);
      if (Boolean(r) === shortOn) return shortOn;
      r = f1(a);
      if (isPromise(r)) return asyncTail(r, 2, [a]);
      if (Boolean(r) === shortOn) return shortOn;
      r = f2(a);
      if (isPromise(r)) return asyncTail(r, 3, [a]);
      if (Boolean(r) === shortOn) return shortOn;
      r = f3(a);
      if (isPromise(r)) return asyncTail(r, 4, [a]);
      if (Boolean(r) === shortOn) return shortOn;
      r = f4(a);
      return isPromise(r) ? asyncTail(r, 5, [a]) : Boolean(r);
    };
  } else {
    fn = (...xs: unknown[]) => runMulti(xs);
  }

  (fn as unknown as Record<symbol, Func[]>)[tag] = flat;
  return fn;
};

/** True if all functions return truthy for the same args. */
export const alljuxt = <Fs extends Func[]>(
  ...fs: Fs
): (
  ...xs: Parameters<Fs[0]>
) => Fs extends AnyAsync<Fs> ? Promise<boolean> : boolean =>
  makeJuxtPredicate(
    fs,
    ALLJUXT_FS,
    false,
    allmap(identity) as unknown as (
      promises: Promise<unknown>[],
    ) => Promise<boolean>,
  ) as (
    ...xs: Parameters<Fs[0]>
  ) => Fs extends AnyAsync<Fs> ? Promise<boolean> : boolean;

/** True if any function returns truthy for the same args. */
export const anyjuxt = <Fs extends Func[]>(
  ...fs: Fs
): (
  ...xs: Parameters<Fs[0]>
) => Fs extends AnyAsync<Fs> ? Promise<boolean> : boolean =>
  makeJuxtPredicate(
    fs,
    ANYJUXT_FS,
    true,
    anymap(identity) as unknown as (
      promises: Promise<unknown>[],
    ) => Promise<boolean>,
  ) as (
    ...xs: Parameters<Fs[0]>
  ) => Fs extends AnyAsync<Fs> ? Promise<boolean> : boolean;
