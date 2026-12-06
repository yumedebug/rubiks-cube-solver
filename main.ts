// Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver" bounty.
// Two-phase (Kociemba) search with iterative improvement under a fixed node
// budget: the search is budgeted by node count, never by the clock, so two
// runs on the same set produce byte-identical answers. Both the cube and its
// inverse are solved and the shorter solution wins.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cubie cube
// Corners: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB
// Edges:   0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB, 8 FR, 9 FL, 10 BL, 11 BR
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = [
  ['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'],
  ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B'],
];
const EDGE_COLOR = [
  ['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'], ['D', 'R'], ['D', 'F'],
  ['D', 'L'], ['D', 'B'], ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R'],
];

// Basic quarter-turn moves in cubie form (Kociemba's move cubes).
const MOVE_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const MOVE_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const MOVE_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const MOVE_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];
// All 18 moves: index = face * 3 + (power - 1); power 1, 2, 3 quarter turns.
const CP18 = [], CO18 = [], EP18 = [], EO18 = [];
for (let f = 0; f < 6; f++) {
  let cp = [0, 1, 2, 3, 4, 5, 6, 7], co = [0, 0, 0, 0, 0, 0, 0, 0];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo = new Array(12).fill(0);
  for (let p = 0; p < 3; p++) {
    const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
    for (let i = 0; i < 8; i++) { ncp[i] = cp[MOVE_CP[f][i]]; nco[i] = (co[MOVE_CP[f][i]] + MOVE_CO[f][i]) % 3; }
    for (let i = 0; i < 12; i++) { nep[i] = ep[MOVE_EP[f][i]]; neo[i] = (eo[MOVE_EP[f][i]] + MOVE_EO[f][i]) % 2; }
    cp = ncp; co = nco; ep = nep; eo = neo;
    CP18.push(cp); CO18.push(co); EP18.push(ep); EO18.push(eo);
  }
}

function parseFacelets(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const f = CORNER_FACELET[i];
    const cols = [s[f[0]], s[f[1]], s[f[2]]];
    let ori = 0;
    while (ori < 3 && cols[ori] !== 'U' && cols[ori] !== 'D') ori++;
    const cubieColor = cols[ori]; // the U/D colour of the cubie sitting here
    const a = cols[(ori + 1) % 3], b = cols[(ori + 2) % 3];
    let j = 0;
    while (j < 8 && !(CORNER_COLOR[j][0] === cubieColor && CORNER_COLOR[j][1] === a && CORNER_COLOR[j][2] === b)) j++;
    if (j === 8) return null;
    cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const f = EDGE_FACELET[i];
    const cols = [s[f[0]], s[f[1]]];
    let j = 0;
    while (j < 12 && !(EDGE_COLOR[j][0] === cols[0] && EDGE_COLOR[j][1] === cols[1]) &&
           !(EDGE_COLOR[j][1] === cols[0] && EDGE_COLOR[j][0] === cols[1])) j++;
    if (j === 12) return null;
    ep[i] = j;
    eo[i] = EDGE_COLOR[j][0] === cols[0] ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

function applyMove(c, m) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const mcp = CP18[m], mco = CO18[m], mep = EP18[m], meo = EO18[m];
  for (let i = 0; i < 8; i++) { cp[i] = c.cp[mcp[i]]; co[i] = (c.co[mcp[i]] + mco[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = c.ep[mep[i]]; eo[i] = (c.eo[mep[i]] + meo[i]) % 2; }
  return { cp, co, ep, eo };
}

function invertCube(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; }
  for (let i = 0; i < 8; i++) { co[i] = (3 - c.co[cp[i]]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; }
  for (let i = 0; i < 12; i++) { eo[i] = c.eo[ep[i]]; }
  return { cp, co, ep, eo };
}

// ------------------------------------------------------------ coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function binom(n, k) {
  if (n < k || k < 0) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1);
  return r;
}
function twistCoord(c) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + c.co[i];
  return t;
}
function flipCoord(c) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + c.eo[i];
  return f;
}
function sliceCoord(c) {
  // rank of the set of positions holding the four slice edges (8..11)
  let rank = 0, seen = 0;
  for (let i = 0; i < 12; i++) {
    if (c.ep[i] >= 8) { seen++; rank += binom(i, seen); }
  }
  return rank;
}
const SLICE_GOAL = 494; // positions {8, 9, 10, 11}
function permRank(p) {
  let rank = 0;
  const n = p.length;
  for (let i = 0; i < n - 1; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    rank += smaller * FACT[n - 1 - i];
  }
  return rank;
}
function cornerPermCoord(c) { return permRank(c.cp); }
function edgePermCoord(c) { return permRank(c.ep.slice(0, 8)); }
function slicePermCoord(c) {
  return permRank([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8]);
}

