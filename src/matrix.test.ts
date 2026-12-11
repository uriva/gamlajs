import { assertEquals, assertThrows } from "@std/assert";
import { explode, product, repeat } from "./matrix.ts";

Deno.test("repeat", () => {
  assertEquals(repeat("a", 3), ["a", "a", "a"]);
  assertEquals(repeat("a", 0), []);
  assertEquals(repeat("a", -2), []);
  assertEquals(repeat("a", NaN), []);
  assertThrows(() => repeat("a", Infinity), RangeError);
});

Deno.test("product", () => {
  assertEquals(product([]), [[]]);
  assertEquals(product([[], [1, 2, 3]]), []);
  assertEquals(
    product([
      ["a", "b"],
      [1, 2],
    ]),
    [
      ["a", 1],
      ["a", 2],
      ["b", 1],
      ["b", 2],
    ],
  );
});

Deno.test("explode", () => {
  const explode1 = explode<[string, number, string]>(1);
  assertEquals(
    explode1(["a", [1, 2, 3], "b"]),
    [["a", 1, "b"], ["a", 2, "b"], [
      "a",
      3,
      "b",
    ]] as ([string, number, string][]),
  );
});
