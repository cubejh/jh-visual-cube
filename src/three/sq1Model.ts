import * as THREE from 'three';
import { Sq1State, StickerState } from '../types/puzzle';

/**
 * Official WCA Square-1 scrambling orientation using standard 6 colors:
 * U = Yellow (#FFD500), D = White (#FFFFFF),
 * F = Red (#E61C1C), B = Orange (#FF6B00),
 * R = Green (#009E49), L = Blue (#0051BA).
 * Slice seam (-15° / 165°) cuts through the Red (F) and Orange (B) faces,
 * with the narrow/short equator edge held fixed on the left side of Red (F)
 * and the wide/long equator edge moving on the right side.
 */
export const SQ1_COLORS = {
  U: '#FFD500',
  F: '#E61C1C',
  R: '#009E49',
  L: '#0051BA',
  B: '#FF6B00',
  D: '#FFFFFF',
} as const;

export const SQ1_SEAM_DEG = -15; // 345° / 165° slice plane
export const SQ1_HALF_SIZE = 1.15;
export const SQ1_LAYER_HEIGHT = (SQ1_HALF_SIZE * 2) / 3; // U, Eq, D equal heights
export const SQ1_TOTAL_STICKERS = 46; // 8*3 corners + 8*2 edges + 2*3 equator

/**
 * Slice axis pointing into the right half (perpendicular to the -15° / 165° vertical cut plane).
 * Rotating the right half (U[0..5], D[0..5], eqRight) by PI around this axis performs `/`.
 */
export const SQ1_SLICE_AXIS = new THREE.Vector3(
  Math.cos(THREE.MathUtils.degToRad(15)),
  0,
  Math.sin(THREE.MathUtils.degToRad(15)),
).normalize();

export const SQ1_EQ_LEFT_INDEX = 16;
export const SQ1_EQ_RIGHT_INDEX = 17;

export interface Sq1PieceDef {
  id: number; // 0..7 corners, 8..15 edges
  type: 'C' | 'E';
  origLayer: 'U' | 'D';
  /** Base sticker indices inside the 46-sticker array */
  topSticker: number;
  sideStickers: number[]; // length 2 for corners (in increasing α order on origLayer), length 1 for edges
  topColor: string;
  sideColors: string[];
}

// Piece IDs (Yellow U, White D, Red F, Orange B, Green R, Blue L):
//   0: UFR corner  [1, 2]  (F Red, R Green)
//   1: URB corner  [4, 5]  (R Green, B Orange)
//   2: UBL corner  [7, 8]  (B Orange, L Blue)
//   3: UFL corner  [10,11] (L Blue, F Red)
//   4: DFR corner  [1, 2]  (F Red, R Green)
//   5: DRB corner  [4, 5]  (R Green, B Orange)
//   6: DBL corner  [7, 8]  (B Orange, L Blue)
//   7: DFL corner  [10,11] (L Blue, F Red)
//   8: UF edge     [0]     (F Red)
//   9: UR edge     [3]     (R Green)
//  10: UB edge     [6]     (B Orange)
//  11: UL edge     [9]     (L Blue)
//  12: DF edge     [0]     (F Red)
//  13: DR edge     [3]     (R Green)
//  14: DB edge     [6]     (B Orange)
//  15: DL edge     [9]     (L Blue)
export const SQ1_PIECES: Sq1PieceDef[] = [
  { id: 0, type: 'C', origLayer: 'U', topSticker: 0, sideStickers: [1, 2], topColor: SQ1_COLORS.U, sideColors: [SQ1_COLORS.F, SQ1_COLORS.R] },
  { id: 1, type: 'C', origLayer: 'U', topSticker: 3, sideStickers: [4, 5], topColor: SQ1_COLORS.U, sideColors: [SQ1_COLORS.R, SQ1_COLORS.B] },
  { id: 2, type: 'C', origLayer: 'U', topSticker: 6, sideStickers: [7, 8], topColor: SQ1_COLORS.U, sideColors: [SQ1_COLORS.B, SQ1_COLORS.L] },
  { id: 3, type: 'C', origLayer: 'U', topSticker: 9, sideStickers: [10, 11], topColor: SQ1_COLORS.U, sideColors: [SQ1_COLORS.L, SQ1_COLORS.F] },
  { id: 4, type: 'C', origLayer: 'D', topSticker: 12, sideStickers: [13, 14], topColor: SQ1_COLORS.D, sideColors: [SQ1_COLORS.F, SQ1_COLORS.R] },
  { id: 5, type: 'C', origLayer: 'D', topSticker: 15, sideStickers: [16, 17], topColor: SQ1_COLORS.D, sideColors: [SQ1_COLORS.R, SQ1_COLORS.B] },
  { id: 6, type: 'C', origLayer: 'D', topSticker: 18, sideStickers: [19, 20], topColor: SQ1_COLORS.D, sideColors: [SQ1_COLORS.B, SQ1_COLORS.L] },
  { id: 7, type: 'C', origLayer: 'D', topSticker: 21, sideStickers: [22, 23], topColor: SQ1_COLORS.D, sideColors: [SQ1_COLORS.L, SQ1_COLORS.F] },
  { id: 8, type: 'E', origLayer: 'U', topSticker: 24, sideStickers: [25], topColor: SQ1_COLORS.U, sideColors: [SQ1_COLORS.F] },
  { id: 9, type: 'E', origLayer: 'U', topSticker: 26, sideStickers: [27], topColor: SQ1_COLORS.U, sideColors: [SQ1_COLORS.R] },
  { id: 10, type: 'E', origLayer: 'U', topSticker: 28, sideStickers: [29], topColor: SQ1_COLORS.U, sideColors: [SQ1_COLORS.B] },
  { id: 11, type: 'E', origLayer: 'U', topSticker: 30, sideStickers: [31], topColor: SQ1_COLORS.U, sideColors: [SQ1_COLORS.L] },
  { id: 12, type: 'E', origLayer: 'D', topSticker: 32, sideStickers: [33], topColor: SQ1_COLORS.D, sideColors: [SQ1_COLORS.F] },
  { id: 13, type: 'E', origLayer: 'D', topSticker: 34, sideStickers: [35], topColor: SQ1_COLORS.D, sideColors: [SQ1_COLORS.R] },
  { id: 14, type: 'E', origLayer: 'D', topSticker: 36, sideStickers: [37], topColor: SQ1_COLORS.D, sideColors: [SQ1_COLORS.B] },
  { id: 15, type: 'E', origLayer: 'D', topSticker: 38, sideStickers: [39], topColor: SQ1_COLORS.D, sideColors: [SQ1_COLORS.L] },
];