// Coordinate move tables, built once from the cubie moves.
function buildCoordTables() {
  const twistMove = new Uint16Array(2187 * 18);
  const flipMove = new Uint16Array(2048 * 18);
  const sliceMove = new Uint16Array(495 * 18);
  const cornerMove = new Uint16Array(40320 * 18);
  const edgeMove = new Uint16Array(40320 * 18);
  const slicePermMove = new Uint16Array(24 * 18);
  const base = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: new Array(12).fill(0) };
  // twist representatives
  for (let t = 0; t < 2187; t++) {
    const co = new Array(8).fill(0);
    let x = t, sum = 0;
    for (let i = 6; i >= 0; i--) { co[i] = x % 3; sum += co[i]; x = (x / 3) | 0; }
    co[7] = (3 - (sum % 3)) % 3;
    const cube = { cp: base.cp, co, ep: base.ep, eo: base.eo };
    for (let m = 0; m < 18; m++) twistMove[t * 18 + m] = twistCoord(applyMove(cube, m));
  }
  for (let f = 0; f < 2048; f++) {
    const eo = new Array(12).fill(0);
    let sum = 0;
    for (let i = 0; i < 11; i++) { eo[i] = (f >> (10 - i)) & 1; sum += eo[i]; }
    eo[11] = sum % 2;
    const cube = { cp: base.cp, co: base.co, ep: base.ep, eo };
    for (let m = 0; m < 18; m++) flipMove[f * 18 + m] = flipCoord(applyMove(cube, m));
  }
  for (let s = 0; s < 495; s++) {
    // unrank: positions of the four slice edges
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3];
    const pos = [];
    let rest = s;
    for (let k = 4; k >= 1; k--) {
      let p = k - 1;
      while (binom(p + 1, k) <= rest) p++;
      pos.push(p); rest -= binom(p, k);
    }
    pos.reverse();
    const inSlice = new Array(12).fill(false);
    for (const p of pos) inSlice[p] = true;
    let ud = 0, sl = 8;
    for (let i = 0; i < 12; i++) ep[i] = inSlice[i] ? sl++ : ud++;
    const cube = { cp: base.cp, co: base.co, ep, eo: base.eo };
    for (let m = 0; m < 18; m++) sliceMove[s * 18 + m] = sliceCoord(applyMove(cube, m));
  }
  const unrankPerm = (rank, n) => {
    const p = [], avail = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i >= 0; i--) {
      const f = FACT[i];
      const idx = (rank / f) | 0;
      rank -= idx * f;
      p.push(avail.splice(idx, 1)[0]);
    }
    return p;
  };
  for (let r = 0; r < 40320; r++) {
    const cp = unrankPerm(r, 8);
    const cubeC = { cp, co: base.co, ep: base.ep, eo: base.eo };
    const ep8 = unrankPerm(r, 8);
    const ep = [...ep8, 8, 9, 10, 11];
    const cubeE = { cp: base.cp, co: base.co, ep, eo: base.eo };
    for (let m = 0; m < 18; m++) {
      cornerMove[r * 18 + m] = cornerPermCoord(applyMove(cubeC, m));
      edgeMove[r * 18 + m] = edgePermCoord(applyMove(cubeE, m));
    }
  }
  for (let r = 0; r < 24; r++) {
    const sp = unrankPerm(r, 4).map(v => v + 8);
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, ...sp];
    const cube = { cp: base.cp, co: base.co, ep, eo: base.eo };
    for (let m = 0; m < 18; m++) slicePermMove[r * 18 + m] = slicePermCoord(applyMove(cube, m));
  }
  return { twistMove, flipMove, sliceMove, cornerMove, edgeMove, slicePermMove };
}

