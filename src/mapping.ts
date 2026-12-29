import { head } from "./array.ts";
import { pipe } from "./composition.ts";
import { filter } from "./filter.ts";
import { map } from "./map.ts";
import { isPromise } from "./promise.ts";
import { reduce } from "./reduce.ts";
import type {
  AsyncFunction as _AsyncFunction,
  ElementOf,
  Func,
  IsAsync,
  ParamOf,
  Reducer,
  ReturnTypeUnwrapped,
  Unary,
  UnaryAsync,
} from "./typing.ts";

/** Wrap value into an object with a given key. */
export const wrapObject = <V>(key: string) => (value: V) => ({ [key]: value });

type Primitive = string | number | symbol;

const setOwn = <K extends Primitive, V>(
  obj: Record<K, V>,
  key: K,
  value: V,
) => {
  if (key === "__proto__") {
    Object.defineProperty(obj, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  } else {
    obj[key] = value;
  }
};

/** Group by multiple keys with a reducer. */
export const groupByManyReduce = <T, S, K extends Primitive>(
  keys: (_: T) => K[],
  reducer: Reducer<T, S>,
  initial: () => S,
) =>
(it: T[]): Record<K, S> => {
  const result = {} as Record<K, S>;
  for (const x of it) {
    for (const key of keys(x)) {
      setOwn(
        result,
        key,
        reducer(Object.hasOwn(result, key) ? result[key] : initial(), x),
      );
    }
  }
  return result;
};

/** Count occurrences of values in an array. */
export const count: <T extends string | number | symbol>(
  xs: T[],
) => Record<T, number> = reduce(
  <T extends string | number | symbol>(
    counts: Record<T, number>,
    element: T,
  ): Record<T, number> => {
    setOwn(
      counts,
      element,
      (Object.hasOwn(counts, element) ? counts[element] : 0) + 1,
    );
    return counts;
  },
  () => ({}),
);

/** Group by a single key with a reducer. */
export const groupByReduce = <T, S, K extends Primitive>(
  key: (_: T) => K,
  reducer: Reducer<T, S>,
  initial: () => S,
): (_: T[]) => Record<K, S> =>
(it: T[]): Record<K, S> => {
  const result = {} as Record<K, S>;
  for (let i = 0; i < it.length; i++) {
    const x = it[i];
    const k = key(x);
    setOwn(
      result,
      k,
      reducer(Object.hasOwn(result, k) ? result[k] : initial(), x),
    );
  }
  return result;
};

/** Group by multiple keys into arrays. */
export const groupByMany = <T, K extends Primitive>(
  keys: (_: T) => K[],
): (xs: T[]) => Record<K, T[]> =>
  groupByManyReduce(
    keys,
    (s: T[], x: T) => {
      s.push(x);
      return s;
    },
    () => [],
  );

/** Add or overwrite an entry in an object. */
export const addEntry =
  <Object, Value>(key: Primitive, value: Value) => (obj: Object) => ({
    ...obj,
    [key]: value,
  });

/** Group by a key into arrays. */
export const groupBy = <T, K extends Primitive>(
  f: Unary<T, K>,
): (xs: T[]) => Record<K, T[]> =>
  groupByReduce<T, T[], K>(
    f,
    (s: T[], x: T) => {
      s.push(x);
      return s;
    },
    () => [],
  );

type Node = Primitive;
type Edge = [Node, Node];
/** Convert edge list into an adjacency map. */
export const edgesToGraph: (xs: Edge[]) => Record<Node, Set<Node>> =
  groupByReduce<Edge, Set<Node>, Node>(
    head,
    <Node, Edge extends [Node, Node]>(s: Set<Node>, [_, destination]: Edge) => {
      s.add(destination);
      return s;
    },
    () => new Set(),
  );

const onEntries = <
  // deno-lint-ignore no-explicit-any
  F extends (kvs: [any, any][]) => [any, any][] | Promise<[any, any][]>,
>(
  transformation: F,
): (
  Obj: Record<
    ElementOf<ParamOf<F>>[0],
    ElementOf<ParamOf<F>>[1]
  >,
) => IsAsync<F> extends true ? Promise<
    Record<
      ElementOf<Awaited<ReturnType<F>>>[0],
      ElementOf<Awaited<ReturnType<F>>>[1]
    >
  >
  : Record<
    ElementOf<Awaited<ReturnType<F>>>[0],
    ElementOf<Awaited<ReturnType<F>>>[1]
  > =>
  // @ts-expect-error: too hard
  pipe(
    Object.entries,
    // @ts-expect-error: too hard
    transformation,
    Object.fromEntries,
  );

/** Map over object entries using a key/value transforming function. */
export const entryMap: Func = pipe(map, onEntries) as unknown as Func;

/** Filter object entries by a predicate over [key,value]. */
export const entryFilter: Func = pipe(filter, onEntries) as unknown as Func;

type RecordKey = string | number | symbol;
type EntryMap<
  F extends Func,
  OldKey extends RecordKey,
  OldValue,
  NewKey extends RecordKey,
  NewValue,
> = (
  obj: Record<OldKey, OldValue>,
) => true extends IsAsync<F> ? Promise<Record<NewKey, NewValue>>
  : Record<NewKey, NewValue>;

type EntryFilter<F extends Func, Key extends RecordKey, Value> = (
  obj: Record<Key, Value>,
) => true extends IsAsync<F> ? Awaited<Record<Key, Value>>
  : Record<Key, Value>;

const mapRecordEntries = (
  keys: string[],
  valueAt: (i: number) => unknown,
): Record<string, unknown> | Promise<Record<string, unknown>> => {
  const out: Record<string, unknown> = {};
  let promises: [number, Promise<unknown>][] | null = null;
  for (let i = 0; i < keys.length; i++) {
    const v = valueAt(i);
    if (isPromise(v)) {
      (promises ??= []).push([i, v]);
    } else {
      setOwn(out, keys[i], v);
    }
  }
  if (!promises) return out;
  return Promise.all(promises.map(([, p]) => p)).then((resolved) => {
    const ordered: Record<string, unknown> = {};
    let pi = 0;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      setOwn(
        ordered,
        k,
        pi < promises!.length && promises![pi][0] === i
          ? resolved[pi++]
          : out[k],
      );
    }
    return ordered;
  });
};

