// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Exact line propagation (prefix/suffix feasibility DP) + backtracking search
// over line placements (single-cell branch when a line has too many placements).
// Trail-based backtracking: the grid only ever gains known cells, so a trail of
// set cell indices undoes a branch exactly, and propagation is incremental over
// a queue of dirty lines. Deterministic: fixed iteration order, no randomness.
// Node budget is the primary limiter (deterministic); the wall clock is only a
// backstop under the 60 s budget.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const START = Date.now();
const GLOBAL_DEADLINE = START + 54000; // grader allows 60 s for the whole set

import { UNKNOWN, FILLED, EMPTY, solveLine, linePlacements, lineCount, makeWorkspace } from './line.mjs';
const BRANCH_CAP = 24; // branch over a line's placements only when it has <= this many

// ---------------------------------------------------------------- puzzle input
function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [w, h] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  return { w, h, rows: lines.slice(1, 1 + h).map(clue), cols: lines.slice(1 + h, 1 + h + w).map(clue) };
}

// ---------------------------------------------------------------- solver
class Solver {
  constructor(puzzle) {
    this.p = puzzle;
    this.w = puzzle.w; this.h = puzzle.h;
    this.grid = new Int8Array(this.w * this.h); // 0 unknown, 1 filled, 2 empty
    this.trail = [];
    this.nodes = 0;
    this.nodeBudget = 2000000;
    this.deadline = GLOBAL_DEADLINE;
    this.dirtyR = new Uint8Array(this.h);
    this.dirtyC = new Uint8Array(this.w);
    this.queue = [];
    this.qhead = 0;
    this.buf = new Int8Array(Math.max(this.w, this.h));
    this.ws = makeWorkspace(Math.max(this.w, this.h), 70);
    // Placement-count cache for bestLine: a line's count is recomputed only
    // when one of its cells changed (counts are what bestLine scans for).
    this.rowCount = new Int32Array(this.h).fill(-1);
    this.colCount = new Int32Array(this.w).fill(-1);
    // Per-cell fill prior from the row/column clue densities (naive-Bayes
    // combine): orders placements and cell values by likelihood.
    this.prior = new Float64Array(this.w * this.h);
    const rowFill = puzzle.rows.map((b) => b.reduce((a, v) => a + v, 0));
    const colFill = puzzle.cols.map((b) => b.reduce((a, v) => a + v, 0));
    for (let y = 0; y < this.h; y++) {
      const r = Math.min(0.95, Math.max(0.05, rowFill[y] / this.w));
      for (let x = 0; x < this.w; x++) {
        const c = Math.min(0.95, Math.max(0.05, colFill[x] / this.h));
        this.prior[y * this.w + x] = (r * c) / (r * c + (1 - r) * (1 - c));
      }
    }
  }
  idx(x, y) { return y * this.w + x; }
  unknownCount() { return this.grid.length - this.trail.length; }
  markRow(y) { if (!this.dirtyR[y]) { this.dirtyR[y] = 1; this.queue.push(y); } }
  markCol(x) { if (!this.dirtyC[x]) { this.dirtyC[x] = 1; this.queue.push(this.h + x); } }
  // Set cell (x, y) to v. Returns 1 if it changed, 0 if it already held v,
  // -1 on a conflict with a known cell.
  setCell(x, y, v) {
    const i = y * this.w + x;
    const cur = this.grid[i];
    if (cur === UNKNOWN) {
      this.grid[i] = v;
      this.trail.push(i);
      this.rowCount[y] = -1;
      this.colCount[x] = -1;
      return 1;
    }
    return cur === v ? 0 : -1;
  }
  // Set a whole line from values; marks perpendicular lines dirty only for
  // the cells that changed. Returns false on conflict.
  setLine(isRow, k, vals) {
    if (isRow) {
      for (let x = 0; x < this.w; x++) {
        const v = vals[x];
        if (v === UNKNOWN) continue;
        const r = this.setCell(x, k, v);
        if (r < 0) return false;
        if (r > 0) this.markCol(x);
      }
    } else {
      for (let y = 0; y < this.h; y++) {
        const v = vals[y];
        if (v === UNKNOWN) continue;
        const r = this.setCell(k, y, v);
        if (r < 0) return false;
        if (r > 0) this.markRow(y);
      }
    }
    return true;
  }
  lineCells(isRow, k, out) {
    if (isRow) { for (let x = 0; x < this.w; x++) out[x] = this.grid[k * this.w + x]; }
    else { for (let y = 0; y < this.h; y++) out[y] = this.grid[y * this.w + k]; }
    return out;
  }
  // Propagate the dirty queue to a fixed point. Returns false on contradiction.
  propagate() {
    const { w, h, p, buf, ws } = this;
    while (this.qhead < this.queue.length) {
      const code = this.queue[this.qhead++];
      if (code < h) {
        const y = code;
        this.dirtyR[y] = 0;
        this.lineCells(true, y, buf);
        const { forced } = solveLine(w, p.rows[y], buf.subarray(0, w), ws);
        if (!forced) return false;
        for (let x = 0; x < w; x++) {
          const v = forced[x];
          if (v === UNKNOWN) continue;
          const r = this.setCell(x, y, v);
          if (r < 0) return false;
          if (r > 0) this.markCol(x);
        }
      } else {
        const x = code - h;
        this.dirtyC[x] = 0;
        this.lineCells(false, x, buf);
        const { forced } = solveLine(h, p.cols[x], buf.subarray(0, h), ws);
        if (!forced) return false;
        for (let y = 0; y < h; y++) {
          const v = forced[y];
          if (v === UNKNOWN) continue;
          const r = this.setCell(x, y, v);
          if (r < 0) return false;
          if (r > 0) this.markRow(y);
        }
      }
    }
    return true;
  }
  // Undo the trail to length L, restoring the dirty queue to exactly the
  // lines of the undone cells (the queue was empty at the branch point).
  undoTo(L) {
    this.queue.length = 0;
    this.qhead = 0;
    this.dirtyR.fill(0);
    this.dirtyC.fill(0);
    while (this.trail.length > L) {
      const i = this.trail.pop();
      this.grid[i] = UNKNOWN;
      const y = (i / this.w) | 0, x = i % this.w;
      this.rowCount[y] = -1;
      this.colCount[x] = -1;
      this.markRow(y);
      this.markCol(x);
    }
  }
  // Fewest-placement line (rows first, then columns), or null when every line
  // is already forced. Uses the count-only DP, cached per line.
  bestLine() {
    const { w, h, p, buf, ws } = this;
    let best = null;
    for (let y = 0; y < h; y++) {
      this.lineCells(true, y, buf);
      let hasUnknown = false;
      for (let x = 0; x < w; x++) if (buf[x] === UNKNOWN) { hasUnknown = true; break; }
      if (!hasUnknown) { this.rowCount[y] = 1; continue; }
      let count = this.rowCount[y];
      if (count < 0) { count = lineCount(w, p.rows[y], buf.subarray(0, w), ws); this.rowCount[y] = count; }
      if (count >= 2 && (!best || count < best.count)) {
        best = { isRow: true, k: y, count };
        if (count === 2) return best;
      }
    }
    for (let x = 0; x < w; x++) {
      this.lineCells(false, x, buf);
      let hasUnknown = false;
      for (let y = 0; y < h; y++) if (buf[y] === UNKNOWN) { hasUnknown = true; break; }
      if (!hasUnknown) { this.colCount[x] = 1; continue; }
      let count = this.colCount[x];
      if (count < 0) { count = lineCount(h, p.cols[x], buf.subarray(0, h), ws); this.colCount[x] = count; }
      if (count >= 2 && (!best || count < best.count)) {
        best = { isRow: false, k: x, count };
        if (count === 2) return best;
      }
    }
    return best;
  }
  search() {
    this.nodes++;
    if ((this.nodes & 1023) === 0) {
      if (this.nodes > this.nodeBudget || Date.now() > this.deadline) return false;
    }
    if (!this.propagate()) return false;
    if (this.unknownCount() === 0) return true;
    if (this.nodes > this.nodeBudget || Date.now() > this.deadline) return false;
    const mark = this.trail.length;
    const line = this.bestLine();
    if (line && line.count <= BRANCH_CAP) {
      const { w, h, p } = this;
      const n = line.isRow ? w : h;
      const buf = new Int8Array(n);
      this.lineCells(line.isRow, line.k, buf);
      // Exact count (<= BRANCH_CAP), so enumerating all placements is complete.
      const placements = linePlacements(n, line.isRow ? p.rows[line.k] : p.cols[line.k], buf);
      // Try the most likely placements first (by the per-cell prior).
      const scored = placements.map((pl) => {
        let s = 0;
        for (let i = 0; i < n; i++) {
          const pr = this.prior[line.isRow ? line.k * w + i : i * w + line.k];
          s += pl[i] === FILLED ? Math.log(pr) : Math.log(1 - pr);
        }
        return { pl, s };
      });
      scored.sort((a, b) => b.s - a.s);
      for (const { pl } of scored) {
        this.undoTo(mark);
        if (!this.setLine(line.isRow, line.k, pl)) continue;
        if (this.search()) return true;
        if (this.nodes > this.nodeBudget || Date.now() > this.deadline) { this.undoTo(mark); return false; }
      }
      this.undoTo(mark);
      return false;
    }
    // Fallback: branch on one unknown cell (first unknown of the most
    // constrained line, else the first unknown cell overall).
    let cx = -1, cy = -1;
    if (line) {
      const n = line.isRow ? this.w : this.h;
      const buf = new Int8Array(n);
      this.lineCells(line.isRow, line.k, buf);
      for (let i = 0; i < n; i++) if (buf[i] === UNKNOWN) {
        if (line.isRow) { cx = i; cy = line.k; } else { cx = line.k; cy = i; }
        break;
      }
    }
    if (cx < 0) {
      for (let i = 0; i < this.grid.length; i++) if (this.grid[i] === UNKNOWN) { cx = i % this.w; cy = (i / this.w) | 0; break; }
    }
    const at = this.idx(cx, cy);
    const pr = this.prior[at];
    const order = pr >= 0.5 ? [FILLED, EMPTY] : [EMPTY, FILLED];
    for (const v of order) {
      this.undoTo(mark);
      this.setCell(cx, cy, v);
      this.markRow(cy);
      this.markCol(cx);
      if (this.search()) return true;
      if (this.nodes > this.nodeBudget || Date.now() > this.deadline) { this.undoTo(mark); return false; }
    }
    this.undoTo(mark);
    return false;
  }
  solve() {
    for (let y = 0; y < this.h; y++) this.markRow(y);
    for (let x = 0; x < this.w; x++) this.markCol(x);
    const ok = this.search();
    return { grid: this.grid, solved: ok };
  }
}

