# General

## Continuous Simplification

- **Actively simplify as you go:** Every time you touch a file or fix a bug,
  look for opportunities to delete dead code, collapse duplicated logic into
  shared helpers, flatten nesting, and shrink local complexity rather than
  stacking new layers on top of old ones.
- **Fix the root mechanism, not symptoms:** Prefer removing an unnecessary
  abstraction, branch, or special case over adding another defensive patch or
  flag.
- **Net-simpler diffs:** Leave every module you touch cleaner, smaller, and
  easier to read than you found it, without changing unrelated behavior.