const filterRecord = (
  obj: Record<string, unknown>,
  checkEntry: (key: string, val: unknown) => unknown,
): Record<string, unknown> | Promise<Record<string, unknown>> => {
  const keys = Object.keys(obj);
  const result: Record<string, unknown> = {};
  let checks: unknown[] | null = null;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = obj[k];
    const keep = checkEntry(k, v);
    if (checks === null && !isPromise(keep)) {
      if (keep) setOwn(result, k, v);
    } else {
      if (checks === null) {
        checks = new Array(keys.length);
        for (let j = 0; j < i; j++) checks[j] = Object.hasOwn(result, keys[j]);
      }
      checks[i] = keep;
    }
  }
  if (checks === null) return result;
  return Promise.all(checks).then((resolved) => {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < keys.length; i++) {
      if (resolved[i]) setOwn(out, keys[i], obj[keys[i]]);
    }
    return out;
  });
};

/** Filter object by value predicate. */
export const valFilter = <Key extends RecordKey, F extends Func>(
  f: F,
): EntryFilter<F, Key, ParamOf<F>> =>
  ((obj: Record<string, unknown>) =>
    filterRecord(obj, (_k, v) => f(v))) as unknown as EntryFilter<
      F,
      Key,
      ParamOf<F>
    >;

/** Filter object by key predicate. */
export const keyFilter = <Value, F extends Func>(
  f: F,
): EntryFilter<F, ParamOf<F>, Value> =>
  ((obj: Record<string, unknown>) =>
    filterRecord(obj, (k) => f(k))) as unknown as EntryFilter<
      F,
      ParamOf<F>,
      Value
    >;

/** Map values in an object. */
export const valMap = <Key extends RecordKey, OldValue, NewValue>(
  f: (old: OldValue) => NewValue | ((old: OldValue) => Promise<NewValue>),
): EntryMap<typeof f, Key, OldValue, Key, NewValue> =>
  ((obj: Record<string, OldValue>) => {
    const keys = Object.keys(obj);
    return mapRecordEntries(keys, (i) => f(obj[keys[i]]));
  }) as unknown as EntryMap<typeof f, Key, OldValue, Key, NewValue>;

