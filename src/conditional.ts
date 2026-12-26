import type { AnyAsync, Func, ParamOf, ReturnTypeUnwrapped } from "./typing.ts";

import { isPromise } from "./promise.ts";

/** Branch execution by predicate; supports async transparently. */
export const ifElse =
  <Predicate extends Func, If extends Func, Else extends Func>(
    predicate: Predicate,
    fTrue: If,
    fFalse: Else,
  ) =>
  (
    ...x: Parameters<Predicate>
  ): [Predicate, If, Else] extends AnyAsync<[Predicate, If, Else]>
    ? Promise<ReturnTypeUnwrapped<If> | ReturnTypeUnwrapped<Else>>
    : ReturnType<If> | ReturnType<Else> => {
    const result = predicate(...x);
    return isPromise(result)
      // @ts-ignore ts cannot reason about this, error only in deno not in node.
      ? result.then((predicateResult) =>
        predicateResult ? fTrue(...x) : fFalse(...x)
      )
      : result
      ? fTrue(...x)
      : fFalse(...x);
  };

type WhenUnless<Predicate extends Func, Resolver extends Func> = (
  ...params: Parameters<Predicate>
) => true extends AnyAsync<[Predicate, Resolver]>
  ? Promise<ParamOf<Predicate> | ReturnTypeUnwrapped<Resolver>>
  : ParamOf<Predicate> | ReturnType<Resolver>;

/** Return input unless predicate is true, otherwise apply fFalse. */
export const unless = <F extends Func, G extends Func>(
  predicate: F,
  fFalse: G,
): WhenUnless<F, G> => ifElse(predicate, (...x: Parameters<F>) => x[0], fFalse);

/** Apply fTrue only when predicate holds, else return input. */
export const when = <F extends Func, G extends Func>(
  predicate: F,
  fTrue: G,
): WhenUnless<F, G> => ifElse(predicate, fTrue, (...x: Parameters<F>) => x[0]);

type ReturnTypeOfSecondOfElements<Fs extends [Func, Func][]> = {
  [K in keyof Fs]: ReturnType<Fs[K][1]>;
}[number];

/** Choose the first matching [predicate, resolver]. */
export const cond = <Fss extends [Func, Func][]>(
  predicatesAndResolvers: Fss,
): (...x: Parameters<Fss[0][0]>) => ReturnTypeOfSecondOfElements<Fss> => {
  const len = predicatesAndResolvers.length;
  const preds = predicatesAndResolvers.map(([p]) => p);
  const resolvers = predicatesAndResolvers.map(([, r]) => r);

  const runMulti = (
    x: unknown[],
  ): ReturnTypeOfSecondOfElements<Fss> => {
    let match: Func | undefined;
    let pending: [number, Promise<unknown>][] | null = null;
    for (let i = 0; i < len; i++) {
      const r = preds[i](...x);
      if (isPromise(r)) {
        if (match === undefined) (pending ??= []).push([i, r]);
      } else if (r && match === undefined) {
        match = resolvers[i];
        if (!pending) return match(...x);
      }
    }
    if (!pending) return (match as Func)(...x);
    return Promise.all(pending.map(([, p]) => p)).then((vals) => {
      for (let k = 0; k < vals.length; k++) {
        if (vals[k]) return resolvers[pending![k][0]](...x);
      }
      return (match as Func)(...x);
    }) as ReturnTypeOfSecondOfElements<Fss>;
  };

  return function (a?: unknown): ReturnTypeOfSecondOfElements<Fss> {
    if (arguments.length !== 1) {
      const args = new Array(arguments.length);
      for (let i = 0; i < args.length; i++) args[i] = arguments[i];
      return runMulti(args);
    }
    let match: Func | undefined;
    let pending: [number, Promise<unknown>][] | null = null;
    for (let i = 0; i < len; i++) {
      const r = preds[i](a);
      if (isPromise(r)) {
        if (match === undefined) (pending ??= []).push([i, r]);
      } else if (r && match === undefined) {
        match = resolvers[i];
        if (!pending) return match(a);
      }
    }
    if (!pending) return (match as Func)(a);
    return Promise.all(pending.map(([, p]) => p)).then((vals) => {
      for (let k = 0; k < vals.length; k++) {
        if (vals[k]) return resolvers[pending![k][0]](a);
      }
      return (match as Func)(a);
    }) as ReturnTypeOfSecondOfElements<Fss>;
  } as unknown as (
    ...x: Parameters<Fss[0][0]>
  ) => ReturnTypeOfSecondOfElements<Fss>;
};

/** Like cond but evaluates predicates lazily one by one. */
export const lazyCond = <Fss extends [Func, Func][]>(
  predicatesAndResolvers: Fss,
): (...args: Parameters<Fss[0][0]>) => ReturnTypeOfSecondOfElements<Fss> => {
  const len = predicatesAndResolvers.length;
  const preds = predicatesAndResolvers.map(([p]) => p);
  const resolvers = predicatesAndResolvers.map(([, r]) => r);

  const runMultiFrom = (
    start: number,
    args: unknown[],
  ): ReturnTypeOfSecondOfElements<Fss> => {
    for (let i = start; i < len; i++) {
      const result = preds[i](...args);
      if (isPromise(result)) {
        return result.then((awaited) =>
          awaited ? resolvers[i](...args) : runMultiFrom(i + 1, args)
        ) as ReturnTypeOfSecondOfElements<Fss>;
      }
      if (result) return resolvers[i](...args);
    }
    throw new Error("Fallen through last condition");
  };

  const runUnaryFrom = (
    start: number,
    a: unknown,
  ): ReturnTypeOfSecondOfElements<Fss> => {
    for (let i = start; i < len; i++) {
      const result = preds[i](a);
      if (isPromise(result)) {
        return result.then((awaited) =>
          awaited ? resolvers[i](a) : runUnaryFrom(i + 1, a)
        ) as ReturnTypeOfSecondOfElements<Fss>;
      }
      if (result) return resolvers[i](a);
    }
    throw new Error("Fallen through last condition");
  };

  return function (a?: unknown): ReturnTypeOfSecondOfElements<Fss> {
    if (arguments.length === 1) return runUnaryFrom(0, a);
    const args = new Array(arguments.length);
    for (let i = 0; i < args.length; i++) args[i] = arguments[i];
    return runMultiFrom(0, args);
  } as unknown as (
    ...args: Parameters<Fss[0][0]>
  ) => ReturnTypeOfSecondOfElements<Fss>;
};
