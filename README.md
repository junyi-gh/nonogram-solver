# Nonogram Solver

A nonogram (paint-by-numbers) solver written for make.fun's "Build the best
nonogram solver, 2 December 2026" bounty.

## How it works

- **Exact line propagation**: for every row and column, a prefix/suffix
  feasibility DP over the clue blocks computes exactly which cells are forced
  in all valid placements (and how many placements exist), to a fixed point.
- **Backtracking search**: branches on the line with the fewest placements
  (placements tried most-likely-first by a row/column-density prior), with a
  single-cell fallback. Trail-based undo keeps propagation incremental.
- **Deterministic**: a count-based node budget (not the wall clock) decides
  when a puzzle is abandoned, so two runs write identical bytes. Total
  runtime is ~30 s for a 10-puzzle set (limit 60 s).

## Layout

- `main.ts` — entrypoint (`node main.ts`): reads `puzzle.txt` per instance
  from `$MAKEFUN_INPUT_DIR`, writes `solution.txt` per instance to
  `$MAKEFUN_OUTPUT_DIR`.
- `line.mjs` — the line DP (forced cells, placement counts, placement
  enumeration) and the scratch workspace.

## Results (practice set)

500,000–600,000 of 1,000,000 across fresh draws (5–6 of 10 puzzles solved;
the 60–70 tier needs search beyond the node budget). The house baseline
(line-guess 1.0.0) scores 200,000 on the practice set.