// Pruning tables by BFS from the goal over coordinate pairs.
function buildPruning(size, goalIndex, step) {
  const table = new Uint8Array(size).fill(0xff);
  table[goalIndex] = 0;
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  queue[tail++] = goalIndex;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur] + 1;
    step(cur, (next) => {
      if (table[next] === 0xff) { table[next] = d; queue[tail++] = next; }
    });
  }
  return table;
}

const T = buildCoordTables();
const pruneTwistSlice = buildPruning(495 * 2187, SLICE_GOAL * 2187 + 0, (cur, emit) => {
  const slice = (cur / 2187) | 0, twist = cur % 2187;
  for (let m = 0; m < 18; m++) {
    emit(T.sliceMove[slice * 18 + m] * 2187 + T.twistMove[twist * 18 + m]);
  }
});
const pruneFlipSlice = buildPruning(495 * 2048, SLICE_GOAL * 2048 + 0, (cur, emit) => {
  const slice = (cur / 2048) | 0, flip = cur % 2048;
  for (let m = 0; m < 18; m++) {
    emit(T.sliceMove[slice * 18 + m] * 2048 + T.flipMove[flip * 18 + m]);
  }
});
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U U2 U' D D2 D' R2 F2 L2 B2
const pruneCornerSlicePerm = buildPruning(24 * 40320, 0, (cur, emit) => {
  const sp = (cur / 40320) | 0, cp = cur % 40320;
  for (const m of PHASE2_MOVES) {
    emit(T.slicePermMove[sp * 18 + m] * 40320 + T.cornerMove[cp * 18 + m]);
  }
});
const pruneEdgeSlicePerm = buildPruning(24 * 40320, 0, (cur, emit) => {
  const sp = (cur / 40320) | 0, ep = cur % 40320;
  for (const m of PHASE2_MOVES) {
    emit(T.slicePermMove[sp * 18 + m] * 40320 + T.edgeMove[ep * 18 + m]);
  }
});

// ------------------------------------------------------------------- search
let nodes = 0;
let nodeBudget = 0;
const OPPOSITE = [3, 4, 5, 0, 1, 2];
function moveAllowed(face, lastFace) {
  if (lastFace < 0) return true;
  if (face === lastFace) return false;
  if (face === OPPOSITE[lastFace] && face < lastFace) return false;
  return true;
}

const p2path = [];
function phase2Search(cp, ep, sp, depthLeft, lastFace) {
  nodes++;
  if (nodes > nodeBudget) return false;
  if (depthLeft === 0) return cp === 0 && ep === 0 && sp === 0;
  const h = Math.max(
    pruneCornerSlicePerm[sp * 40320 + cp],
    pruneEdgeSlicePerm[sp * 40320 + ep],
  );
  if (h > depthLeft) return false;
  for (const m of PHASE2_MOVES) {
    const face = (m / 3) | 0;
    if (!moveAllowed(face, lastFace)) continue;
    p2path.push(m);
    if (phase2Search(
      T.cornerMove[cp * 18 + m],
      T.edgeMove[ep * 18 + m],
      T.slicePermMove[sp * 18 + m],
      depthLeft - 1, face,
    )) return true;
    p2path.pop();
  }
  return false;
}
// IDA* for phase 2: returns the move list of length <= limit, or null.
function phase2Solve(cubie, limit) {
  const cp = cornerPermCoord(cubie), ep = edgePermCoord(cubie), sp = slicePermCoord(cubie);
  const lb = Math.max(pruneCornerSlicePerm[sp * 40320 + cp], pruneEdgeSlicePerm[sp * 40320 + ep]);
  for (let d = lb; d <= limit; d++) {
    p2path.length = 0;
    if (phase2Search(cp, ep, sp, d, -1)) return [...p2path];
    if (nodes > nodeBudget) return null;
  }
  return null;
}

