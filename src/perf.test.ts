import { assert, assertEquals, assertLess } from "@std/assert";
import { allmap, anymap, slidingWindow, sortKey } from "./array.ts";
import { complement, pipe } from "./composition.ts";
import { cond, lazyCond } from "./conditional.ts";
import { filter } from "./filter.ts";
import { alljuxt, anyjuxt, juxt, pairLeft, pairRight, stack } from "./juxt.ts";
import { map, mapCat } from "./map.ts";
import { applySpec, groupBy, mapTerminals, valMap } from "./mapping.ts";
import { rate } from "./math.ts";
import { between, equals } from "./operator.ts";
import { isPromise } from "./promise.ts";
import { trim } from "./string.ts";
import { findInTree, findInTreeExhaustive, reduceTree } from "./tree.ts";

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

Deno.test("perf: cond and lazyCond stay close to if/else chain", () => {
  const c = cond([
    [(x: number) => x < 10, (x: number) => x * 2],
    [(x: number) => x < 20, (x: number) => x + 5],
    [(x: number) => x < 30, (x: number) => x - 3],
    [(_x: number) => true, (x: number) => x],
  ]);
  const lc = lazyCond([
    [(x: number) => x < 10, (x: number) => x * 2],
    [(x: number) => x < 20, (x: number) => x + 5],
    [(x: number) => x < 30, (x: number) => x - 3],
    [(_x: number) => true, (x: number) => x],
  ]);
  const inputs = [5, 15, 25, 35];

  const baseline = () => {
    let s = 0;
    for (let i = 0; i < inputs.length; i++) {
      const x = inputs[i];
      s += x < 10 ? x * 2 : x < 20 ? x + 5 : x < 30 ? x - 3 : x;
    }
    return s;
  };
  const subjectCond = () => {
    let s = 0;
    for (let i = 0; i < inputs.length; i++) s += c(inputs[i]);
    return s;
  };
  const subjectLazy = () => {
    let s = 0;
    for (let i = 0; i < inputs.length; i++) s += lc(inputs[i]);
    return s;
  };

  assertEquals(subjectCond(), baseline());
  assertEquals(subjectLazy(), baseline());
  const rCond = measureRatio(subjectCond, baseline, 15_000);
  const rLazy = measureRatio(subjectLazy, baseline, 15_000);
  assertLess(rCond, 25, `cond ratio too high: ${rCond.toFixed(1)}x`);
  assertLess(rLazy, 25, `lazyCond ratio too high: ${rLazy.toFixed(1)}x`);
});

Deno.test("perf: tree traversals avoid per-node closure and errorBoundry allocations", () => {
  type Node = { v: number; children: Node[] };
  const makeTree = (depth: number): Node =>
    depth === 0
      ? { v: 1, children: [] }
      : { v: depth, children: [makeTree(depth - 1), makeTree(depth - 1)] };
  const tree = makeTree(5); // 63 nodes

  const getKids = (n: Node) => n.children;
  const sumNode = (n: Node, kids: number[]) => {
    let s = n.v;
    for (let i = 0; i < kids.length; i++) s += kids[i];
    return s;
  };
  const rTree = reduceTree(getKids, sumNode);
  const findLeaf = findInTree((n: Node) => n.v === 0, getKids);
  const findAll = findInTreeExhaustive((n: Node) => n.v === 1, getKids);

  const baselineReduce = (n: Node): number => {
    const kids = n.children;
    let s = n.v;
    for (let i = 0; i < kids.length; i++) s += baselineReduce(kids[i]);
    return s;
  };
  const baselineFindAll = (n: Node, out: Node[]): Node[] => {
    if (n.v === 1) out.push(n);
    for (let i = 0; i < n.children.length; i++) {
      baselineFindAll(n.children[i], out);
    }
    return out;
  };

  assertEquals(rTree(tree), baselineReduce(tree));
  assertEquals(findLeaf(tree), null);
  assertEquals(findAll(tree).length, baselineFindAll(tree, []).length);

  const rReduce = measureRatio(
    () => rTree(tree),
    () => baselineReduce(tree),
    500,
  );
  const rFindAll = measureRatio(
    () => findAll(tree),
    () => baselineFindAll(tree, []),
    2_000,
  );
  assertLess(rReduce, 10, `reduceTree ratio too high: ${rReduce.toFixed(1)}x`);
  assertLess(
    rFindAll,
    5,
    `findInTreeExhaustive ratio too high: ${rFindAll.toFixed(1)}x`,
  );
});

