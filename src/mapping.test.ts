import { assertEquals } from "@std/assert";
import { head } from "./array.ts";
import {
  addEntry,
  applySpec,
  count,
  edgesToGraph,
  groupBy,
  groupByMany,
  groupByReduce,
  keyFilter,
  keyMap,
  mapTerminals,
  sequentialMap,
  valFilter,
  valMap,
  wrapObject,
} from "./mapping.ts";
import { wrapPromise } from "./promise.ts";
import { sleep } from "./time.ts";

Deno.test("keyFilter", () => {
  assertEquals(
    keyFilter((key: string) => key === "b")({ a: 1, b: [1, 2, 3] }),
    {
      b: [1, 2, 3],
    },
  );
});

([
  [{ a: 1, b: 3 }, { b: 3 }],
  [{}, {}],
] as [Record<string, number>, Record<string, number>][]).forEach((
  [obj, expected],
  i,
) =>
  Deno.test(`valFilter async with input ${i}`, async () => {
    assertEquals(
      await valFilter((x: number) => wrapPromise(x > 2))(obj),
      expected,
    );
  })
);

Deno.test("keyMap", () => {
  assertEquals(keyMap((key: string) => key + "2")({ a: 1, b: [1, 2, 3] }), {
    a2: 1,
    b2: [1, 2, 3],
  });
});

[
  [
    { a: 1, b: 3 },
    { a: 2, b: 4 },
  ],
  [{}, {}],
].forEach(([obj, expected]) =>
  Deno.test("valMap async with input %s", async () => {
    assertEquals(
      await valMap((x: number) => wrapPromise(x + 1))(obj),
      expected,
    );
  })
);

Deno.test("mapTerminals async", async () => {
  assertEquals(
    await mapTerminals((x: number) => wrapPromise(x + 1))({
      a: { a: 1, b: 2 },
      b: 3,
      c: [1, 2, 3],
    }),
    {
      a: { a: 2, b: 3 },
      b: 4,
      c: [2, 3, 4],
    },
  );
});

Deno.test("applySpec async", async () => {
  type Obj = { x: number; y: number };
  assertEquals(
    await applySpec({
      a: (obj: Obj) => wrapPromise(obj.x),
      b: { a: (obj: Obj) => wrapPromise(obj.y) },
    })({ x: 1, y: 2 }),
    { a: 1, b: { a: 2 } },
  );
});

Deno.test("groupBy", () => {
  assertEquals(groupBy<string, string>(head)(["cow", "cat", "dog"]), {
    c: ["cow", "cat"],
    d: ["dog"],
  });
});

Deno.test("wrapObject", () => {
  assertEquals(wrapObject("a")(1), { a: 1 });
});

Deno.test("addEntry", () => {
  assertEquals(addEntry("a", "b")({ c: "d" }), { a: "b", c: "d" });
});

Deno.test("edgesToGraph", () => {
  assertEquals(
    edgesToGraph([
      [1, 2],
      [1, 3],
      [4, 4],
      [2, 3],
    ]),
    { 1: new Set([2, 3]), 2: new Set([3]), 4: new Set([4]) },
  );
});

Deno.test("sequentialMap", async () => {
  const sequentialDoubler = sequentialMap(
    (x: number) => Promise.resolve(x * 2),
  );
  const result = await sequentialDoubler([1, 2, 3]);
  assertEquals(result, [2, 4, 6]);
});

Deno.test("sequentialMap processes items sequentially", async () => {
  const processOrder: number[] = [];
  const asyncTracker = async (x: number): Promise<number> => {
    processOrder.push(x);
    await sleep(1);
    return x * 2;
  };
  const sequentialTracker = sequentialMap(asyncTracker);
  await sequentialTracker([1, 2, 3]);
  assertEquals(processOrder, [1, 2, 3]);
});

Deno.test("mixed sync/async valMap, keyMap, valFilter, keyFilter, and applySpec", async () => {
  assertEquals(
    await valMap((x: number) => x % 2 === 0 ? wrapPromise(x * 10) : x + 1)({
      a: 1,
      b: 2,
      c: 3,
      d: 4,
    }),
    { a: 2, b: 20, c: 4, d: 40 },
  );
  assertEquals(
    await keyMap((k: string) => k === "b" ? wrapPromise("B") : k.toUpperCase())(
      { a: 1, b: 2, c: 3 },
    ),
    { A: 1, B: 2, C: 3 },
  );
  assertEquals(
    await valFilter((x: number) => x === 2 ? wrapPromise(true) : x > 2)({
      a: 1,
      b: 2,
      c: 3,
    }),
    { b: 2, c: 3 },
  );
  assertEquals(
    await keyFilter((k: string) => k === "b" ? wrapPromise(true) : k === "c")({
      a: 1,
      b: 2,
      c: 3,
    }),
    { b: 2, c: 3 },
  );
  assertEquals(
    await applySpec({
      sync: (x: number, y: number) => x + y,
      arr: [(x: number) => wrapPromise(x * 2), (_x: number, y: number) => y],
    })(3, 4),
    { sync: 7, arr: [6, 4] },
  );
});

Deno.test("mapping helpers handle prototype-key inputs safely", async () => {
  const grouped = groupByReduce(
    (x: { k: string; v: number }) => x.k,
    (acc: Record<string, number>, x) => {
      acc.seen = x.v;
      return acc;
    },
    () => ({}),
  )([{ k: "__proto__", v: 1 }, { k: "toString", v: 2 }]);
  assertEquals(({} as Record<string, unknown>).seen, undefined);
  assertEquals(Object.hasOwn(grouped, "__proto__"), true);
  assertEquals(grouped["toString"], { seen: 2 });

  assertEquals(groupBy((x: string) => x)(["toString", "constructor"]), {
    toString: ["toString"],
    constructor: ["constructor"],
  });
  assertEquals(groupByMany((x: string) => [x])(["toString"]), {
    toString: ["toString"],
  });
  assertEquals(count(["toString", "toString"]), { toString: 2 });
  const mappedProto = keyMap(() => "__proto__")({ a: 1 }) as Record<
    string,
    number
  >;
  assertEquals(Object.hasOwn(mappedProto, "__proto__"), true);
  assertEquals(Object.getPrototypeOf(mappedProto), Object.prototype);
  assertEquals(
    await keyFilter((k: string) =>
      k === "asyncKey" ? wrapPromise(true) : false
    )({ toString: 1, asyncKey: 2 }),
    { asyncKey: 2 },
  );
});
