export const UNKNOWN = 0, FILLED = 1, EMPTY = 2;
export const COUNT_CAP = 65;

// For one line (length n, blocks, cells of UNKNOWN/FILLED/EMPTY) compute:
//   forced: Int8Array, FILLED/EMPTY where forced, UNKNOWN otherwise; null on contradiction.
//   count:  number of valid placements, capped at COUNT_CAP+1.
// pref[i][p]: first i blocks fit in cells[0..p). suff[i][p]: blocks i.. fit in cells[p..n).
export function solveLine(n, blocks, cells, ws) {
  const m = blocks.length;
  const fillPref = ws ? ws.fillPref : new Int32Array(n + 1);
  const empPref = ws ? ws.empPref : new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    fillPref[i + 1] = fillPref[i] + (cells[i] === FILLED ? 1 : 0);
    empPref[i + 1] = empPref[i] + (cells[i] === EMPTY ? 1 : 0);
  }
  const noFill = (a, b) => fillPref[b] - fillPref[a] === 0;
  const noEmp = (a, b) => empPref[b] - empPref[a] === 0;

  const W = n + 1;
  const pref = ws ? ws.pref : new Uint8Array((m + 1) * W);
  const suff = ws ? ws.suff : new Uint8Array((m + 1) * W);
  const cnt = ws ? ws.cnt : new Int32Array((m + 1) * W);
  const P = (i, p) => pref[i * W + p];
  const S = (i, p) => suff[i * W + p];
  const C = (i, p) => cnt[i * W + p];

  for (let p = 0; p <= n; p++) {
    pref[p] = noFill(0, p) ? 1 : 0;
    cnt[p] = noFill(0, p) ? 1 : 0;
    suff[m * W + p] = noFill(p, n) ? 1 : 0;
  }
  for (let i = 1; i <= m; i++) {
    const L = blocks[i - 1];
    for (let p = 0; p <= n; p++) {
      let ok = 0, c = 0;
      if (p > 0 && cells[p - 1] !== FILLED && P(i, p - 1)) { ok = 1; c += C(i, p - 1); }
      const s = p - L;
      if (s >= 0 && noEmp(s, p) && (s === 0 || cells[s - 1] !== FILLED) && P(i - 1, s === 0 ? 0 : s - 1)) {
        ok = 1; c += C(i - 1, s === 0 ? 0 : s - 1);
      }
      pref[i * W + p] = ok;
      cnt[i * W + p] = c > COUNT_CAP ? COUNT_CAP + 1 : c;
    }
  }
  for (let i = m - 1; i >= 0; i--) {
    const L = blocks[i];
    for (let p = n; p >= 0; p--) {
      let ok = 0;
      if (p < n && cells[p] !== FILLED && S(i, p + 1)) ok = 1;
      const e = p + L;
      if (e <= n && noEmp(p, e) && (e === n || cells[e] !== FILLED) && S(i + 1, e === n ? n : e + 1)) ok = 1;
      suff[i * W + p] = ok;
    }
  }
  if (!P(m, n)) return { forced: null, count: 0 };

  const forced = new Int8Array(n);
  // A cell can be filled iff some block has a feasible start covering it.
  // Feasible starts per block, marked with a difference array (O(m*n) total).
  const diff = ws ? ws.diff : new Int32Array(n + 1);
  diff.fill(0, 0, n + 1);
  for (let i = 0; i < m; i++) {
    const L = blocks[i];
    for (let s = 0; s + L <= n; s++) {
      const e = s + L;
      if (noEmp(s, e) && (s === 0 || cells[s - 1] !== FILLED) && (e === n || cells[e] !== FILLED)
        && P(i, s === 0 ? 0 : s - 1) && S(i + 1, e === n ? n : e + 1)) {
        diff[s]++; diff[e]--;
      }
    }
  }
  const canEmptyAt = (x) => {
    if (cells[x] === FILLED) return false;
    for (let i = 0; i <= m; i++) if (P(i, x) && S(i, x + 1)) return true;
    return false;
  };
  let cover = 0;
  for (let x = 0; x < n; x++) {
    cover += diff[x];
    const canFill = cover > 0;
    const canEmpty = canEmptyAt(x);
    if (!canFill && !canEmpty) return { forced: null, count: 0 };
    forced[x] = canFill && !canEmpty ? FILLED : (!canFill && canEmpty ? EMPTY : UNKNOWN);
  }
  return { forced, count: C(m, n) };
}

