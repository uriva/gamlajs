import { assertEquals } from "@std/assert";
import {
  capitalize,
  isValidRegExp,
  split,
  testRegExp,
  trim,
  truncate,
  wrapString,
} from "./string.ts";

Deno.test("capitalize", () => {
  assertEquals(capitalize("test"), "Test");
});

Deno.test("start char", () => {
  assertEquals(trim(["-"])("-Test"), "Test");
});

Deno.test("start end", () => {
  assertEquals(trim(["."])("OK."), "OK");
});

Deno.test("both sides", () => {
  assertEquals(trim([".", "-"])("-OK."), "OK");
});

Deno.test("trim all characters and empty string", () => {
  assertEquals(trim(["a"])("aaa"), "");
  assertEquals(trim([" "])("   "), "");
  assertEquals(trim(["a", "b"])("ab"), "");
  assertEquals(trim(["a"])(""), "");
});

Deno.test("truncate", () => {
  assertEquals(truncate(3)("Test"), "Tes");
});

Deno.test("testRegExp", () => {
  assertEquals(testRegExp(/asd/)("asd"), true);
  assertEquals(testRegExp(/asd/)("ooo"), false);
});

Deno.test("isValidRegExp", () => {
  assertEquals(isValidRegExp("\bhello\b"), true);
  assertEquals(isValidRegExp("?"), false);
  assertEquals(isValidRegExp("a?"), true);
});

Deno.test("split", () => {
  assertEquals(split("\n")("hello\nthere"), ["hello", "there"]);
});

Deno.test("wrapString", () => {
  assertEquals(wrapString("hello {}")("world"), "hello world");
  assertEquals(wrapString("<b>{}</b>")("$&"), "<b>$&</b>");
  assertEquals(wrapString("[{}]")("cost: $5 or $$"), "[cost: $5 or $$]");
  assertEquals(wrapString("<{}>")("$`$'"), "<$`$'>");
});
