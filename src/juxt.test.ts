import { assertEquals } from "@std/assert";
import { pipe } from "./composition.ts";
import {
  alljuxt,
  anyjuxt,
  juxt,
  juxtCat,
  pairLeft,
  pairRight,
  stack,
} from "./juxt.ts";
import { map } from "./map.ts";
import { multiply } from "./math.ts";
import { not } from "./operator.ts";
import { wrapPromise } from "./promise.ts";

Deno.test("async juxt", async () => {
  assertEquals(
    await juxt(
      wrapPromise<number[]>,
      pipe(map(multiply(2)), wrapPromise<number[]>),
    )([2]),
    [[2], [4]],
  );
});

Deno.test("async pairRight", async () => {
  assertEquals(
    await pairRight(wrapPromise<number>)(2),
    [2, 2],
  );
});

(async () => {
  // @ts-expect-error should identify type correctly
  const _1: string = await pairRight(wrapPromise<number>)(2);
  const _2: [number, number] = await pairRight(wrapPromise<number>)(2);
})();

Deno.test("juxt non unary", () => {
  assertEquals(
    juxt(
      (x: number, y: number) => x - y,
      (x: number, y: number) => x + y,
    )(3, 2),
    [1, 5],
  );
});

Deno.test("juxtCat", async () => {
  assertEquals(
    await juxtCat(
      (x: number) => wrapPromise([x, x + 1]),
      (x: number) => wrapPromise([x + 2, x + 3]),
    )(1),
    [1, 2, 3, 4],
  );
});

Deno.test("async pairRight", async () => {
  assertEquals(
    await pairRight((x: number) => wrapPromise(x * 2))(5),
    [5, 10],
  );
});

Deno.test("anyjuxt", () => {
  assertEquals(
    anyjuxt(
      (x: number) => x > 7,
      (x: number) => x > 1,
    )(3),
    true,
  );
  assertEquals(
    anyjuxt(
      (x: number) => x > 7,
      (x: number) => x > 1,
    )(0),
    false,
  );
});

Deno.test("alljuxt", () => {
  assertEquals(
    alljuxt(
      (x: number) => x > 7,
      (x: number) => x > 1,
    )(10),
    true,
  );
  assertEquals(
    alljuxt(
      (x: number) => x > 7,
      (x: number) => x > 1,
    )(3),
    false,
  );
});

Deno.test("stack sync, async, and input mutation isolation", async () => {
  assertEquals(
    stack((x: number) => x + 1, (s: string) => s.toUpperCase())([1, "hi"]),
    [2, "HI"],
  );
  assertEquals(
    await stack(
      (x: number) => wrapPromise(x * 2),
      (s: string) => s + "!",
    )([3, "ok"]),
    [6, "ok!"],
  );
  const input: [number, number] = [1, 2];
  assertEquals(
    stack(
      (x: number) => {
        input[1] = 999;
        return x + 10;
      },
      (y: number) => y,
    )(input),
    [11, 2],
  );
});

// Check `anyjuxt` reports typing correctly.
pipe(
  anyjuxt(
    (x: number) => x > 7,
    (x: number) => x > 1,
  ),
  not,
);

// Check `alljuxt` reports typing correctly.
pipe(
  alljuxt(
    (x: number) => x > 7,
    (x: number) => Promise.resolve(x > 1),
  ),
  not,
);

const _ = async () => {
  // @ts-expect-error `juxtCat` reports typing correctly.
  const _1: string[] = juxtCat(
    (x: number) => [x, x],
    (_: number) => ["a", "b"],
    (x: number) => [x, x],
  )(1);
  const _2: (string | number)[] = juxtCat(
    (_: number) => ["a", "b"],
    (x: number) => [x, x],
  )(1);
  // @ts-expect-error `juxtCat` detects async.
  const _3: (string | number)[] = juxtCat(
    (_: number) => Promise.resolve(["a", "b"]),
    (x: number) => [x, x],
  )(1);
  const _4: (string | number)[] = await juxtCat(
    (_: number) => Promise.resolve(["a", "b"]),
    (x: number) => [x, x],
  )(1);
};

