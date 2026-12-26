import { assert, assertEquals, assertLess } from "@std/assert";
import { allmap, anymap } from "./array.ts";
import { complement, pipe } from "./composition.ts";
import { filter } from "./filter.ts";
import { alljuxt, anyjuxt, juxt, pairLeft, pairRight, stack } from "./juxt.ts";
import { map, mapCat } from "./map.ts";
import { between, equals } from "./operator.ts";
import { isPromise } from "./promise.ts";

// Interleaved median-of-trials relative ratio so assertions are independent
// of machine speed and resilient to GC/JIT jitter.
const measureRatio = (
  subject: () => unknown,
  baseline: () => unknown,
  iterations: number,
  trials = 9,
): number => {
  const warmup = Math.min(iterations, 2_000);
  for (let i = 0; i < warmup; i++) {
    baseline();
    subject();
  }

  const subjectTimes: number[] = [];
  const baselineTimes: number[] = [];
  let sink = 0;

  const run = (fn: () => unknown): number => {
    const t0 = performance.now();
    for (let i = 0; i < iterations; i++) {
      if (fn()) sink++;
    }
    return performance.now() - t0;
  };

  for (let t = 0; t < trials; t++) {
    if (t % 2 === 0) {
      baselineTimes.push(run(baseline));
      subjectTimes.push(run(subject));
    } else {
      subjectTimes.push(run(subject));
      baselineTimes.push(run(baseline));
    }
  }

  if (sink < 0) console.log(sink);
  subjectTimes.sort((a, b) => a - b);
  baselineTimes.sort((a, b) => a - b);
  const mid = trials >> 1;
  return subjectTimes[mid] / Math.max(baselineTimes[mid], 1e-6);
};

Deno.test("perf: errorBoundry does not format stack traces on the happy path", () => {
  const originalPrepare = Error.prepareStackTrace;
  let stackFormatCount = 0;
  Error.prepareStackTrace = (err, stack) => {
    stackFormatCount++;
    return originalPrepare
      ? originalPrepare(err, stack)
      : `${err.name}: ${err.message}\n${
        stack.map((f) => `    at ${f.toString()}`).join("\n")
      }`;
  };
  try {
    const items = ["a", "b", "c", "d"];
    const removeSet = new Set(["b", "d"]);
    const isRemoved = (x: string) => removeSet.has(x);

    assertEquals(
      juxt(filter(isRemoved), filter(complement(isRemoved)))(items),
      [["b", "d"], ["a", "c"]],
    );
    assertEquals(pipe((x: number) => x + 1, (x: number) => x * 2)(3), 8);
    assertEquals(map((x: number) => x + 1)([1, 2, 3]), [2, 3, 4]);
    assertEquals(mapCat((x: number) => [x, x])([1, 2]), [1, 1, 2, 2]);
    assertEquals(
      stack((x: number) => x + 1, (s: string) => s.length)([1, "hi"]),
      [
        2,
        2,
      ],
    );

    assertEquals(
      stackFormatCount,
      0,
      `Expected 0 stack trace formats on happy path, got ${stackFormatCount}`,
    );

    // Error augmentation must still work when an error is actually thrown.
    const failing = pipe((_x: number) => {
      throw new Error("boom");
    });
    let caught: Error | undefined;
    try {
      failing(1);
    } catch (e) {
      caught = e as Error;
    }
    assert(caught !== undefined);
    assert(caught.message.includes("boom"));
    assert(caught.message.includes("perf.test.ts:"));
    assert(stackFormatCount > 0);
  } finally {
    Error.prepareStackTrace = originalPrepare;
  }
});

Deno.test("perf: isPromise short-circuits primitives without property lookup", () => {
  let lookups = 0;
  Object.defineProperty(Number.prototype, "then", {
    configurable: true,
    get() {
      lookups++;
      return undefined;
    },
  });
  try {
    assertEquals(isPromise(42), false);
    assertEquals(isPromise(0), false);
    assertEquals(lookups, 0);
  } finally {
    delete (Number.prototype as unknown as Record<string, unknown>).then;
  }
});

Deno.test("perf: dynamic juxt(filter, filter(complement)) stays close to 1-pass loop", () => {
  const n = 100;
  const items = Array.from({ length: n }, (_, i) => `item_${i}`);
  const toRemove = Array.from({ length: n >> 1 }, (_, i) => `item_${i * 2}`);

  const baseline = () => {
    const removeSet = new Set(toRemove);
    const removed: string[] = [];
    const remaining: string[] = [];
    for (const item of items) {
      if (removeSet.has(item)) removed.push(item);
      else remaining.push(item);
    }
    return [removed, remaining];
  };

  const subject = () => {
    const removeSet = new Set(toRemove);
    const isRemoved = (item: string) => removeSet.has(item);
    return juxt(filter(isRemoved), filter(complement(isRemoved)))(items);
  };

  assertEquals(subject(), baseline());
  const ratio = measureRatio(subject, baseline, 1_500);
  assertLess(
    ratio,
    15,
    `juxt(filter, filter(complement)) ratio too high: ${ratio.toFixed(1)}x`,
  );
});