const p1path = [];
let best = null; // best full move list so far
let startCube = null;
function phase1Enum(twist, flip, slice, depthLeft, lastFace) {
  nodes++;
  if (nodes > nodeBudget) return;
  if (depthLeft === 0) {
    if (twist === 0 && flip === 0 && slice === SLICE_GOAL) {
      // Reached the subgroup: rebuild the cubie and try to finish within best.
      let cubie = startCube;
      for (const m of p1path) cubie = applyMove(cubie, m);
      const limit = (best ? best.length : 25) - p1path.length - 1;
      if (limit < 0) return;
      const sp = slicePermCoord(cubie);
      const lb2 = Math.max(
        pruneCornerSlicePerm[sp * 40320 + cornerPermCoord(cubie)],
        pruneEdgeSlicePerm[sp * 40320 + edgePermCoord(cubie)],
      );
      if (lb2 > limit) return;
      const rest = phase2Solve(cubie, limit);
      if (rest) best = [...p1path, ...rest];
    }
    return;
  }
  const h = Math.max(
    pruneTwistSlice[slice * 2187 + twist],
    pruneFlipSlice[slice * 2048 + flip],
  );
  if (h > depthLeft) return;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (!moveAllowed(face, lastFace)) continue;
    p1path.push(m);
    phase1Enum(
      T.twistMove[twist * 18 + m],
      T.flipMove[flip * 18 + m],
      T.sliceMove[slice * 18 + m],
      depthLeft - 1, face,
    );
    p1path.pop();
    if (nodes > nodeBudget) return;
  }
}

function solveView(cubie, budget) {
  nodes = 0;
  best = null;
  startCube = cubie;
  // First, one greedy pass to get a finite solution: minimal phase 1, then
  // minimal phase 2. It gets a small slice of the budget.
  nodeBudget = Math.min(budget, 200000);
  const twist = twistCoord(cubie), flip = flipCoord(cubie), slice = sliceCoord(cubie);
  const h1 = Math.max(pruneTwistSlice[slice * 2187 + twist], pruneFlipSlice[slice * 2048 + flip]);
  for (let d1 = h1; d1 <= 16 && !best; d1++) {
    p1path.length = 0;
    phase1EnumFirst(twist, flip, slice, d1, -1);
    if (nodes > nodeBudget) break;
  }
  if (!best) { nodeBudget = budget; if (nodes > nodeBudget) return null; }
  nodeBudget = budget;
  if (!best) return null;
  // Improvement: enumerate phase 1 at every depth, looking for shorter totals.
  for (let d1 = 0; d1 < best.length; d1++) {
    p1path.length = 0;
    phase1Enum(twist, flip, slice, d1, -1);
    if (nodes > nodeBudget) break;
  }
  return best;
}
// Like phase1Enum but completes with the shortest phase 2 it can find
// (used only for the first, greedy solution).
function phase1EnumFirst(twist, flip, slice, depthLeft, lastFace) {
  nodes++;
  if (nodes > nodeBudget || best) return;
  if (depthLeft === 0) {
    if (twist === 0 && flip === 0 && slice === SLICE_GOAL) {
      let cubie = startCube;
      for (const m of p1path) cubie = applyMove(cubie, m);
      const rest = phase2Solve(cubie, 22);
      if (rest) best = [...p1path, ...rest];
    }
    return;
  }
  const h = Math.max(
    pruneTwistSlice[slice * 2187 + twist],
    pruneFlipSlice[slice * 2048 + flip],
  );
  if (h > depthLeft) return;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (!moveAllowed(face, lastFace)) continue;
    p1path.push(m);
    phase1EnumFirst(
      T.twistMove[twist * 18 + m],
      T.flipMove[flip * 18 + m],
      T.sliceMove[slice * 18 + m],
      depthLeft - 1, face,
    );
    p1path.pop();
    if (nodes > nodeBudget || best) return;
  }
}

const FACE_NAME = ['U', 'R', 'F', 'D', 'L', 'B'];
function moveName(m) {
  const face = FACE_NAME[(m / 3) | 0];
  const p = m % 3;
  return p === 0 ? face : p === 1 ? face + '2' : face + "'";
}
function invertMoves(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i];
    const face = (m / 3) | 0, p = m % 3;
    out.push(face * 3 + (p === 1 ? 1 : p === 0 ? 2 : 0));
  }
  return out;
}

function solveCube(cubie, budgetPerView) {
  const a = solveView(cubie, budgetPerView);
  const inv = solveView(invertCube(cubie), budgetPerView);
  const b = inv ? invertMoves(inv) : null;
  if (a && b) return a.length <= b.length ? a : b;
  return a ?? b ?? [];
}

// ---------------------------------------------------------------------- main
const NODE_BUDGET_PER_VIEW = 15000000;
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cubie = parseFacelets(facelets);
  if (cubie === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveCube(cubie, NODE_BUDGET_PER_VIEW);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
