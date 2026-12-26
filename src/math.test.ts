import { assert, assertEquals } from "@std/assert";
import { randomInt, rate, sum } from "./math.ts";

Deno.test("sum", () => {
  assertEquals(sum([]), 0);
  assertEquals(sum([1, 2, 3]), 6);
});

Deno.test("rate", () => {
  assertEquals(rate((x: number) => x > 0)([1, -1, 2]), 2 / 3);
  assertEquals(Number.isNaN(rate((x: number) => x > 0)([])), true);
});

Deno.test("randomInt returns integers in range", () => {
  const results = Array.from({ length: 200 }, () => randomInt(3));
  results.forEach((result) => {
    assert(Number.isInteger(result));
    assert(result >= 0);
    assert(result <= 3);
  });
});

Deno.test("randomInt with zero always returns zero", () => {
  assertEquals(randomInt(0), 0);
});
