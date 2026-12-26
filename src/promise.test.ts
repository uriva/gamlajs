import { assertEquals } from "@std/assert";
import { isPromise } from "./promise.ts";

Deno.test("isPromise", () => {
  assertEquals(isPromise(null), false);
  assertEquals(isPromise(undefined), false);
  assertEquals(isPromise(42), false);
  assertEquals(isPromise("then"), false);
  assertEquals(isPromise(true), false);
  assertEquals(isPromise({ then: "hello" }), false);
  assertEquals(isPromise({ then: () => {} }), false);
  assertEquals(isPromise(new Promise(() => {})), true);
  const fnPromise = Object.assign(() => {}, {
    then: () => {},
    catch: () => {},
    finally: () => {},
  });
  assertEquals(isPromise(fnPromise), true);
});