// ---------------------------------------------------------------- main
const ids = readdirSync(IN).sort();
const jobs = ids.map((id) => {
  const puzzle = readPuzzle(readFileSync(join(IN, id, 'puzzle.txt'), 'utf8'));
  return { id, puzzle, area: puzzle.w * puzzle.h };
}).sort((a, b) => a.area - b.area);

for (let k = 0; k < jobs.length; k++) {
  const { id, puzzle } = jobs[k];
  const solver = new Solver(puzzle);
  // Count-based node budget (deterministic): the search outcome must not
  // depend on wall-clock speed, so the node budget — not the clock — decides
  // when a puzzle is abandoned. The clock is only an emergency backstop
  // against the grader's 60 s wall limit. 2500 nodes is far above what the
  // puzzles that solve need (<= 200) and far below what the hard ones would
  // consume, so the budget caps total time (~19 s here, leaving room for a
  // slower grader sandbox) while changing nothing solved.
  solver.nodeBudget = 2500;
  solver.deadline = GLOBAL_DEADLINE;
  const { grid, solved } = solver.solve();
  const lines = [];
  for (let y = 0; y < puzzle.h; y++) {
    let row = '';
    for (let x = 0; x < puzzle.w; x++) row += grid[y * puzzle.w + x] === FILLED ? '#' : '.';
    lines.push(row);
  }
  mkdirSync(join(OUT, id), { recursive: true });
  writeFileSync(join(OUT, id, 'solution.txt'), lines.join('\n') + '\n');
  console.error(`${id} ${puzzle.w}x${puzzle.h} ${solved ? 'SOLVED' : 'unsolved'} nodes=${solver.nodes} ${Date.now() - START}ms`);
}