Deno.test("pairLeft sync and async", async () => {
  assertEquals(pairLeft((x: number) => x * 2)(5), [10, 5]);
  assertEquals(await pairLeft((x: number) => wrapPromise(x * 2))(5), [10, 5]);
});

Deno.test("anyjuxt and alljuxt arities, nesting, multi-arg, and mixed async", async () => {
  // 0..6 predicates (exercises unrolled 0..5 and loop 6+)
  const eq = (n: number) => (x: number) => x === n;
  const neq = (n: number) => (x: number) => x !== n;
  assertEquals((anyjuxt() as () => boolean)(), false);
  assertEquals((alljuxt() as () => boolean)(), true);
  assertEquals(anyjuxt(eq(1))(1), true);
  assertEquals(anyjuxt(eq(1))(2), false);
  assertEquals(alljuxt(neq(1))(2), true);
  assertEquals(alljuxt(neq(1))(1), false);
  assertEquals(anyjuxt(eq(1), eq(2), eq(3))(3), true);
  assertEquals(anyjuxt(eq(1), eq(2), eq(3))(4), false);
  assertEquals(anyjuxt(eq(1), eq(2), eq(3), eq(4))(4), true);
  assertEquals(anyjuxt(eq(1), eq(2), eq(3), eq(4), eq(5))(5), true);
  assertEquals(anyjuxt(eq(1), eq(2), eq(3), eq(4), eq(5), eq(6))(6), true);
  assertEquals(anyjuxt(eq(1), eq(2), eq(3), eq(4), eq(5), eq(6))(7), false);
  assertEquals(
    alljuxt(neq(1), neq(2), neq(3), neq(4), neq(5), neq(6))(7),
    true,
  );
  assertEquals(
    alljuxt(neq(1), neq(2), neq(3), neq(4), neq(5), neq(6))(6),
    false,
  );

  // Nested flattening + multi-arg (including Array.prototype.every's 3 args)
  const nestedAny = anyjuxt(
    anyjuxt(eq(1), eq(2)),
    anyjuxt(eq(3), eq(4)),
    eq(5),
  );
  assertEquals([1, 3, 5].every(nestedAny), true);
  assertEquals([1, 6].every(nestedAny), false);

  const multiAny = anyjuxt(
    (a: number, b: number) => a + b === 10,
    (a: number, b: number) => a * b === 20,
  );
  assertEquals(multiAny(4, 5), true);
  assertEquals(multiAny(1, 2), false);

  const multiAll = alljuxt(
    (a: number, _b: number) => a > 0,
    (a: number, b: number) => b > a,
  );
  assertEquals(multiAll(2, 5), true);
  assertEquals(multiAll(5, 2), false);

  // Mixed sync + async short-circuiting and resolution
  assertEquals(
    anyjuxt(
      (x: number) => wrapPromise(x === 99),
      (x: number) => x === 1,
    )(1) as unknown as boolean,
    true,
  );
  assertEquals(
    await anyjuxt(
      (x: number) => wrapPromise(x === 2),
      (x: number) => x === 99,
    )(2),
    true,
  );
  assertEquals(
    await anyjuxt(
      (x: number) => wrapPromise(x === 99),
      (x: number) => wrapPromise(x === 98),
    )(2),
    false,
  );
  assertEquals(
    alljuxt(
      (x: number) => wrapPromise(x > 0),
      (x: number) => x > 10,
    )(5) as unknown as boolean,
    false,
  );
  assertEquals(
    await alljuxt(
      (x: number) => wrapPromise(x > 0),
      (x: number) => x < 10,
    )(5),
    true,
  );
  assertEquals(
    await alljuxt(
      (x: number) => x > 0,
      (x: number) => wrapPromise(x > 10),
    )(5),
    false,
  );
});