Deno.test("perf: nested anyjuxt stays close to inline range checks", () => {
  const isAlpha = anyjuxt(between(65, 91), between(97, 123));
  const isDigit = between(48, 58);
  const isIdentStart = anyjuxt(isAlpha, equals(95), equals(36));
  const isIdentChar = anyjuxt(isIdentStart, isDigit);

  const codes = Array.from(
    "createServerFunctionHandlerWithValidation123",
    (c) => c.charCodeAt(0),
  );

  const baseline = () => {
    for (let i = 0; i < codes.length; i++) {
      const ch = codes[i];
      if (
        !(
          (ch >= 65 && ch < 91) ||
          (ch >= 97 && ch < 123) ||
          ch === 95 ||
          ch === 36 ||
          (ch >= 48 && ch < 58)
        )
      ) {
        return false;
      }
    }
    return true;
  };

  const subject = () => {
    for (let i = 0; i < codes.length; i++) {
      if (!isIdentChar(codes[i])) return false;
    }
    return true;
  };

  assertEquals(subject(), baseline());
  const ratio = measureRatio(subject, baseline, 20_000);
  assertLess(
    ratio,
    12,
    `nested anyjuxt ratio too high: ${ratio.toFixed(1)}x`,
  );
});

Deno.test("perf: nested alljuxt stays close to inline checks", () => {
  const gt0 = (x: number) => x > 0;
  const lt100 = (x: number) => x < 100;
  const even = (x: number) => (x & 1) === 0;
  const not50 = (x: number) => x !== 50;
  const check = alljuxt(alljuxt(gt0, lt100), alljuxt(even, not50));

  const nums = Array.from({ length: 40 }, (_, i) => (i + 1) * 2).filter(
    (x) => x !== 50 && x < 100,
  );

  const baseline = () => {
    for (let i = 0; i < nums.length; i++) {
      const x = nums[i];
      if (!(x > 0 && x < 100 && (x & 1) === 0 && x !== 50)) return false;
    }
    return true;
  };

  const subject = () => {
    for (let i = 0; i < nums.length; i++) {
      if (!check(nums[i])) return false;
    }
    return true;
  };

  assertEquals(subject(), baseline());
  const ratio = measureRatio(subject, baseline, 20_000);
  assertLess(
    ratio,
    12,
    `nested alljuxt ratio too high: ${ratio.toFixed(1)}x`,
  );
});

Deno.test("perf: pairRight and pairLeft avoid per-call juxt reconstruction", () => {
  const double = (x: number) => x * 2;
  const pr = pairRight(double);
  const pl = pairLeft(double);
  const nums = Array.from({ length: 50 }, (_, i) => i);

  const baseline = () => {
    let sum = 0;
    for (let i = 0; i < nums.length; i++) {
      const x = nums[i];
      const a = [x, double(x)];
      const b = [double(x), x];
      sum += a[1] + b[0];
    }
    return sum;
  };

  const subject = () => {
    let sum = 0;
    for (let i = 0; i < nums.length; i++) {
      const x = nums[i];
      const a = pr(x);
      const b = pl(x);
      sum += a[1] + b[0];
    }
    return sum;
  };

  assertEquals(subject(), baseline());
  const ratio = measureRatio(subject, baseline, 5_000);
  assertLess(
    ratio,
    5,
    `pairRight/pairLeft ratio too high: ${ratio.toFixed(1)}x`,
  );
});

Deno.test("perf: sync anymap and allmap stay close to native some/every", () => {
  const nums = Array.from({ length: 50 }, (_, i) => i);
  const isNeg = (x: number) => x < 0;
  const isNonNeg = (x: number) => x >= 0;
  const anyNeg = anymap(isNeg);
  const allNonNeg = allmap(isNonNeg);

  const baseline = () => nums.some(isNeg) || !nums.every(isNonNeg);
  const subject = () => anyNeg(nums) || !allNonNeg(nums);

  assertEquals(subject(), baseline());
  const ratio = measureRatio(subject, baseline, 10_000);
  assertLess(
    ratio,
    6,
    `anymap/allmap ratio too high: ${ratio.toFixed(1)}x`,
  );
});