export const SQ1_EQUATOR_STICKERS = {
  leftFront: 40,
  leftSide: 41,
  leftBack: 42,
  rightFront: 43,
  rightSide: 44,
  rightBack: 45,
} as const;

export function createSolvedSq1State(): Sq1State {
  return {
    u: [8, 0, 0, 9, 1, 1, 10, 2, 2, 11, 3, 3],
    d: [12, 4, 4, 13, 5, 5, 14, 6, 6, 15, 7, 7],
    eqFlipped: false,
  };
}

export function cloneSq1State(state: Sq1State): Sq1State {
  return {
    u: state.u.slice(),
    d: state.d.slice(),
    eqFlipped: state.eqFlipped,
  };
}

export function buildSolvedSq1Stickers(): StickerState[] {
  const arr: StickerState[] = new Array(SQ1_TOTAL_STICKERS);
  for (const p of SQ1_PIECES) {
    arr[p.topSticker] = { color: p.topColor, opacity: 1 };
    for (let i = 0; i < p.sideStickers.length; i++) {
      arr[p.sideStickers[i]] = { color: p.sideColors[i], opacity: 1 };
    }
  }
  arr[SQ1_EQUATOR_STICKERS.leftFront] = { color: SQ1_COLORS.F, opacity: 1 };
  arr[SQ1_EQUATOR_STICKERS.leftSide] = { color: SQ1_COLORS.L, opacity: 1 };
  arr[SQ1_EQUATOR_STICKERS.leftBack] = { color: SQ1_COLORS.B, opacity: 1 };
  arr[SQ1_EQUATOR_STICKERS.rightFront] = { color: SQ1_COLORS.F, opacity: 1 };
  arr[SQ1_EQUATOR_STICKERS.rightSide] = { color: SQ1_COLORS.R, opacity: 1 };
  arr[SQ1_EQUATOR_STICKERS.rightBack] = { color: SQ1_COLORS.B, opacity: 1 };
  return arr;
}

/**
 * Returns true iff the vertical slice plane (-15° / 165°) falls cleanly on
 * piece boundaries on both the U layer and the D layer.
 */
export function canSliceSq1(state: Sq1State): boolean {
  return (
    state.u[0] !== state.u[11] &&
    state.u[5] !== state.u[6] &&
    state.d[0] !== state.d[11] &&
    state.d[5] !== state.d[6]
  );
}

/** Rotate U layer by `u` units (WCA: +u = CW from top = decreasing angle α) */
export function twistSq1U(state: Sq1State, u: number): Sq1State {
  const shift = ((u % 12) + 12) % 12;
  if (shift === 0) return cloneSq1State(state);
  const nextU = new Array<number>(12);
  for (let i = 0; i < 12; i++) {
    nextU[i] = state.u[(i + shift) % 12];
  }
  return { u: nextU, d: state.d.slice(), eqFlipped: state.eqFlipped };
}

