import { isPromise } from "./promise.ts";

/**
 * Fold a tree by reducing each node with the results of its children.
 * @example
 * // Sum values in a tree
 * reduceTree((n)=>n.children, (n, kids)=> n.value + kids.reduce((a,b)=>a+b,0))(root)
 */
export const reduceTree = <Tree, R>(
  getChildren: (tree: Tree) => Tree[],
  reduce: (current: Tree, children: R[]) => R,
): (tree: Tree) => R => {
  const walk = (tree: Tree): R => {
    const children = getChildren(tree);
    const len = children.length;
    const mapped = new Array<R>(len);
    let anyPromise = false;
    for (let i = 0; i < len; i++) {
      const r = walk(children[i]);
      mapped[i] = r;
      if (!anyPromise && isPromise(r)) anyPromise = true;
    }
    return reduce(tree, (anyPromise ? Promise.all(mapped) : mapped) as R[]);
  };
  return walk;
};

/** Depth-first search for a node that matches a predicate. */
export const findInTree = <T>(
  predicate: (t: T) => boolean,
  children: (t: T) => T[],
): (t: T) => null | T => {
  const walk = (t: T): null | T => {
    if (predicate(t)) return t;
    for (const child of children(t)) {
      const result = walk(child);
      if (result) return result;
    }
    return null;
  };
  return walk;
};

/** Return all nodes that match a predicate using DFS. */
export const findInTreeExhaustive = <T>(
  predicate: (t: T) => boolean,
  children: (t: T) => T[],
): (t: T) => T[] => {
  const walk = (t: T, results: T[]): void => {
    if (predicate(t)) results.push(t);
    for (const child of children(t)) {
      walk(child, results);
    }
  };
  return (t: T): T[] => {
    const results: T[] = [];
    walk(t, results);
    return results;
  };
};