Deno.test("perf: mapping helpers (applySpec, mapTerminals, valMap, groupBy)", () => {
  type Input = { x: number; y: number; z: number };
  const inp: Input = { x: 2, y: 3, z: 4 };
  const spec = applySpec({
    a: (o: Input) => o.x + 1,
    b: { c: (o: Input) => o.y * 2, d: (o: Input) => o.z - 1 },
  });
  const baselineSpec = () => ({
    a: inp.x + 1,
    b: { c: inp.y * 2, d: inp.z - 1 },
  });
  assertEquals(spec(inp) as unknown, baselineSpec());
  const rSpec = measureRatio(() => spec(inp), baselineSpec, 1_000);
  assertLess(rSpec, 25, `applySpec ratio too high: ${rSpec.toFixed(1)}x`);

  const nested = { a: { x: 1, y: 2 }, b: [3, 4, 5], c: 6 };
  const mt = mapTerminals((n: number) => n + 1);
  const baselineMt = () => ({
    a: { x: nested.a.x + 1, y: nested.a.y + 1 },
    b: nested.b.map((n) => n + 1),
    c: nested.c + 1,
  });
  assertEquals(mt(nested), baselineMt());
  const rMt = measureRatio(() => mt(nested), baselineMt, 1_000);
  assertLess(rMt, 15, `mapTerminals ratio too high: ${rMt.toFixed(1)}x`);

  const obj = { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 };
  const vm = valMap((x: number) => x * 2);
  const baselineVm = () => {
    const out: Record<string, number> = {};
    for (const k of Object.keys(obj)) out[k] = obj[k as keyof typeof obj] * 2;
    return out;
  };
  assertEquals(vm(obj), baselineVm());
  const rVm = measureRatio(() => vm(obj), baselineVm, 5_000);
  assertLess(rVm, 5, `valMap ratio too high: ${rVm.toFixed(1)}x`);

  const words = Array.from({ length: 100 }, (_, i) => `k${i % 10}_${i}`);
  const gb = groupBy((w: string) => w[1]);
  const baselineGb = () => {
    const out: Record<string, string[]> = {};
    for (const w of words) {
      const k = w[1];
      (out[k] ??= []).push(w);
    }
    return out;
  };
  assertEquals(gb(words), baselineGb());
  const rGb = measureRatio(() => gb(words), baselineGb, 2_000);
  assertLess(rGb, 5, `groupBy ratio too high: ${rGb.toFixed(1)}x`);
});

Deno.test("perf: trim, rate, slidingWindow, and tuple sortKey", () => {
  const trimPunct = trim(["/", "-", ".", " ", "_"]);
  const str = "--/hello_world/.--";
  const chars = new Set(["/", "-", ".", " ", "_"]);
  const baselineTrim = () => {
    let s = 0;
    while (s < str.length && chars.has(str[s])) s++;
    let e = str.length - 1;
    while (e >= s && chars.has(str[e])) e--;
    return str.slice(s, e + 1);
  };
  assertEquals(trimPunct(str), baselineTrim());
  const rTrim = measureRatio(() => trimPunct(str), baselineTrim, 20_000);
  assertLess(rTrim, 3, `trim ratio too high: ${rTrim.toFixed(1)}x`);

  const nums = Array.from({ length: 200 }, (_, i) => i - 100);
  const posRate = rate((x: number) => x > 0);
  const baselineRate = () => {
    let c = 0;
    for (let i = 0; i < nums.length; i++) if (nums[i] > 0) c++;
    return c / nums.length;
  };
  assertEquals(posRate(nums), baselineRate());
  const rRate = measureRatio(() => posRate(nums), baselineRate, 5_000);
  assertLess(rRate, 6, `rate ratio too high: ${rRate.toFixed(1)}x`);

  const sw = slidingWindow<number>(3);
  const baselineSw = () => {
    const out: number[][] = [];
    for (let i = 0; i <= nums.length - 3; i++) out.push(nums.slice(i, i + 3));
    return out;
  };
  assertEquals(sw(nums), baselineSw());
  const rSw = measureRatio(() => sw(nums), baselineSw, 2_000);
  assertLess(rSw, 2.5, `slidingWindow ratio too high: ${rSw.toFixed(1)}x`);

  const items = Array.from({ length: 60 }, (_, i) => ({
    a: i % 7,
    b: 60 - i,
  }));
  const sk = sortKey((x: { a: number; b: number }) => [x.a, x.b]);
  const baselineSk = () => items.slice().sort((p, q) => p.a - q.a || p.b - q.b);
  assertEquals(sk(items), baselineSk());
  const rSk = measureRatio(() => sk(items), baselineSk, 1_000);
  assertLess(rSk, 6, `tuple sortKey ratio too high: ${rSk.toFixed(1)}x`);
});
