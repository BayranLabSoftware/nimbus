/**
 * The blast solver's compute shaders (rule 1270 of
 * `validation/blastSolverRules.ts`): the reference scheme of `../solver.ts`
 * — fifth-order WENO-Z reconstruction of w, HLLC fluxes, the axisymmetric
 * term, Berberich et al.'s well-balanced gravity, the third-order
 * Runge–Kutta stages and the a posteriori checks — written in WGSL for single
 * precision on the deviations from the atmosphere at rest (rule 1270 (c)).
 *
 * Every cell holds vec4(ρ − ρ̄, ρu, ρv, E − Ē); w holds vec4((ρ − ρ̄)/ρ̄,
 * u, v, (p − p̄)/p̄), ρ̄ = ρ₀α and p̄ = p₀β at the cell's height. The fluxes
 * are the full ones less the background's momentum flux at the face.
 *
 * With P.has = 1, rule 1277's limiter in place of the fall-backs: the face
 * states scaled towards their cell (scaleR, scaleZ), every face at fifth
 * order, and each face's flux blended with the Lax–Friedrichs flux by Hu,
 * Adams & Shu's θ (limitR, limitZ), on the full variables, as the CPU
 * reference does; rules 1297–1298's radial reconstruction for r-weighted
 * averages and the axisymmetric source as a mean over the cell (sourceR);
 * and rule 1309's reconstruction in characteristic fields (charR, charZ).
 *
 * Real air (rules 1352–1354) has kernels of its own — primitivesAir,
 * ghostsAuxR/Z, charRAir/ZAir, fluxRAir/ZAir, limitRAir/ZAir, peaksAir —
 * appended below and dispatched only with eos 'air', so the ideal gas's
 * kernels stay as they were to the bit (Metal compiles with fast math, and
 * any change to a kernel's code may move its roundings): a state whose
 * internal energy exceeds ρ·e_c takes p and c² from the blended function's
 * bicubic table (the buffer EOS: the nodes, then each cell's (Γ, e)); below,
 * the ideal gas's own arithmetic.
 */

import { AIR_TABLE_GEOMETRY as TG } from '../airEos.js';

export const WORKGROUP = 128;

