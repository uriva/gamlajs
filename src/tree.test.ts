import { assertEquals } from "@std/assert";
import { sum } from "./math.ts";
import { prop } from "./operator.ts";
import { findInTree, findInTreeExhaustive, reduceTree } from "./tree.ts";

Deno.test("reduceTree", () => {
  type Tree = { payload: number; children: Tree[] };
  assertEquals(
    reduceTree(
      prop<Tree>()("children"),
      (current: Tree, children: number[]) =>
        sum([current.payload, ...children]),
    )({
      payload: 7,
      children: [
        { payload: 3, children: [{ payload: 11, children: [] }] },
        { payload: 2, children: [] },
        { payload: 1, children: [] },
      ],
    }),
    24,
  );
});

Deno.test("findInTree and findInTreeExhaustive", () => {
  type Tree = { payload: number; children: Tree[] };
  const tree: Tree = {
    payload: 7,
    children: [
      { payload: 3, children: [{ payload: 11, children: [] }] },
      { payload: 3, children: [] },
      { payload: 1, children: [] },
    ],
  };
  const kids = prop<Tree>()("children");
  assertEquals(
    findInTree((t: Tree) => t.payload === 11, kids)(tree)?.payload,
    11,
  );
  assertEquals(findInTree((t: Tree) => t.payload === 99, kids)(tree), null);
  assertEquals(
    findInTreeExhaustive((t: Tree) => t.payload === 3, kids)(tree).length,
    2,
  );
});
