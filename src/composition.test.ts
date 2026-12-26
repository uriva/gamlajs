import { assertEquals } from "@std/assert";
import {
  complement,
  compose,
  identity,
  pipe,
  sideEffect,
} from "./composition.ts";
import { multiply } from "./math.ts";
import { not } from "./operator.ts";
import { wrapPromise } from "./promise.ts";
import { sleep } from "./time.ts";
import type { AsyncFunction } from "./typing.ts";

Deno.test("pipe with async functions", async () => {
  assertEquals(
    await pipe(wrapPromise<number>, (input: number) => wrapPromise(input * 2))(
      2,
    ),
    4,
  );
});

Deno.test("compose applies functions in correct order", () => {
  assertEquals(
    compose((x: number) => x + 1, multiply(10))(1),
    11,
  );
});

Deno.test("complement", async () => {
  assertEquals(complement(identity<boolean>)(true), false);
  assertEquals(complement(not)(true), true);
  assertEquals(
    await (complement((x: boolean) => wrapPromise(x))(
      true,
    ) as unknown as Promise<boolean>),
    false,
  );
});

Deno.test("pipe is able to mix sync and async functions", async () => {
  assertEquals(
    await pipe(
      (x: number) => x + 1,
      (x: number) => wrapPromise(x),
      (x: number) => x + 2,
    )(1),
    4,
  );
});

pipe(
  // @ts-expect-error: first function returns a number, second expects a string
  (x: number) => x + 1,
  (x: string) => x.length,
);

pipe(
  (x: string) => x + "a",
  (x: string) => x.length,
);

pipe((x: number) => x + 1)(1);

// @ts-expect-error: string given to a number expecting function
pipe((x: number) => x + 1)("asd");

pipe(
  (x: string) => Promise.resolve(x + "a"),
  (x: string) => x.length,
);

pipe(
  // @ts-expect-error: keeps type check even within a promise
  (x: string) => Promise.resolve(x + "a"),
  (x: number) => x + 1,
);

// @ts-expect-error: infers correctly if the pipe is async
((_: AsyncFunction) => {})(pipe((x: boolean) => !!x, not));
((_: AsyncFunction) => {})(pipe((x: boolean) => Promise.resolve(!!x), not));

pipe(
  (x: string) => x,
  (x: string) => Promise.resolve(x),
  (x: string) => x,
)("a").then();

const _generics1 = <T, Fn extends (x: T) => number>(f: Fn) => {
  pipe((x: T) => x, f);
};

const _generics2: number = pipe(
  <T extends number>(x: T) => x,
  (y: number) => y,
)(1);

const _generics3: Promise<number> = pipe(
  <T extends number>(x: T) => Promise.resolve(x),
  (y: number) => y,
)(1);

const _generics4: number = pipe(<T>(x: T) => x)(8);

const _generics5: number = pipe((y: number) => y, <T>(x: T) => x)(1);

const _generics6: number = pipe(
  <T>(t: T) => t,
  <T>(t: T) => t,
)(1);

const _generics7: <T extends number>(t: T) => T = pipe(
  <T extends number>(t: T) => t,
  <T extends number>(t: T) => t,
);

const _generics8: <T extends number>(t: T) => T = pipe(
  // @ts-expect-error no overlap
  <T extends number>(t: T) => t,
  <T extends string>(t: T) => t,
);

const _generics9: Promise<number> = pipe((x) => Promise.resolve(x))(8);

// failing typing tests:

// Generics understands contextual extends
// const _generics9 = <Fn extends (x: string) => number>(f: Fn) => {
//   // @ts-expect-error first function does not match second
//   pipe((x: number) => x, f);
// };

Deno.test("side effect", () => {
  assertEquals(sideEffect((x) => console.log(x))(7), 7);
});

Deno.test("side effect order of runs", async () => {
  const runOrder: string[] = [];
  const f = async (x: number) => {
    await sleep(1);
    runOrder.push("f");
    return x;
  };
  const g = async (x: number) => {
    await sleep(0);
    runOrder.push("g");
    return x;
  };
  // Check it keeps type.
  const sideEffectF: typeof f = sideEffect(f);
  assertEquals(await pipe(sideEffectF, g)(7), 7);
  assertEquals(runOrder, ["f", "g"]);
});

Deno.test("pipe augments DOMException without throwing getter error", () => {
  const f = () => {
    throw new DOMException(
      "The operation was aborted due to timeout",
      "TimeoutError",
    );
  };
  try {
    pipe(f)();
  } catch (e) {
    const err = e as DOMException;
    assertEquals(err.name, "TimeoutError");
    assertEquals(
      err.message.includes("The operation was aborted due to timeout"),
      true,
    );
  }
});

Deno.test("pipe augments sync and async errors with creation-site location", async () => {
  const syncPipe = pipe((_x: number) => {
    throw new Error("sync boom");
  });
  let syncErr: Error | undefined;
  try {
    syncPipe(1);
  } catch (e) {
    syncErr = e as Error;
  }
  assertEquals(syncErr?.message.includes("sync boom"), true);
  assertEquals(syncErr?.message.includes("composition.test.ts:"), true);

  const asyncPipe = pipe((_x: number) =>
    Promise.reject(new Error("async boom"))
  );
  let asyncErr: Error | undefined;
  try {
    await asyncPipe(1);
  } catch (e) {
    asyncErr = e as Error;
  }
  assertEquals(asyncErr?.message.includes("async boom"), true);
  assertEquals(asyncErr?.message.includes("composition.test.ts:"), true);
});