/** Map keys in an object. */
export const keyMap = <Value, F extends Func>(
  f: F,
): EntryMap<F, ParamOf<F>, Value, ReturnTypeUnwrapped<F>, Value> =>
  ((obj: Record<string, Value>) => {
    const keys = Object.keys(obj);
    const mappedKeys = new Array<unknown>(keys.length);
    let anyPromise = false;
    for (let i = 0; i < keys.length; i++) {
      const nk = f(keys[i]);
      mappedKeys[i] = nk;
      if (!anyPromise && isPromise(nk)) anyPromise = true;
    }
    const build = (resolved: unknown[]) => {
      const out: Record<string, Value> = {};
      for (let i = 0; i < keys.length; i++) {
        setOwn(out, resolved[i] as string, obj[keys[i]]);
      }
      return out;
    };
    return anyPromise ? Promise.all(mappedKeys).then(build) : build(mappedKeys);
  }) as unknown as EntryMap<
    F,
    ParamOf<F>,
    Value,
    ReturnTypeUnwrapped<F>,
    Value
  >;

// Record is untyped but it should have a recursive definition.
type Tree<Terminal> = Terminal | Tree<Terminal>[] | Record<Primitive, unknown>;

/** Recursively map terminal values within an object/array tree. */
export const mapTerminals = <
  Terminal extends (string | boolean | number | Func),
>(
  terminalMapper: (_: Terminal) => unknown,
): (obj: Tree<Terminal>) => Tree<unknown> => {
  const walk = (obj: Tree<Terminal>): Tree<unknown> => {
    if (Array.isArray(obj)) {
      const len = obj.length;
      const out = new Array<Tree<unknown>>(len);
      let anyPromise = false;
      for (let i = 0; i < len; i++) {
        const v = walk(obj[i]);
        out[i] = v;
        if (!anyPromise && isPromise(v)) anyPromise = true;
      }
      return (anyPromise ? Promise.all(out) : out) as Tree<unknown>;
    }
    if (obj !== null && typeof obj === "object" && !(obj instanceof Function)) {
      const rec = obj as Record<string, Tree<Terminal>>;
      const keys = Object.keys(rec);
      return mapRecordEntries(
        keys,
        (i) => walk(rec[keys[i]]),
      ) as unknown as Tree<unknown>;
    }
    return terminalMapper(obj as Terminal) as Tree<unknown>;
  };
  return walk;
};

type Awaited<T> = T extends PromiseLike<infer U> ? U : T;

type SpecType<T> = {
  // deno-lint-ignore no-explicit-any
  [K in keyof T]: T[K] extends (...args: any[]) => infer R ? Awaited<R>
    : T[K] extends object ? SpecType<T[K]>
    : never;
};

type IsAsyncSpec<T> = {
  // deno-lint-ignore no-explicit-any
  [K in keyof T]: T[K] extends (...args: any[]) => Promise<any> ? true
    : T[K] extends object ? IsAsyncSpec<T[K]>
    : false;
}[keyof T] extends true ? true : false;

type FinalSpecType<T> = IsAsyncSpec<T> extends true ? Promise<SpecType<T>>
  : SpecType<T>;

const compileSpec = (node: unknown): (args: unknown[]) => unknown => {
  if (Array.isArray(node)) {
    const items = node.map(compileSpec);
    const len = items.length;
    return (args) => {
      const out = new Array(len);
      let anyPromise = false;
      for (let i = 0; i < len; i++) {
        const v = items[i](args);
        out[i] = v;
        if (!anyPromise && isPromise(v)) anyPromise = true;
      }
      return anyPromise ? Promise.all(out) : out;
    };
  }
  if (node !== null && typeof node === "object") {
    const keys = Object.keys(node);
    const fns = keys.map((k) =>
      compileSpec((node as Record<string, unknown>)[k])
    );
    return (args) => mapRecordEntries(keys, (i) => fns[i](args));
  }
  const fn = node as Func;
  return (args) => args.length === 1 ? fn(args[0]) : fn(...args);
};

/** Build a function from a spec tree of functions. */
export const applySpec = <T>(
  spec: T,
): (...args: unknown[]) => FinalSpecType<T> => {
  const run = compileSpec(spec);
  return (...args: unknown[]): FinalSpecType<T> =>
    run(args) as FinalSpecType<T>;
};

/** Map over array with async function sequentially. */
export const sequentialMap =
  <F extends UnaryAsync>(f: F) =>
  async (xs: Parameters<F>[0][]): Promise<Awaited<ReturnType<F>>[]> => {
    const result = [];
    for (const x of xs) result.push(await f(x));
    return result;
  };