// Enumerate valid placements of a line (as arrays of filled cells), guided by
// the suff table so no dead ends are explored. Stops after `limit` placements.
export function linePlacements(n, blocks, cells, limit) {
  const m = blocks.length;
  const LIM = limit === undefined ? Infinity : limit;
  const fillPref = new Int32Array(n + 1);
  const empPref = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    fillPref[i + 1] = fillPref[i] + (cells[i] === FILLED ? 1 : 0);
    empPref[i + 1] = empPref[i] + (cells[i] === EMPTY ? 1 : 0);
  }
  const noFill = (a, b) => fillPref[b] - fillPref[a] === 0;
  const noEmp = (a, b) => empPref[b] - empPref[a] === 0;
  const W = n + 1;
  const suff = new Uint8Array((m + 1) * W);
  for (let p = 0; p <= n; p++) suff[m * W + p] = noFill(p, n) ? 1 : 0;
  for (let i = m - 1; i >= 0; i--) {
    const L = blocks[i];
    for (let p = n; p >= 0; p--) {
      let ok = 0;
      if (p < n && cells[p] !== FILLED && suff[i * W + p + 1]) ok = 1;
      const e = p + L;
      if (e <= n && noEmp(p, e) && (e === n || cells[e] !== FILLED) && suff[(i + 1) * W + (e === n ? n : e + 1)]) ok = 1;
      suff[i * W + p] = ok;
    }
  }
  const out = [];
  const starts = new Int32Array(m);
  (function place(i, minPos) {
    if (out.length >= LIM) return;
    if (i === m) {
      if (noFill(Math.min(minPos, n), n)) {
        const cellsOut = new Int8Array(n).fill(EMPTY);
        for (let b = 0; b < m; b++) for (let x = starts[b]; x < starts[b] + blocks[b]; x++) cellsOut[x] = FILLED;
        out.push(cellsOut);
      }
      return;
    }
    const L = blocks[i];
    for (let s = minPos; s + L <= n; s++) {
      const e = s + L;
      if (noFill(minPos, s) && noEmp(s, e) && (s === 0 || cells[s - 1] !== FILLED) && (e === n || cells[e] !== FILLED)
        && suff[(i + 1) * W + (e === n ? n : e + 1)]) {
        starts[i] = s;
        place(i + 1, e + 1);
        if (out.length >= LIM) return;
      }
    }
  })(0, 0);
  return out;
}


// Count-only placement count (capped), for picking the branching line.
// Uses the same pref recurrence as solveLine but no suff/forced work.
export function lineCount(n, blocks, cells, ws) {
  const m = blocks.length;
  const W = n + 1;
  const fillPref = ws ? ws.fillPref : new Int32Array(n + 1);
  const empPref = ws ? ws.empPref : new Int32Array(n + 1);
  const pref = ws ? ws.pref : new Uint8Array((m + 1) * W);
  const cnt = ws ? ws.cnt : new Int32Array((m + 1) * W);
  for (let i = 0; i < n; i++) {
    fillPref[i + 1] = fillPref[i] + (cells[i] === FILLED ? 1 : 0);
    empPref[i + 1] = empPref[i] + (cells[i] === EMPTY ? 1 : 0);
  }
  const noFill = (a, b) => fillPref[b] - fillPref[a] === 0;
  const noEmp = (a, b) => empPref[b] - empPref[a] === 0;
  for (let p = 0; p <= n; p++) {
    pref[p] = noFill(0, p) ? 1 : 0;
    cnt[p] = noFill(0, p) ? 1 : 0;
  }
  for (let i = 1; i <= m; i++) {
    const L = blocks[i - 1];
    for (let p = 0; p <= n; p++) {
      let ok = 0, c = 0;
      if (p > 0 && cells[p - 1] !== FILLED && pref[i * W + p - 1]) { ok = 1; c += cnt[i * W + p - 1]; }
      const s = p - L;
      if (s >= 0 && noEmp(s, p) && (s === 0 || cells[s - 1] !== FILLED) && pref[(i - 1) * W + (s === 0 ? 0 : s - 1)]) {
        ok = 1; c += cnt[(i - 1) * W + (s === 0 ? 0 : s - 1)];
      }
      pref[i * W + p] = ok;
      cnt[i * W + p] = c > COUNT_CAP ? COUNT_CAP + 1 : c;
    }
  }
  return pref[m * W + n] ? cnt[m * W + n] : 0;
}

// Scratch workspace reused across solveLine/lineCount calls (single-threaded,
// no reentrancy): sized for the largest line the solver will meet.
export function makeWorkspace(maxN, maxM) {
  const W = maxN + 1;
  return {
    fillPref: new Int32Array(maxN + 1),
    empPref: new Int32Array(maxN + 1),
    pref: new Uint8Array((maxM + 1) * W),
    suff: new Uint8Array((maxM + 1) * W),
    cnt: new Int32Array((maxM + 1) * W),
    diff: new Int32Array(maxN + 1),
  };
}