/** Rotate D layer by `d` units (WCA: +d = CW from bottom = increasing angle α) */
export function twistSq1D(state: Sq1State, d: number): Sq1State {
  const shift = ((d % 12) + 12) % 12;
  if (shift === 0) return cloneSq1State(state);
  const nextD = new Array<number>(12);
  for (let i = 0; i < 12; i++) {
    nextD[i] = state.d[(i - shift + 12) % 12];
  }
  return { u: state.u.slice(), d: nextD, eqFlipped: state.eqFlipped };
}

/** Perform `/` (180° rotation of right half around SQ1_SLICE_AXIS). Returns null if blocked. */
export function sliceSq1(state: Sq1State): Sq1State | null {
  if (!canSliceSq1(state)) return null;
  const nextU = state.u.slice();
  const nextD = state.d.slice();
  // Rotating right half (slots 0..5) by PI around SQ1_SLICE_AXIS maps U[k] <-> D[5-k]
  for (let k = 0; k < 6; k++) {
    nextU[k] = state.d[5 - k];
    nextD[k] = state.u[5 - k];
  }
  return {
    u: nextU,
    d: nextD,
    eqFlipped: !state.eqFlipped,
  };
}

/**
 * Parse a Square-1 move ID:
 *   "/"        -> slice
 *   "(u,d)"    -> combined U/D twist (e.g. "(1,0)", "(0,-3)", "(-1,2)")
 */
export function parseSq1MoveId(id: string): { type: 'slash' } | { type: 'twist'; u: number; d: number } | null {
  const trimmed = id
    .trim()
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[，]/g, ',')
    .replace(/[／]/g, '/')
    .replace(/[−–—－]/g, '-');
  if (trimmed === '/') return { type: 'slash' };
  const m = trimmed.match(/^(?:\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)|(-?\d+)\s*,\s*(-?\d+))$/);
  if (!m) return null;
  const uStr = m[1] ?? m[3];
  const dStr = m[2] ?? m[4];
  return { type: 'twist', u: parseInt(uStr, 10), d: parseInt(dStr, 10) };
}

export function applySq1MoveId(state: Sq1State, moveId: string): Sq1State | null {
  const parsed = parseSq1MoveId(moveId);
  if (!parsed) return null;
  if (parsed.type === 'slash') {
    return sliceSq1(state);
  }
  let next = twistSq1U(state, parsed.u);
  next = twistSq1D(next, parsed.d);
  return next;
}

export interface Sq1PlacedPiece {
  def: Sq1PieceDef;
  layer: 'U' | 'D';
  /** Start slot index (0..11) in increasing α order; for a corner straddling 11->0, startSlot = 11 */
  startSlot: number;
  /** Center angle α (radians) in XZ plane, where x = sin(α), z = cos(α) */
  centerAngleRad: number;
  /** True when the piece is currently on its opposite layer (flipped 180° around slice axis) */
  isFlipped: boolean;
}

/**
 * Extract all 16 physical pieces and their exact placement angles from a Sq1State.
 */
export function getSq1PlacedPieces(state: Sq1State): Sq1PlacedPiece[] {
  const placed: Sq1PlacedPiece[] = [];
  const extractLayer = (arr: number[], layer: 'U' | 'D') => {
    const seen = new Set<number>();
    for (let i = 0; i < 12; i++) {
      const pid = arr[i];
      if (seen.has(pid)) continue;
      const def = SQ1_PIECES[pid];
      if (!def) continue;
      seen.add(pid);

      let startSlot = i;
      if (def.type === 'C') {
        // Handle corner wrapping across slot 11 -> slot 0
        if (i === 0 && arr[11] === pid) {
          startSlot = 11;
        }
      }
      const spanUnits = def.type === 'C' ? 2 : 1;
      const centerSlot = startSlot + spanUnits * 0.5; // in units from seam -15°
      const centerAngleDeg = SQ1_SEAM_DEG + centerSlot * 30;
      placed.push({
        def,
        layer,
        startSlot,
        centerAngleRad: THREE.MathUtils.degToRad(centerAngleDeg),
        isFlipped: layer !== def.origLayer,
      });
    }
  };
  extractLayer(state.u, 'U');
  extractLayer(state.d, 'D');
  return placed;
}

/**
 * Compute the 3D quaternion & position placing a piece's canonical local frame onto the given slot.
 *
 * Canonical local piece frame (built for U-layer piece centered at α = 0° looking toward +Z):
 *   - Top face sits at y = +SQ1_LAYER_HEIGHT/2 (normal +Y), centered around α = 0° (+Z)
 *   - Bottom face sits at y = -SQ1_LAYER_HEIGHT/2 (normal -Y)
 *   - For Corner (60° span: -30°..+30°):
 *       side0 faces toward -X/+Z (angle -15°, matching increasing-α start slot!)
 *       side1 faces toward +X/+Z (angle +15°, matching increasing-α end slot!)
 *   - For Edge (30° span: -15°..+15°):
 *       side0 faces toward +Z (angle 0°)
 */
