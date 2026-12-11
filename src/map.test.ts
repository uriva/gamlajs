import { assertEquals, assertThrows } from "@std/assert";
import { each, map, mapCat } from "./map.ts";
import { wrapPromise } from "./promise.ts";

[
  [
    [1, 2, 3],
    [2, 4, 6],
  ],
  [[], []],
].forEach(([it, expected], i) => {
  Deno.test(`async map with iterable ${i}`, async () => {
    assertEquals(
      await map((input: number) => wrapPromise(input * 2))(it),
      expected,
    );
  });
});

[
  [1, 2, 3],
  [],
].forEach((it, i) => {
  Deno.test(`each with iterable ${i}`, () => {
    const results: number[] = [];
    each((input: number) => results.push(input))(it);
    assertEquals(results, it);
  });
});

[
  [1, 2, 3],
  [],
].forEach((it, i) => {
  Deno.test(`each async with iterable ${i}`, async () => {
    const results: number[] = [];
    await each((input: number): Promise<void> => {
      results.push(input);
      return Promise.resolve();
    })(it);
    assertEquals(results, it);
  });
});

Deno.test("map doesn't include indices", () => {
  assertEquals(map(parseInt)(["4", "3", "7"]), [4, 3, 7]);
});

Deno.test("mapCat", async () => {
  assertEquals(
    await mapCat((x: number) => wrapPromise([x, x + 1]))([
      1,
      2,
    ]),
    [1, 2, 2, 3],
  );
});

Deno.test("mapCat sync and isConcatSpreadable semantics", () => {
  assertEquals(mapCat((x: number) => [x, x + 1])([1, 2]), [1, 2, 2, 3]);

  // Own [Symbol.isConcatSpreadable] = undefined falls back to Array.isArray (spreads).
  const arrWithUndef = Object.assign([1, 2], {
    [Symbol.isConcatSpreadable]: undefined,
  });
  assertEquals(mapCat((x: number[]) => x)([arrWithUndef]), [1, 2]);

  // [Symbol.isConcatSpreadable] = false prevents spreading arrays.
  const nonSpreadable = Object.assign([1, 2], {
    [Symbol.isConcatSpreadable]: false,
  });
  assertEquals(
    mapCat((x: unknown) => x)([nonSpreadable]),
    [nonSpreadable],
  );

  // Array-like with [Symbol.isConcatSpreadable] = true spreads with holes.
  const arrayLike = {
    0: "a",
    2: "c",
    length: 3,
    [Symbol.isConcatSpreadable]: true,
  };
  const flattened = mapCat((x: unknown) => x)([arrayLike]) as unknown[];
  assertEquals(flattened.length, 3);
  assertEquals(0 in flattened, true);
  assertEquals(1 in flattened, false);
  assertEquals(2 in flattened, true);
  assertEquals(flattened[0], "a");
  assertEquals(flattened[2], "c");

  // Infinite spreadable length throws RangeError rather than looping forever.
  const infiniteLike = { length: Infinity, [Symbol.isConcatSpreadable]: true };
  assertThrows(
    () => mapCat((x: unknown) => x)([infiniteLike]),
    RangeError,
  );
});