export const BLAST2D_WGSL = /* wgsl */ `
const G: i32 = 3;
const WG: u32 = ${String(WORKGROUP)}u;

struct Params {
  nr: i32, nz: i32, stride: i32, zero: u32,
  dx: f32, gamma: f32, dt: f32, keepHi: f32,
  keepLo: f32, addHi: f32, addLo: f32, time: f32,
  lamR: f32, lamZ: f32, epsRho: f32, epsP: f32,
  ar: f32, az: f32, has: u32, slope: f32,
  air: u32, eCold: f32,
};

@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> U: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> W: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> S: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> T: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> F: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> D: array<vec4<f32>>;
@group(0) @binding(7) var<storage, read_write> K0: array<vec4<f32>>;
@group(0) @binding(8) var<storage, read_write> PRE: array<vec4<f32>>;
@group(0) @binding(9) var<storage, read> ROW: array<vec4<f32>>;
@group(0) @binding(10) var<storage, read> FACE: array<vec4<f32>>;
@group(0) @binding(11) var<storage, read_write> LOW: array<u32>;
@group(0) @binding(12) var<storage, read_write> SPEED: array<f32>;
@group(0) @binding(13) var<storage, read_write> COUNT: array<atomic<u32>>;
@group(0) @binding(14) var<storage, read_write> PEAK: array<vec4<f32>>;
// The low halves of the state and of its copies (rule 1272).
@group(0) @binding(15) var<storage, read_write> ULO: array<vec4<f32>>;
@group(0) @binding(16) var<storage, read_write> K0LO: array<vec4<f32>>;
@group(0) @binding(17) var<storage, read_write> PRELO: array<vec4<f32>>;
// Rule 1277: each cell's |v| + c (SPEED then holds |u| + c), with the partial maxima.
@group(0) @binding(18) var<storage, read_write> SPEEDV: array<f32>;
// Rule 1297: per column i in [-1, nr], RADIAL[6(i + 1) + 3·side + k] = (the
// radial candidate k's three weights, its linear weight), side 0 the upper
// face, 1 the lower. Rule 1298: each cell's mean of (p − p̄)/p̄ over r.
@group(0) @binding(19) var<storage, read> RADIAL: array<vec4<f32>>;
@group(0) @binding(20) var<storage, read_write> SRC: array<f32>;

fn cell(i: i32, j: i32) -> i32 { return (j + G) * P.stride + (i + G); }

// ---- double-float arithmetic (rule 1272). Every rounding the error-free
//      transformations rely on is made opaque, or the shader compiler folds
//      the error terms away (checked: without it 3 809 sums of 4 096 lost
//      their error, with it none). ----
fn op(x: vec4<f32>) -> vec4<f32> { return bitcast<vec4<f32>>(bitcast<vec4<u32>>(x) ^ vec4<u32>(P.zero)); }
struct DF { hi: vec4<f32>, lo: vec4<f32> };
fn twoSum(a: vec4<f32>, b: vec4<f32>) -> DF {
  let s = op(a + b);
  let bb = op(s - a);
  return DF(s, op(a - op(s - bb)) + op(b - bb));
}
fn quickTwoSum(a: vec4<f32>, b: vec4<f32>) -> DF {
  let s = op(a + b);
  return DF(s, op(b - op(s - a)));
}
fn twoProd(a: vec4<f32>, b: vec4<f32>) -> DF {
  let p = op(a * b);
  return DF(p, fma(a, b, -p));
}
fn dfAdd(x: DF, y: DF) -> DF {
  let s = twoSum(x.hi, y.hi);
  let t = twoSum(x.lo, y.lo);
  let u = quickTwoSum(s.hi, op(s.lo + t.hi));
  return quickTwoSum(u.hi, op(u.lo + t.lo));
}
fn dfMul(x: DF, y: DF) -> DF {
  let p = twoProd(x.hi, y.hi);
  return quickTwoSum(p.hi, fma(x.hi, y.lo, fma(x.lo, y.hi, p.lo)));
}
/** The state the fluxes and checks read: its high half (rule 1272 (a)). */
fn state(k: i32) -> vec4<f32> { return U[k]; }

// The Z weights' factors of the candidates on (a, b, c), (b, c, d) and
// (c, d, e), each weight the linear one times its factor (Shu, ICASE 97-65;
// Borges et al. 2008). In single precision ε is 1e-20: 1e-40 is below the
// normal range and a flushed zero would divide 0 by 0.
struct ZFactors { f0: vec4<f32>, f1: vec4<f32>, f2: vec4<f32> };
fn zFactors(a: vec4<f32>, b: vec4<f32>, c: vec4<f32>, d: vec4<f32>, e: vec4<f32>) -> ZFactors {
  let x0 = a - 2.0 * b + c; let y0 = a - 4.0 * b + 3.0 * c;
  let x1 = b - 2.0 * c + d; let y1 = b - d;
  let x2 = c - 2.0 * d + e; let y2 = 3.0 * c - 4.0 * d + e;
  let b0 = (13.0 / 12.0) * x0 * x0 + 0.25 * y0 * y0;
  let b1 = (13.0 / 12.0) * x1 * x1 + 0.25 * y1 * y1;
  let b2 = (13.0 / 12.0) * x2 * x2 + 0.25 * y2 * y2;
  let tau = abs(b0 - b2);
  // Rule 1289: the Z weight dₖ(1 + τ/(βₖ + ε)) is dₖ/hₖ with hₖ in (0, 1];
  // divided by the common 1/h_min the weights are dₖ·h_min/hₖ ≤ dₖ, and
  // nothing overflows (unscaled, a zero β made one 10³³ and the product
  // with its candidate passed single precision's range).
  let h0 = (b0 + 1e-20) / (tau + b0 + 1e-20);
  let h1 = (b1 + 1e-20) / (tau + b1 + 1e-20);
  let h2 = (b2 + 1e-20) / (tau + b2 + 1e-20);
  let hm = min(min(h0, h1), h2);
  let one = vec4<f32>(1.0);
  return ZFactors(select(hm / h0, one, h0 <= hm), select(hm / h1, one, h1 <= hm), select(hm / h2, one, h2 <= hm));
}

// The Z-weighted fifth-order value at the face between c and d.
fn weno5z(a: vec4<f32>, b: vec4<f32>, c: vec4<f32>, d: vec4<f32>, e: vec4<f32>) -> vec4<f32> {
  let q0 = (2.0 * a - 7.0 * b + 11.0 * c) / 6.0;
  let q1 = (-b + 5.0 * c + 2.0 * d) / 6.0;
  let q2 = (2.0 * c + 5.0 * d - e) / 6.0;
  let z = zFactors(a, b, c, d, e);
  let w0 = 0.1 * z.f0;
  let w1 = 0.6 * z.f1;
  let w2 = 0.3 * z.f2;
  return (w0 * q0 + w1 * q1 + w2 * q2) / (w0 + w1 + w2);
}

// Rule 1297: the same at a radial face of c with Mignone's (2014) weights for
// r-weighted averages, the candidates' and the linear ones from RADIAL[at..].
fn weno5zCyl(a: vec4<f32>, b: vec4<f32>, c: vec4<f32>, d: vec4<f32>, e: vec4<f32>, at: i32) -> vec4<f32> {
  let k0 = RADIAL[at]; let k1 = RADIAL[at + 1]; let k2 = RADIAL[at + 2];
  let q0 = k0.x * a + k0.y * b + k0.z * c;
  let q1 = k1.x * b + k1.y * c + k1.z * d;
  let q2 = k2.x * c + k2.y * d + k2.z * e;
  let z = zFactors(a, b, c, d, e);
  let w0 = k0.w * z.f0;
  let w1 = k1.w * z.f1;
  let w2 = k2.w * z.f2;
  return (w0 * q0 + w1 * q1 + w2 * q2) / (w0 + w1 + w2);
}

// HLLC (Toro) with Davis's wave speeds: (mass, normal momentum, tangential
// momentum, energy) across a face.
fn hllc(rL: f32, unL: f32, utL: f32, pL: f32, rR: f32, unR: f32, utR: f32, pR: f32) -> vec4<f32> {
  let g = P.gamma;
  let cL = sqrt(g * pL / rL);
  let cR = sqrt(g * pR / rR);
  let eL = pL / (g - 1.0) + 0.5 * rL * (unL * unL + utL * utL);
  let eR = pR / (g - 1.0) + 0.5 * rR * (unR * unR + utR * utR);
  let sL = min(unL - cL, unR - cR);
  let sR = max(unL + cL, unR + cR);
  if (sL >= 0.0) { return vec4<f32>(rL * unL, rL * unL * unL + pL, rL * unL * utL, unL * (eL + pL)); }
  if (sR <= 0.0) { return vec4<f32>(rR * unR, rR * unR * unR + pR, rR * unR * utR, unR * (eR + pR)); }
  let aL = rL * (sL - unL);
  let aR = rR * (sR - unR);
  let sStar = (pR - pL + unL * aL - unR * aR) / (aL - aR);
  // Toro's star states less the side's own, written so that every
  // difference carries (S* − u): algebraically his, and exactly zero at
  // rest in single precision.
  if (sStar >= 0.0) {
    let q = (sStar - unL) / (sL - sStar);
    let f = aL / (sL - sStar);
    return vec4<f32>(
      rL * unL + sL * rL * q,
      rL * unL * unL + pL + sL * rL * sL * q,
      rL * unL * utL + sL * rL * utL * q,
      unL * (eL + pL) + sL * (sStar - unL) * (eL / (sL - sStar) + f * (sStar + pL / aL)));
  }
  let q = (sStar - unR) / (sR - sStar);
  let f = aR / (sR - sStar);
  return vec4<f32>(
    rR * unR + sR * rR * q,
    rR * unR * unR + pR + sR * rR * sR * q,
    rR * unR * utR + sR * rR * utR * q,
    unR * (eR + pR) + sR * (sStar - unR) * (eR / (sR - sStar) + f * (sStar + pR / aR)));
}

// ---- primitives of the interior, and each cell's fastest signal ----
@compute @workgroup_size(WG) fn primitives(@builtin(global_invocation_id) id: vec3<u32>) {
  let n = u32(P.nr * P.nz);
  if (id.x >= n) { return; }
  let i = i32(id.x) % P.nr;
  let j = i32(id.x) / P.nr;
  let k = cell(i, j);
  let bg = ROW[j];
  let q = state(k);
  let rho = bg.x + q.x;
  let u = q.y / rho;
  let v = q.z / rho;
  let pdev = (P.gamma - 1.0) * (q.w - 0.5 * rho * (u * u + v * v));
  let p = bg.y + pdev;
  W[k] = vec4<f32>(q.x / bg.x, u, v, pdev / bg.y);
  let c = sqrt(P.gamma * p / rho);
  if (P.has == 1u) {
    SPEED[id.x] = abs(u) + c;
    SPEEDV[id.x] = abs(v) + c;
  } else {
    SPEED[id.x] = abs(u) + abs(v) + 2.0 * c;
  }
}

// ---- ghosts: the axis reflects, the outer boundary copies (per interior row) ----
@compute @workgroup_size(WG) fn ghostsR(@builtin(global_invocation_id) id: vec3<u32>) {
  let j = i32(id.x);
  if (j >= P.nz) { return; }
  for (var g = 1; g <= G; g++) {
    let inner = W[cell(g - 1, j)];
    W[cell(-g, j)] = vec4<f32>(inner.x, -inner.y, inner.z, inner.w);
    W[cell(P.nr - 1 + g, j)] = W[cell(P.nr - 1, j)];
  }
}

// ---- ghosts: the ground reflects, the top copies (per column, ghosts included);
//      rule 1306: the deviation of p/p̄ sloped by the momentum equation,
//      (w − r)/H from the first row (P.slope = 1/H, 0 for the mirror) ----
@compute @workgroup_size(WG) fn ghostsZ(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = i32(id.x) - G;
  if (i >= P.nr + G) { return; }
  // Rule 1316 (a): q and ρ/ρ̄ taken at the wall from the first two rows.
  let first = W[cell(i, 0)];
  let second = W[cell(i, 1)];
  let s = P.slope * ((1.5 * first.w - 0.5 * second.w) - (1.5 * first.x - 0.5 * second.x));
  for (var g = 1; g <= G; g++) {
    let inner = W[cell(i, g - 1)];
    W[cell(i, -g)] = vec4<f32>(inner.x, inner.y, -inner.z, inner.w - 2.0 * s * (f32(g) - 0.5) * P.dx);
    W[cell(i, P.nz - 1 + g)] = W[cell(i, P.nz - 1)];
  }
}

// ---- WENO faces along r: cells i in [-1, nr], rows j in [0, nz) ----
@compute @workgroup_size(WG) fn reconR(@builtin(global_invocation_id) id: vec3<u32>) {
  let width = P.nr + 2;
  if (id.x >= u32(width * P.nz)) { return; }
  let i = i32(id.x) % width - 1;
  let j = i32(id.x) / width;
  let k = cell(i, j);
  let a = W[k - 2]; let b = W[k - 1]; let c = W[k]; let d = W[k + 1]; let e = W[k + 2];
  if (P.has == 1u) {
    S[k] = weno5zCyl(a, b, c, d, e, 6 * (i + 1));
    T[k] = weno5zCyl(a, b, c, d, e, 6 * (i + 1) + 3);
  } else {
    S[k] = weno5z(a, b, c, d, e);
    T[k] = weno5z(e, d, c, b, a);
  }
}

// ---- rule 1309 (e): the reconstruction in characteristic fields, per face.
//      The six cells' deviations turned into ρ − ρ̄ = A·w.x and p − p̄ = B·w.w
//      (A, B the row's background along r, the face's along z) and projected
//      on the left eigenvectors of the Euler equations at the face's mean
//      state — p − ρ̄c̄uₙ, c̄²ρ − p, u_t, p + ρ̄c̄uₙ (the background's constant
//      parts drop out: the reconstruction is linear and blind to a constant)
//      — each field by WENO-Z (rule 1297's weights along r), and projected
//      back into the left cell's upper and the right cell's lower face. ----
fn charFace(kl: i32, step: i32, a: f32, b: f32, atL: i32, atR: i32, radial: bool) {
  let kr = kl + step;
  let wl = W[kl];
  let wr = W[kr];
  let rhoBar = 0.5 * a * (2.0 + wl.x + wr.x);
  let pBar = 0.5 * b * (2.0 + wl.w + wr.w);
  let c = sqrt(P.gamma * pBar / rhoBar);
  let z = rhoBar * c;
  let c2 = c * c;
  var x: array<vec4<f32>, 6>;
  for (var m = 0; m < 6; m++) {
    let w = W[kl + (m - 2) * step];
    let un = select(w.z, w.y, radial);
    let ut = select(w.y, w.z, radial);
    let p = b * w.w;
    x[m] = vec4<f32>(p - z * un, c2 * a * w.x - p, ut, p + z * un);
  }
  var l: vec4<f32>;
  var r: vec4<f32>;
  if (radial) {
    l = weno5zCyl(x[0], x[1], x[2], x[3], x[4], atL);
    r = weno5zCyl(x[1], x[2], x[3], x[4], x[5], atR);
  } else {
    l = weno5z(x[0], x[1], x[2], x[3], x[4]);
    r = weno5z(x[5], x[4], x[3], x[2], x[1]);
  }
  let pl = 0.5 * (l.x + l.w);
  let unl = (l.w - l.x) / (2.0 * z);
  let rl = (l.y + pl) / c2;
  let pr = 0.5 * (r.x + r.w);
  let unr = (r.w - r.x) / (2.0 * z);
  let rr = (r.y + pr) / c2;
  if (radial) {
    S[kl] = vec4<f32>(rl / a, unl, l.z, pl / b);
    T[kr] = vec4<f32>(rr / a, unr, r.z, pr / b);
  } else {
    S[kl] = vec4<f32>(rl / a, l.z, unl, pl / b);
    T[kr] = vec4<f32>(rr / a, r.z, unr, pr / b);
  }
}
// Radial faces f in [0, nr] of rows j (cells f − 1 and f).
@compute @workgroup_size(WG) fn charR(@builtin(global_invocation_id) id: vec3<u32>) {
  let width = P.nr + 1;
  if (id.x >= u32(width * P.nz)) { return; }
  let f = i32(id.x) % width;
  let j = i32(id.x) / width;
  let bg = ROW[j];
  charFace(cell(f - 1, j), 1, bg.x, bg.y, 6 * f, 6 * (f + 1) + 3, true);
}
// Vertical faces g in [0, nz] of columns i (cells g − 1 and g).
@compute @workgroup_size(WG) fn charZ(@builtin(global_invocation_id) id: vec3<u32>) {
  let height = P.nz + 1;
  if (id.x >= u32(P.nr * height)) { return; }
  let i = i32(id.x) % P.nr;
  let g = i32(id.x) / P.nr;
  let bg = FACE[g];
  charFace(cell(i, g - 1), P.stride, bg.x, bg.y, 0, 0, false);
}

// ---- rule 1317 (e): the ghost beside the axis (below the wall) takes as its
//      outer face the mirror of the first cell's, u (v) odd ----
@compute @workgroup_size(WG) fn mirrorR(@builtin(global_invocation_id) id: vec3<u32>) {
  let j = i32(id.x);
  if (j >= P.nz) { return; }
  let s0 = S[cell(0, j)];
  T[cell(-1, j)] = vec4<f32>(s0.x, -s0.y, s0.z, s0.w);
}
@compute @workgroup_size(WG) fn mirrorZ(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = i32(id.x);
  if (i >= P.nr) { return; }
  let s0 = S[cell(i, 0)];
  T[cell(i, -1)] = vec4<f32>(s0.x, s0.y, -s0.z, s0.w);
}

// ---- rule 1298: each interior cell's mean of (p − p̄)/p̄ over r — the
//      parabola through its radial faces' values (after scaleR) that keeps
//      its r-weighted average — for rhs and the limiter's pieces ----
@compute @workgroup_size(WG) fn sourceR(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= u32(P.nr * P.nz)) { return; }
  let i = i32(id.x) % P.nr;
  let j = i32(id.x) / P.nr;
  let k = cell(i, j);
  let lower = T[k].w;
  let upper = S[k].w;
  let kappa = 1.0 / (f32(i) + 0.5);
  let c1 = upper - lower;
  let c2 = 6.0 * (0.5 * (lower + upper) - W[k].w + kappa * c1 / 12.0);
  let c0 = 0.5 * (lower + upper) - 0.25 * c2;
  SRC[k] = c0 + c2 / 12.0;
}

// ---- WENO faces along z: columns i in [0, nr), cells j in [-1, nz] ----
@compute @workgroup_size(WG) fn reconZ(@builtin(global_invocation_id) id: vec3<u32>) {
  let height = P.nz + 2;
  if (id.x >= u32(P.nr * height)) { return; }
  let i = i32(id.x) % P.nr;
  let j = i32(id.x) / P.nr - 1;
  let k = cell(i, j);
  let s = P.stride;
  let a = W[k - 2 * s]; let b = W[k - s]; let c = W[k]; let d = W[k + s]; let e = W[k + 2 * s];
  S[k] = weno5z(a, b, c, d, e);
  T[k] = weno5z(e, d, c, b, a);
}

// Whether a face is taken at fifth order: neither side marked, and the
// reconstructed density and pressure positive on both (rules 1262, 1264).
fn high(kl: i32, kr: i32) -> bool {
  if (LOW[kl] != 0u || LOW[kr] != 0u) { return false; }
  let ok = 1.0 + S[kl].x > 0.0 && 1.0 + S[kl].w > 0.0 && 1.0 + T[kr].x > 0.0 && 1.0 + T[kr].w > 0.0;
  if (!ok) { atomicAdd(&COUNT[2], 1u); }
  return ok;
}

// ---- radial fluxes: faces f in [0, nr] of rows j in [0, nz); F[j*(nr+1)+f] ----
@compute @workgroup_size(WG) fn fluxR(@builtin(global_invocation_id) id: vec3<u32>) {
  let width = P.nr + 1;
  if (id.x >= u32(width * P.nz)) { return; }
  let f = i32(id.x) % width;
  let j = i32(id.x) / width;
  let kl = cell(f - 1, j);
  let kr = cell(f, j);
  var l = W[kl];
  var r = W[kr];
  if (P.has == 1u || high(kl, kr)) { l = S[kl]; r = T[kr]; }
  let bg = ROW[j];
  let fl = hllc(bg.x * (1.0 + l.x), l.y, l.z, bg.y * (1.0 + l.w), bg.x * (1.0 + r.x), r.y, r.z, bg.y * (1.0 + r.w));
  // The background's pressure is the same at every face of the row.
  F[id.x] = vec4<f32>(fl.x, fl.y - bg.y, fl.z, fl.w);
}

// ---- vertical fluxes: faces g in [0, nz] of columns i in [0, nr);
//      F[offset + g*nr + i], offset = (nr+1)*nz ----
@compute @workgroup_size(WG) fn fluxZ(@builtin(global_invocation_id) id: vec3<u32>) {
  let height = P.nz + 1;
  if (id.x >= u32(P.nr * height)) { return; }
  let i = i32(id.x) % P.nr;
  let g = i32(id.x) / P.nr;
  let kl = cell(i, g - 1);
  let kr = cell(i, g);
  var l = W[kl];
  var r = W[kr];
  if (P.has == 1u || high(kl, kr)) { l = S[kl]; r = T[kr]; }
  let bg = FACE[g];
  // Normal v, tangential u: the flux's momenta swap back.
  let fl = hllc(bg.x * (1.0 + l.x), l.z, l.y, bg.y * (1.0 + l.w), bg.x * (1.0 + r.x), r.z, r.y, bg.y * (1.0 + r.w));
  F[(P.nr + 1) * P.nz + i32(id.x)] = vec4<f32>(fl.x, fl.z, fl.y - bg.y, fl.w);
}

// ---- the right-hand side of every interior cell ----
@compute @workgroup_size(WG) fn rhs(@builtin(global_invocation_id) id: vec3<u32>) {
  let n = u32(P.nr * P.nz);
  if (id.x >= n) { return; }
  let i = i32(id.x) % P.nr;
  let j = i32(id.x) / P.nr;
  let k = cell(i, j);
  let dx = P.dx;
  let rl = f32(i) * dx;
  let rr = f32(i + 1) * dx;
  let rc = (f32(i) + 0.5) * dx;
  let fr = F[j * (P.nr + 1) + i];
  let fr1 = F[j * (P.nr + 1) + i + 1];
  let off = (P.nr + 1) * P.nz;
  let fz = F[off + j * P.nr + i];
  let fz1 = F[off + (j + 1) * P.nr + i];
  var d = -(rr * fr1 - rl * fr) / (rc * dx) - (fz1 - fz) / dx;
  let bg = ROW[j];
  let w = W[k];
  let q = state(k);
  // The axisymmetric term on the deviation of pressure; gravity on the
  // deviation of density through the reference's lift; the energy's source
  // the vertical velocity times the full density's weight.
  d.y += bg.y * select(w.w, SRC[k], P.has == 1u) / rc;
  d.z += q.x * bg.z;
  d.w += w.z * (bg.x + q.x) * bg.z;
  D[k] = d;
}

// ---- a Runge–Kutta stage: U = keep·K0 + add·(PRE + dt·D) ----
@compute @workgroup_size(WG) fn stage(@builtin(global_invocation_id) id: vec3<u32>) {
  let n = u32(P.nr * P.nz);
  if (id.x >= n) { return; }
  let k = cell(i32(id.x) % P.nr, i32(id.x) / P.nr);
  let step = dfAdd(DF(PRE[k], PRELO[k]), twoProd(vec4<f32>(P.dt), D[k]));
  let keep = dfMul(DF(K0[k], K0LO[k]), DF(vec4<f32>(P.keepHi), vec4<f32>(P.keepLo)));
  let u = dfAdd(keep, dfMul(step, DF(vec4<f32>(P.addHi), vec4<f32>(P.addLo))));
  U[k] = u.hi;
  ULO[k] = u.lo;
}

// ---- rule 1264: mark every unsound cell; count the new marks and the
//      cells that stay unsound though already marked ----
@compute @workgroup_size(WG) fn check(@builtin(global_invocation_id) id: vec3<u32>) {
  let n = u32(P.nr * P.nz);
  if (id.x >= n) { return; }
  let j = i32(id.x) / P.nr;
  let k = cell(i32(id.x) % P.nr, j);
  let bg = ROW[j];
  let q = state(k);
  let rho = bg.x + q.x;
  let p = bg.y + (P.gamma - 1.0) * (q.w - 0.5 * (q.y * q.y + q.z * q.z) / rho);
  let sound = rho > 0.0 && p > 0.0 && rho < 3.0e38 && p < 3.0e38;
  if (!sound) {
    if (LOW[k] == 0u) { LOW[k] = 1u; atomicAdd(&COUNT[0], 1u); }
    else { atomicAdd(&COUNT[1], 1u); }
  }
}

// ---- rule 1280 (b): each cell's two faces of ρ/ρ̄ and p/p̄ blended towards
//      the cell's value: t = 1 where the smaller face m ≥ ½y_c, 0 where
//      m ≤ 0, 2m/y_c between; no floor ----
fn scalePair(k: i32) {
  let c = W[k];
  var s = S[k];
  var t = T[k];
  var hit = false;
  let yc = 1.0 + c.x;
  let m = min(1.0 + s.x, 1.0 + t.x);
  if (m < 0.5 * yc) {
    let f = select(0.0, 2.0 * m / yc, m > 0.0);
    s.x = c.x + f * (s.x - c.x);
    t.x = c.x + f * (t.x - c.x);
    hit = true;
  }
  let zc = 1.0 + c.w;
  let mp = min(1.0 + s.w, 1.0 + t.w);
  if (mp < 0.5 * zc) {
    let f = select(0.0, 2.0 * mp / zc, mp > 0.0);
    s.w = c.w + f * (s.w - c.w);
    t.w = c.w + f * (t.w - c.w);
    hit = true;
  }
  if (hit) {
    S[k] = s;
    T[k] = t;
    atomicAdd(&COUNT[3], 1u);
  }
}
@compute @workgroup_size(WG) fn scaleR(@builtin(global_invocation_id) id: vec3<u32>) {
  let width = P.nr + 2;
  if (id.x >= u32(width * P.nz)) { return; }
  scalePair(cell(i32(id.x) % width - 1, i32(id.x) / width));
}
@compute @workgroup_size(WG) fn scaleZ(@builtin(global_invocation_id) id: vec3<u32>) {
  let height = P.nz + 2;
  if (id.x >= u32(P.nr * height)) { return; }
  scalePair(cell(i32(id.x) % P.nr, i32(id.x) / P.nr - 1));
}

// ---- rule 1277: Hu, Adams & Shu's limiter, on the full variables ----
// A cell's full state (ρ, ρu, ρv, E) from its deviation and its row's background.
fn full(k: i32, j: i32) -> vec4<f32> {
  let q = U[k];
  let bg = ROW[j];
  return vec4<f32>(bg.x + q.x, q.y, q.z, bg.y / (P.gamma - 1.0) + q.w);
}
fn pressureOf(s: vec4<f32>) -> f32 {
  return (P.gamma - 1.0) * (s.w - 0.5 * (s.y * s.y + s.z * s.z) / s.x);
}
// The Euler flux of a full state along r (dir 0) or z (dir 1).
fn eulerFlux(s: vec4<f32>, dir: i32) -> vec4<f32> {
  let p = pressureOf(s);
  let un = select(s.z, s.y, dir == 0) / s.x;
  return vec4<f32>(s.x * un, s.y * un + select(0.0, p, dir == 0), s.z * un + select(0.0, p, dir == 1), (s.w + p) * un);
}
// A cell's sources on the full variables: p/r on the radial momentum (rule
// 1298's mean), the well-balanced gravity ρ·lift on the vertical, v times it
// on the energy.
fn sourceOf(s: vec4<f32>, i: i32, j: i32) -> vec4<f32> {
  let force = s.x * ROW[j].z;
  let p = ROW[j].y * (1.0 + SRC[cell(i, j)]);
  return vec4<f32>(0.0, p / ((f32(i) + 0.5) * P.dx), force, s.z / s.x * force);
}
// A piece Uₖ + σF + ΔtSₖ, its pressure (−1 where its density is not positive).
fn piecePressure(s: vec4<f32>, src: vec4<f32>, sigma: f32, f: vec4<f32>) -> f32 {
  let x = s + sigma * f + P.dt * vec4<f32>(0.0, src.y, src.z, src.w);
  return select(-1.0, pressureOf(x), x.x > 0.0);
}
// θ at one face from the cells on either side (has*: whether the side is a
// cell of the domain); returns the limited flux.
fn limitFace(high: vec4<f32>, low: vec4<f32>, sl: vec4<f32>, srcL: vec4<f32>, hasL: bool,
    sr: vec4<f32>, srcR: vec4<f32>, hasR: bool, lambda: f32) -> vec4<f32> {
  let two = 2.0 * lambda;
  var thetaRho = 1.0;
  if (hasL) {
    let hi = sl.x - two * high.x;
    if (hi < P.epsRho) {
      let lo = sl.x - two * low.x;
      thetaRho = min(thetaRho, clamp((lo - P.epsRho) / (lo - hi), 0.0, 1.0));
    }
  }
  if (hasR) {
    let hi = sr.x + two * high.x;
    if (hi < P.epsRho) {
      let lo = sr.x + two * low.x;
      thetaRho = min(thetaRho, clamp((lo - P.epsRho) / (lo - hi), 0.0, 1.0));
    }
  }
  let star = low + thetaRho * (high - low);
  var thetaP = 1.0;
  if (hasL) {
    let pStar = piecePressure(sl, srcL, -two, star);
    if (pStar < P.epsP) {
      let pLow = piecePressure(sl, srcL, -two, low);
      thetaP = min(thetaP, clamp((pLow - P.epsP) / (pLow - pStar), 0.0, 1.0));
    }
  }
  if (hasR) {
    let pStar = piecePressure(sr, srcR, two, star);
    if (pStar < P.epsP) {
      let pLow = piecePressure(sr, srcR, two, low);
      thetaP = min(thetaP, clamp((pLow - P.epsP) / (pLow - pStar), 0.0, 1.0));
    }
  }
  if (thetaRho * thetaP < 1.0) { atomicAdd(&COUNT[2], 1u); }
  return low + thetaP * (star - low);
}
// Radial faces f in [1, nr] of rows j; the axis face (weight 0) is left.
@compute @workgroup_size(WG) fn limitR(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= u32(P.nr * P.nz)) { return; }
  let f = i32(id.x) % P.nr + 1;
  let j = i32(id.x) / P.nr;
  let o = j * (P.nr + 1) + f;
  let pb = ROW[j].y;
  let sl = full(cell(f - 1, j), j);
  let inside = f < P.nr;
  let sr = select(sl, full(cell(f, j), j), inside);
  let low = 0.5 * (eulerFlux(sl, 0) + eulerFlux(sr, 0)) - 0.5 * P.ar * (sr - sl);
  let high = F[o] + vec4<f32>(0.0, pb, 0.0, 0.0);
  let lim = limitFace(high, low, sl, sourceOf(sl, f - 1, j), true, sr, sourceOf(sr, f, j), inside, P.lamR);
  F[o] = lim - vec4<f32>(0.0, pb, 0.0, 0.0);
}
// Vertical faces g in [0, nz] of columns i; the ground's ghost mirrors the
// first cell, the top's copies the last.
@compute @workgroup_size(WG) fn limitZ(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= u32(P.nr * (P.nz + 1))) { return; }
  let i = i32(id.x) % P.nr;
  let g = i32(id.x) / P.nr;
  let o = (P.nr + 1) * P.nz + g * P.nr + i;
  let pb = FACE[g].y;
  let below = g > 0;
  let above = g < P.nz;
  var sl: vec4<f32>;
  var sr: vec4<f32>;
  if (below) { sl = full(cell(i, g - 1), g - 1); }
  if (above) { sr = full(cell(i, g), g); }
  if (!below) { sl = vec4<f32>(sr.x, sr.y, -sr.z, sr.w); }
  if (!above) { sr = sl; }
  let low = 0.5 * (eulerFlux(sl, 1) + eulerFlux(sr, 1)) - 0.5 * P.az * (sr - sl);
  let high = F[o] + vec4<f32>(0.0, 0.0, pb, 0.0);
  var srcL = vec4<f32>(0.0);
  var srcR = vec4<f32>(0.0);
  if (below) { srcL = sourceOf(sl, i, g - 1); }
  if (above) { srcR = sourceOf(sr, i, g); }
  let lim = limitFace(high, low, sl, srcL, below, sr, srcR, above, P.lamZ);
  F[o] = lim - vec4<f32>(0.0, 0.0, pb, 0.0);
}

// ---- rule 1277: the largest |v| + c, one partial maximum per workgroup ----
var<workgroup> scratchV: array<f32, WG>;
@compute @workgroup_size(WG) fn reduceMaxV(@builtin(global_invocation_id) id: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>, @builtin(workgroup_id) wid: vec3<u32>) {
  let n = u32(P.nr * P.nz);
  var v = 0.0;
  if (id.x < n) { v = SPEEDV[id.x]; }
  scratchV[lid.x] = v;
  workgroupBarrier();
  var step = WG / 2u;
  loop {
    if (step == 0u) { break; }
    if (lid.x < step) { scratchV[lid.x] = max(scratchV[lid.x], scratchV[lid.x + step]); }
    workgroupBarrier();
    step = step / 2u;
  }
  if (lid.x == 0u) { SPEEDV[n + wid.x] = scratchV[0]; }
}

// ---- rule 1272's check of the error-free sum and product: pairs (a, b) in
//      S, results (sum, its error, product, its error) in T ----
@compute @workgroup_size(WG) fn dfCheck(@builtin(global_invocation_id) id: vec3<u32>) {
  let m = min(4096u, arrayLength(&T) / 4u);
  if (id.x >= m) { return; }
  let a = S[2u * id.x];
  let b = S[2u * id.x + 1u];
  let s = twoSum(a, b);
  let p = twoProd(a, b);
  T[4u * id.x] = s.hi;
  T[4u * id.x + 1u] = s.lo;
  T[4u * id.x + 2u] = p.hi;
  T[4u * id.x + 3u] = p.lo;
}

// ---- the ground's peaks: overpressure p − p̄ of the first row ----
@compute @workgroup_size(WG) fn peaks(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = i32(id.x);
  if (i >= P.nr) { return; }
  let bg = ROW[0];
  let k = cell(i, 0);
  let q = state(k);
  let rho = bg.x + q.x;
  let over = (P.gamma - 1.0) * (q.w - 0.5 * (q.y * q.y + q.z * q.z) / rho);
  // (peak, its time, the overpressure now, 0)
  let old = PEAK[i];
  if (over > old.x) { PEAK[i] = vec4<f32>(over, P.time, over, 0.0); }
  else { PEAK[i] = vec4<f32>(old.x, old.y, over, 0.0); }
}

// ---- the largest signal speed: one partial maximum per workgroup ----
var<workgroup> scratch: array<f32, WG>;
@compute @workgroup_size(WG) fn reduceMax(@builtin(global_invocation_id) id: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>, @builtin(workgroup_id) wid: vec3<u32>) {
  let n = u32(P.nr * P.nz);
  var v = 0.0;
  if (id.x < n) { v = SPEED[id.x]; }
  scratch[lid.x] = v;
  workgroupBarrier();
  var step = WG / 2u;
  loop {
    if (step == 0u) { break; }
    if (lid.x < step) { scratch[lid.x] = max(scratch[lid.x], scratch[lid.x + step]); }
    workgroupBarrier();
    step = step / 2u;
  }
  if (lid.x == 0u) { SPEED[n + wid.x] = scratch[0]; }
}

// =====================================================================
// Real air (rules 1352–1354): the table, the hot states, and the kernels
// dispatched in place of the ideal gas's with eos 'air'.
// =====================================================================
@group(0) @binding(21) var<storage, read_write> EOS: array<vec4<f32>>;
const TNY: i32 = ${String(TG.ny)};
const TNZ: i32 = ${String(TG.nz)};
const TSTEPY: f32 = ${String(TG.stepY)};
const TSTEPZ: f32 = ${String(TG.stepZ)};
const TZ0: f32 = ${String(TG.zFrom)};
const TZTOP: f32 = ${String(TG.zTop)};
const RHOA: f32 = ${String(TG.rho0)};
const RTA: f32 = ${String(TG.rt0)};
const LOG10_2: f32 = 0.30102999566398120;
const LN10: f32 = 2.302585092994046;
const AUXB: i32 = TNY * TNZ;

// The table's γ̃, γ̃_Y, γ̃_Z at (Y, Z): bicubic Hermite as airGammaTable.
fn tableGamma(y: f32, z: f32) -> vec3<f32> {
  let yc = clamp(y, -7.0, 3.0);
  let zc = min(z, TZTOP);
  let x = (yc + 7.0) / TSTEPY;
  let w = (zc - TZ0) / TSTEPZ;
  let m = min(TNY - 2, i32(floor(x)));
  let n = clamp(i32(floor(w)), 0, TNZ - 2);
  let u = x - f32(m);
  let v = w - f32(n);
  let u2 = u * u; let u3 = u2 * u; let v2 = v * v; let v3 = v2 * v;
  let a = vec4<f32>(2.0 * u3 - 3.0 * u2 + 1.0, u3 - 2.0 * u2 + u, -2.0 * u3 + 3.0 * u2, u3 - u2);
  let da = vec4<f32>(6.0 * u2 - 6.0 * u, 3.0 * u2 - 4.0 * u + 1.0, -6.0 * u2 + 6.0 * u, 3.0 * u2 - 2.0 * u);
  let b = vec4<f32>(2.0 * v3 - 3.0 * v2 + 1.0, v3 - 2.0 * v2 + v, -2.0 * v3 + 3.0 * v2, v3 - v2);
  let db = vec4<f32>(6.0 * v2 - 6.0 * v, 3.0 * v2 - 4.0 * v + 1.0, -6.0 * v2 + 6.0 * v, 3.0 * v2 - 2.0 * v);
  var f = 0.0; var fy = 0.0; var fz = 0.0;
  for (var i = 0; i < 2; i++) {
    let wy = select(a.z, a.x, i == 0);
    let sy = select(a.w, a.y, i == 0) * TSTEPY;
    let dwy = select(da.z, da.x, i == 0) / TSTEPY;
    let dsy = select(da.w, da.y, i == 0);
    for (var j = 0; j < 2; j++) {
      let wz = select(b.z, b.x, j == 0);
      let sz = select(b.w, b.y, j == 0) * TSTEPZ;
      let dwz = select(db.z, db.x, j == 0) / TSTEPZ;
      let dsz = select(db.w, db.y, j == 0);
      let q = EOS[(m + i) * TNZ + (n + j)];
      f += wy * wz * q.x + sy * wz * q.y + wy * sz * q.z + sy * sz * q.w;
      fy += dwy * wz * q.x + dsy * wz * q.y + dwy * sz * q.z + dsy * sz * q.w;
      fz += wy * dwz * q.x + sy * dwz * q.y + wy * dsz * q.z + sy * dsz * q.w;
    }
  }
  if (z > TZTOP) { fz = 0.0; }
  if (yc != y) { fy = 0.0; }
  return vec3<f32>(f, fy, fz);
}
// A hot state at (ρ, e): (p, c², Γ = ρc²/p, (∂p/∂e)/ρ).
fn hotEval(rho: f32, e: f32) -> vec4<f32> {
  let g = tableGamma(log2(rho / RHOA) * LOG10_2, log2(e / RTA) * LOG10_2);
  let p = rho * e * (g.x - 1.0);
  let c2 = e * ((g.x - 1.0) * (g.x + g.z / LN10) + g.y / LN10);
  return vec4<f32>(p, c2, rho * c2 / p, g.x - 1.0 + g.z / LN10);
}
// Rule 1343 (a) on the GPU: a face state's internal energy per volume and its
// c² from (ρ, p); Newton from the cell's e inside [e_c, p/(0.05ρ)], up to 8
// iterations to 10⁻⁶ (rule 1354 (b)), a residual left counted in COUNT[4].
fn faceInternal(r: f32, p: f32, guess: f32) -> vec2<f32> {
  let g = P.gamma;
  let cold = p / (g - 1.0);
  if (!(cold > r * P.eCold)) { return vec2<f32>(cold, g * p / r); }
  let t = p / r;
  var lo = P.eCold;
  var hi = t / 0.05;
  var e = select(cold / r, guess, guess > lo && guess < hi);
  var s = hotEval(r, e);
  var f = s.x / r - t;
  for (var it = 0; it < 8; it++) {
    if (abs(f) <= 1e-6 * t) { break; }
    if (f > 0.0) { hi = e; } else { lo = e; }
    var next = e - f / s.w;
    if (!(next > lo && next < hi)) { next = 0.5 * (lo + hi); }
    e = next;
    s = hotEval(r, e);
    f = s.x / r - t;
  }
  if (abs(f) > 1e-6 * t) { atomicAdd(&COUNT[4], 1u); }
  return vec2<f32>(r * e, s.y);
}
// HLLC as hllc, the sides' energies and speeds by the equation of state.
fn hllcAir(rL: f32, unL: f32, utL: f32, pL: f32, rR: f32, unR: f32, utR: f32, pR: f32,
    guessL: f32, guessR: f32) -> vec4<f32> {
  let fl = faceInternal(rL, pL, guessL);
  let fr = faceInternal(rR, pR, guessR);
  let cL = sqrt(fl.y);
  let cR = sqrt(fr.y);
  let eL = fl.x + 0.5 * rL * (unL * unL + utL * utL);
  let eR = fr.x + 0.5 * rR * (unR * unR + utR * utR);
  let sL = min(unL - cL, unR - cR);
  let sR = max(unL + cL, unR + cR);
  if (sL >= 0.0) { return vec4<f32>(rL * unL, rL * unL * unL + pL, rL * unL * utL, unL * (eL + pL)); }
  if (sR <= 0.0) { return vec4<f32>(rR * unR, rR * unR * unR + pR, rR * unR * utR, unR * (eR + pR)); }
  let aL = rL * (sL - unL);
  let aR = rR * (sR - unR);
  let sStar = (pR - pL + unL * aL - unR * aR) / (aL - aR);
  if (sStar >= 0.0) {
    let q = (sStar - unL) / (sL - sStar);
    let f = aL / (sL - sStar);
    return vec4<f32>(
      rL * unL + sL * rL * q,
      rL * unL * unL + pL + sL * rL * sL * q,
      rL * unL * utL + sL * rL * utL * q,
      unL * (eL + pL) + sL * (sStar - unL) * (eL / (sL - sStar) + f * (sStar + pL / aL)));
  }
  let q = (sStar - unR) / (sR - sStar);
  let f = aR / (sR - sStar);
  return vec4<f32>(
    rR * unR + sR * rR * q,
    rR * unR * unR + pR + sR * rR * sR * q,
    rR * unR * utR + sR * rR * utR * q,
    unR * (eR + pR) + sR * (sStar - unR) * (eR / (sR - sStar) + f * (sStar + pR / aR)));
}

// ---- primitives with real air: hot where the full internal energy passes
//      ρ·e_c; each cell's (Γ, e) into EOS ----
@compute @workgroup_size(WG) fn primitivesAir(@builtin(global_invocation_id) id: vec3<u32>) {
  let n = u32(P.nr * P.nz);
  if (id.x >= n) { return; }
  let i = i32(id.x) % P.nr;
  let j = i32(id.x) / P.nr;
  let k = cell(i, j);
  let bg = ROW[j];
  let q = state(k);
  let rho = bg.x + q.x;
  let u = q.y / rho;
  let v = q.z / rho;
  let ke = 0.5 * rho * (u * u + v * v);
  let rhoE = bg.y / (P.gamma - 1.0) + q.w - ke;
  var pdev: f32;
  var c2: f32;
  if (rhoE > rho * P.eCold) {
    let h = hotEval(rho, rhoE / rho);
    pdev = h.x - bg.y;
    c2 = h.y;
    EOS[AUXB + k] = vec4<f32>(h.z, rhoE / rho, 0.0, 0.0);
  } else {
    pdev = (P.gamma - 1.0) * (q.w - ke);
    c2 = P.gamma * (bg.y + pdev) / rho;
    EOS[AUXB + k] = vec4<f32>(P.gamma, rhoE / rho, 0.0, 0.0);
  }
  W[k] = vec4<f32>(q.x / bg.x, u, v, pdev / bg.y);
  let c = sqrt(c2);
  SPEED[id.x] = abs(u) + c;
  SPEEDV[id.x] = abs(v) + c;
}

// ---- the cells' (Γ, e) into the ghosts, as W's (after ghostsR / ghostsZ) ----
@compute @workgroup_size(WG) fn ghostsAuxR(@builtin(global_invocation_id) id: vec3<u32>) {
  let j = i32(id.x);
  if (j >= P.nz) { return; }
  for (var g = 1; g <= G; g++) {
    EOS[AUXB + cell(-g, j)] = EOS[AUXB + cell(g - 1, j)];
    EOS[AUXB + cell(P.nr - 1 + g, j)] = EOS[AUXB + cell(P.nr - 1, j)];
  }
}
@compute @workgroup_size(WG) fn ghostsAuxZ(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = i32(id.x) - G;
  if (i >= P.nr + G) { return; }
  for (var g = 1; g <= G; g++) {
    EOS[AUXB + cell(i, -g)] = EOS[AUXB + cell(i, g - 1)];
    EOS[AUXB + cell(i, P.nz - 1 + g)] = EOS[AUXB + cell(i, P.nz - 1)];
  }
}

// ---- charFace with c̄² = Γ̄p̄/ρ̄ (rule 1352 (a)) ----
fn charFaceAir(kl: i32, step: i32, a: f32, b: f32, atL: i32, atR: i32, radial: bool) {
  let kr = kl + step;
  let wl = W[kl];
  let wr = W[kr];
  let rhoBar = 0.5 * a * (2.0 + wl.x + wr.x);
  let pBar = 0.5 * b * (2.0 + wl.w + wr.w);
  let gBar = 0.5 * (EOS[AUXB + kl].x + EOS[AUXB + kr].x);
  let c = sqrt(gBar * pBar / rhoBar);
  let z = rhoBar * c;
  let c2 = c * c;
  var x: array<vec4<f32>, 6>;
  for (var m = 0; m < 6; m++) {
    let w = W[kl + (m - 2) * step];
    let un = select(w.z, w.y, radial);
    let ut = select(w.y, w.z, radial);
    let p = b * w.w;
    x[m] = vec4<f32>(p - z * un, c2 * a * w.x - p, ut, p + z * un);
  }
  var l: vec4<f32>;
  var r: vec4<f32>;
  if (radial) {
    l = weno5zCyl(x[0], x[1], x[2], x[3], x[4], atL);
    r = weno5zCyl(x[1], x[2], x[3], x[4], x[5], atR);
  } else {
    l = weno5z(x[0], x[1], x[2], x[3], x[4]);
    r = weno5z(x[5], x[4], x[3], x[2], x[1]);
  }
  let pl = 0.5 * (l.x + l.w);
  let unl = (l.w - l.x) / (2.0 * z);
  let rl = (l.y + pl) / c2;
  let pr = 0.5 * (r.x + r.w);
  let unr = (r.w - r.x) / (2.0 * z);
  let rr = (r.y + pr) / c2;
  if (radial) {
    S[kl] = vec4<f32>(rl / a, unl, l.z, pl / b);
    T[kr] = vec4<f32>(rr / a, unr, r.z, pr / b);
  } else {
    S[kl] = vec4<f32>(rl / a, l.z, unl, pl / b);
    T[kr] = vec4<f32>(rr / a, r.z, unr, pr / b);
  }
}
@compute @workgroup_size(WG) fn charRAir(@builtin(global_invocation_id) id: vec3<u32>) {
  let width = P.nr + 1;
  if (id.x >= u32(width * P.nz)) { return; }
  let f = i32(id.x) % width;
  let j = i32(id.x) / width;
  let bg = ROW[j];
  charFaceAir(cell(f - 1, j), 1, bg.x, bg.y, 6 * f, 6 * (f + 1) + 3, true);
}
@compute @workgroup_size(WG) fn charZAir(@builtin(global_invocation_id) id: vec3<u32>) {
  let height = P.nz + 1;
  if (id.x >= u32(P.nr * height)) { return; }
  let i = i32(id.x) % P.nr;
  let g = i32(id.x) / P.nr;
  let bg = FACE[g];
  charFaceAir(cell(i, g - 1), P.stride, bg.x, bg.y, 0, 0, false);
}

// ---- fluxes with real air (the limiter's path: every face at fifth order) ----
@compute @workgroup_size(WG) fn fluxRAir(@builtin(global_invocation_id) id: vec3<u32>) {
  let width = P.nr + 1;
  if (id.x >= u32(width * P.nz)) { return; }
  let f = i32(id.x) % width;
  let j = i32(id.x) / width;
  let kl = cell(f - 1, j);
  let kr = cell(f, j);
  let l = S[kl];
  let r = T[kr];
  let bg = ROW[j];
  let fl = hllcAir(bg.x * (1.0 + l.x), l.y, l.z, bg.y * (1.0 + l.w), bg.x * (1.0 + r.x), r.y, r.z,
    bg.y * (1.0 + r.w), EOS[AUXB + kl].y, EOS[AUXB + kr].y);
  F[id.x] = vec4<f32>(fl.x, fl.y - bg.y, fl.z, fl.w);
}
@compute @workgroup_size(WG) fn fluxZAir(@builtin(global_invocation_id) id: vec3<u32>) {
  let height = P.nz + 1;
  if (id.x >= u32(P.nr * height)) { return; }
  let i = i32(id.x) % P.nr;
  let g = i32(id.x) / P.nr;
  let kl = cell(i, g - 1);
  let kr = cell(i, g);
  let l = S[kl];
  let r = T[kr];
  let bg = FACE[g];
  let fl = hllcAir(bg.x * (1.0 + l.x), l.z, l.y, bg.y * (1.0 + l.w), bg.x * (1.0 + r.x), r.z, r.y,
    bg.y * (1.0 + r.w), EOS[AUXB + kl].y, EOS[AUXB + kr].y);
  F[(P.nr + 1) * P.nz + i32(id.x)] = vec4<f32>(fl.x, fl.z, fl.y - bg.y, fl.w);
}

// ---- the limiter with real air's Euler flux (its proxy unchanged) ----
fn eosPressure(s: vec4<f32>) -> f32 {
  let rhoE = s.w - 0.5 * (s.y * s.y + s.z * s.z) / s.x;
  if (rhoE > s.x * P.eCold) { return hotEval(s.x, rhoE / s.x).x; }
  return (P.gamma - 1.0) * rhoE;
}
fn eulerFluxAir(s: vec4<f32>, dir: i32) -> vec4<f32> {
  let p = eosPressure(s);
  let un = select(s.z, s.y, dir == 0) / s.x;
  return vec4<f32>(s.x * un, s.y * un + select(0.0, p, dir == 0), s.z * un + select(0.0, p, dir == 1), (s.w + p) * un);
}
@compute @workgroup_size(WG) fn limitRAir(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= u32(P.nr * P.nz)) { return; }
  let f = i32(id.x) % P.nr + 1;
  let j = i32(id.x) / P.nr;
  let o = j * (P.nr + 1) + f;
  let pb = ROW[j].y;
  let sl = full(cell(f - 1, j), j);
  let inside = f < P.nr;
  let sr = select(sl, full(cell(f, j), j), inside);
  let low = 0.5 * (eulerFluxAir(sl, 0) + eulerFluxAir(sr, 0)) - 0.5 * P.ar * (sr - sl);
  let high = F[o] + vec4<f32>(0.0, pb, 0.0, 0.0);
  let lim = limitFace(high, low, sl, sourceOf(sl, f - 1, j), true, sr, sourceOf(sr, f, j), inside, P.lamR);
  F[o] = lim - vec4<f32>(0.0, pb, 0.0, 0.0);
}
@compute @workgroup_size(WG) fn limitZAir(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= u32(P.nr * (P.nz + 1))) { return; }
  let i = i32(id.x) % P.nr;
  let g = i32(id.x) / P.nr;
  let o = (P.nr + 1) * P.nz + g * P.nr + i;
  let pb = FACE[g].y;
  let below = g > 0;
  let above = g < P.nz;
  var sl: vec4<f32>;
  var sr: vec4<f32>;
  if (below) { sl = full(cell(i, g - 1), g - 1); }
  if (above) { sr = full(cell(i, g), g); }
  if (!below) { sl = vec4<f32>(sr.x, sr.y, -sr.z, sr.w); }
  if (!above) { sr = sl; }
  let low = 0.5 * (eulerFluxAir(sl, 1) + eulerFluxAir(sr, 1)) - 0.5 * P.az * (sr - sl);
  let high = F[o] + vec4<f32>(0.0, 0.0, pb, 0.0);
  var srcL = vec4<f32>(0.0);
  var srcR = vec4<f32>(0.0);
  if (below) { srcL = sourceOf(sl, i, g - 1); }
  if (above) { srcR = sourceOf(sr, i, g); }
  let lim = limitFace(high, low, sl, srcL, below, sr, srcR, above, P.lamZ);
  F[o] = lim - vec4<f32>(0.0, 0.0, pb, 0.0);
}

// ---- the ground's peaks with real air ----
@compute @workgroup_size(WG) fn peaksAir(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = i32(id.x);
  if (i >= P.nr) { return; }
  let bg = ROW[0];
  let k = cell(i, 0);
  let q = state(k);
  let rho = bg.x + q.x;
  let ke = 0.5 * (q.y * q.y + q.z * q.z) / rho;
  let rhoE = bg.y / (P.gamma - 1.0) + q.w - ke;
  var over = (P.gamma - 1.0) * (q.w - ke);
  if (rhoE > rho * P.eCold) { over = hotEval(rho, rhoE / rho).x - bg.y; }
  let old = PEAK[i];
  if (over > old.x) { PEAK[i] = vec4<f32>(over, P.time, over, 0.0); }
  else { PEAK[i] = vec4<f32>(old.x, old.y, over, 0.0); }
}
`;