const _qRotY = new THREE.Quaternion();
const _qFlipZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
const _yAxis = new THREE.Vector3(0, 1, 0);

export function getSq1PieceTransform(placed: Sq1PlacedPiece): {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
} {
  const yCenter =
    placed.layer === 'U' ? SQ1_LAYER_HEIGHT : -SQ1_LAYER_HEIGHT;
  const quat = new THREE.Quaternion();

  if (!placed.isFlipped) {
    // Upright (matches origLayer): rotate around +Y to centerAngleRad
    _qRotY.setFromAxisAngle(_yAxis, placed.centerAngleRad);
    if (placed.def.origLayer === 'U') {
      quat.copy(_qRotY);
    } else {
      // D-native pieces are modeled upside-down (topSticker at -Y) or modeled upright & flipped!
      // We model EVERY piece canonically upright (sticker face at +Y, side0 at -α, side1 at +α),
      // so D-native upright pieces get flipped around Z by PI first (which swaps side0 & side1),
      //Wait: verify! Around Z by PI: (x, y, z) -> (-x, -y, z).
      // So a corner originally facing side0 at (-x, +z) moves to (+x, -y, +z) = side1!
      // Therefore when we build D-native piece meshes, we build their stickers mirrored in X
      // (side0 at +x, side1 at -x), OR even cleaner: build EVERY piece's canonical frame
      // matching its `origLayer` directly!
      // Let's keep canonical frame ALWAYS matching `origLayer` (so for origLayer='U', top=+Y;
      // for origLayer='D', top=-Y, side0 at -α, side1 at +α). Then:
      //   isFlipped=false => just rotate around +Y by centerAngleRad!
      //   isFlipped=true  => rotate by PI around SQ1_SLICE_AXIS (using slot 5-end), then around +Y!
      quat.copy(_qRotY);
    }
  } else {
    // Exact 180° flip around SQ1_SLICE_AXIS maps a piece at its mirrored slot back onto `centerAngleRad`:
    //   1) Place piece at reflected angle `(150° - centerAngleDeg)`:
    //      For a corner at U [1, 2] (center 45°), `/` moves it to D [3, 4] (center 105°).
    //      Note: 45° + 105° = 150° = 2 * 75° (where 75° is perpendicular to seam -15°!).
    //      So starting at `(150° - centerAngleDeg)` and rotating PI around SQ1_SLICE_AXIS
    //      lands EXACTLY on `centerAngleRad` with top face flipped and side0/side1 swapped!
    const mirroredDeg = 150 - THREE.MathUtils.radToDeg(placed.centerAngleRad);
    _qRotY.setFromAxisAngle(_yAxis, THREE.MathUtils.degToRad(mirroredDeg));
    const qSlice = new THREE.Quaternion().setFromAxisAngle(SQ1_SLICE_AXIS, Math.PI);
    quat.multiplyQuaternions(qSlice, _qRotY).normalize();
  }

  return {
    position: new THREE.Vector3(0, yCenter, 0),
    quaternion: quat,
  };
}

// Keep unused reference check clean
void _qFlipZ;

/**
 * Generate a valid WCA-style random Square-1 scramble of `sliceCount` slashes.
 * Every twist guarantees `canSliceSq1` is true before applying `/`.
 */
export function generateSq1ScrambleIds(sliceCount = 12): string[] {
  let state = createSolvedSq1State();
  const ids: string[] = [];

  for (let s = 0; s < sliceCount; s++) {
    // Collect all (u, d) pairs in [-5..6] x [-5..6] that keep the puzzle sliceable (excluding (0,0) after first)
    const validTwists: { u: number; d: number }[] = [];
    for (let u = -5; u <= 6; u++) {
      const su = twistSq1U(state, u);
      if (su.u[0] === su.u[11] || su.u[5] === su.u[6]) continue;
      for (let d = -5; d <= 6; d++) {
        if (s > 0 && u === 0 && d === 0) continue;
        const sud = twistSq1D(su, d);
        if (sud.d[0] === sud.d[11] || sud.d[5] === sud.d[6]) continue;
        validTwists.push({ u, d });
      }
    }
    if (validTwists.length === 0) break;
    const pick = validTwists[Math.floor(Math.random() * validTwists.length)];
    if (pick.u !== 0 || pick.d !== 0) {
      if (pick.u !== 0) {
        ids.push(`(${pick.u},0)`);
        state = twistSq1U(state, pick.u);
      }
      if (pick.d !== 0) {
        ids.push(`(0,${pick.d})`);
        state = twistSq1D(state, pick.d);
      }
    }
    const afterSlice = sliceSq1(state);
    if (!afterSlice) break;
    ids.push('/');
    state = afterSlice;
  }
  return ids;
}
