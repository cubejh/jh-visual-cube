import * as THREE from 'three';
import { StickerState } from '../types/puzzle';

/**
 * SengSo 5-Axis 2x2 Pentahedron (聖手五軸二階) geometry & piece model.
 *
 * Non-shapeshifting 5-axis, 2-layer curved Reuleaux triangular prism:
 *   - 2 triangular base axes (U, D): 120° turns (U, U', D, D')
 *   - 3 lateral side axes (F, R, L): 180° half-turns (F2, R2, L2)
 *   - 3 vertical diameter cut planes at azimuths 30°/210°, 90°/270°, 150°/330°
 *     (parallel to the 3 side faces F, R, L), creating TWO distinct piece structures:
 *       1. 6 Big Corners (大角, 3 on U + 3 on D): 3-sticker rounded kite/diamond pieces
 *          centered at vertices +60° (FR), 180° (B), 300° (FL).
 *       2. 6 Small Edges (小邊, 3 on U + 3 on D): 2-sticker compact triangular wedge pieces
 *          centered at side midpoints 0° (F), +120° (R), 240° (L).
 *   - Total: 12 physical pieces, 30 stickers (5 faces × 6 stickers).
 *
 * Color orientation matches the reference photo:
 *   U = Yellow (#FFD500)
 *   F = Green  (#009E60) centered at θ = 0° (+Z)
 *   R = Red    (#E61C1C) centered at θ = +120°
 *   L = Blue   (#0051BA) centered at θ = 240° (-120°)
 *   D = White  (#F8FAFC)
 */
export const PENTA2_COLORS = {
  U: '#FFD500',
  F: '#009E60',
  R: '#E61C1C',
  L: '#0051BA',
  D: '#F8FAFC',
} as const;

export const PENTA2_TOTAL_STICKERS = 30; // U: 6, F: 6, R: 6, L: 6, D: 6
export const PENTA2_CIRCUMRADIUS = 1.6;
export const PENTA2_ARC_OFFSET = PENTA2_CIRCUMRADIUS * 1.45;
export const PENTA2_ARC_RADIUS = Math.hypot(
  (Math.sqrt(3) / 2) * PENTA2_CIRCUMRADIUS,
  0.5 * PENTA2_CIRCUMRADIUS + PENTA2_ARC_OFFSET,
);
export const PENTA2_LAYER_HEIGHT = 0.96; // total height = 1.92

// Asymmetric sector spans (sum = 60° per half-face, preserving exact 120° D3 symmetry):
//   - Small Edge (小邊): ±18° (36° total) — compact middle wedge
//   - Big Corner (大角): ±42° (84° total) — dominant rounded corner kite
export const PENTA2_EDGE_HALF_DEG = 18;
export const PENTA2_CORNER_HALF_DEG = 60 - PENTA2_EDGE_HALF_DEG;
export const PENTA2_EDGE_HALF_RAD = THREE.MathUtils.degToRad(PENTA2_EDGE_HALF_DEG);
export const PENTA2_CORNER_HALF_RAD = THREE.MathUtils.degToRad(PENTA2_CORNER_HALF_DEG);

export type Penta2PieceKind = 'edge' | 'corner';
export type Penta2SideFace = 'F' | 'R' | 'L';

export function getPenta2PieceHalfRad(kind: Penta2PieceKind): number {
  return kind === 'edge' ? PENTA2_EDGE_HALF_RAD : PENTA2_CORNER_HALF_RAD;
}

/**
 * Exact polar radius r(phi) for a curved Reuleaux triangular side centered at phi = 0°
 * (side midpoint / Small Edge center), smoothly rounding into the Big Corner apex at |phi| = 60°.
 *
 * @param phiRad Angle in [0, pi/3] measured from the side midpoint toward a corner vertex.
 */
export function evalPenta2SideRadius(phiRad: number): number {
  const absPhi = Math.min(Math.PI / 3, Math.abs(phiRad));
  const c = PENTA2_ARC_OFFSET;
  const rArcSqMinusCSq = PENTA2_ARC_RADIUS * PENTA2_ARC_RADIUS - c * c;

  const evalRawArc = (a: number): number => {
    const cosA = Math.cos(a);
    return -c * cosA + Math.sqrt(c * c * cosA * cosA + rArcSqMinusCSq);
  };

  // Smooth corner rounding over the final 11° before the 60° vertex so r'(±60°) = 0
  const blendStart = THREE.MathUtils.degToRad(49);
  const blendEnd = Math.PI / 3;
  if (absPhi <= blendStart) {
    return evalRawArc(absPhi);
  }

  const r0 = evalRawArc(blendStart);
  const eps = 1e-4;
  const dr0 = (evalRawArc(blendStart + eps) - evalRawArc(blendStart - eps)) / (2 * eps);
  const span = blendEnd - blendStart;
  const t = (absPhi - blendStart) / span;

  const rCorner = r0 + dr0 * span * 0.48;
  const h00 = 2 * t * t * t - 3 * t * t + 1;
  const h10 = t * t * t - 2 * t * t + t;
  const h01 = -2 * t * t * t + 3 * t * t;
  return h00 * r0 + h10 * (dr0 * span) + h01 * rCorner;
}

/**
 * Evaluate polar radius for a canonical piece centered on local +Z:
 * - 'edge' (小邊): delta in [-18°, +18°]; delta = 0° is side midpoint (short radius).
 * - 'corner' (大角): delta in [-42°, +42°]; delta = 0° is rounded vertex (long radius).
 */
export function evalPenta2PieceRadius(kind: Penta2PieceKind, deltaRad: number): number {
  const halfRad = getPenta2PieceHalfRad(kind);
  const absDelta = Math.min(halfRad, Math.abs(deltaRad));
  const phi = kind === 'edge' ? absDelta : Math.PI / 3 - absDelta;
  return evalPenta2SideRadius(phi);
}

/**
 * Sample outer curved profile points in canonical local XZ coordinates,
 * inset inward by a constant perpendicular seam distance so gaps stay parallel
 * from the inner pinhole all the way to the outer rim.
 */
export function samplePenta2PieceArcXZ(
  kind: Penta2PieceKind,
  steps = 22,
  radiusOffset = 0,
  sideInsetDist = 0,
): THREE.Vector2[] {
  const halfRad = getPenta2PieceHalfRad(kind);
  const rSeam = Math.max(0.2, evalPenta2PieceRadius(kind, halfRad) + radiusOffset);
  const angInset = sideInsetDist > 0 ? Math.asin(Math.min(0.95, sideInsetDist / rSeam)) : 0;
  const startDelta = -halfRad + angInset;
  const endDelta = halfRad - angInset;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const delta = startDelta + (endDelta - startDelta) * t;
    const r = Math.max(0.08, evalPenta2PieceRadius(kind, delta) + radiusOffset);
    pts.push(new THREE.Vector2(r * Math.sin(delta), r * Math.cos(delta)));
  }
  return pts;
}

export interface Penta2PieceDef {
  id: number;
  layer: 'U' | 'D';
  /** Slot index 0..5 around Y: 0=F(0°), 1=FR(60°), 2=R(120°), 3=B(180°), 4=L(240°), 5=FL(300°) */
  slot: number;
  kind: Penta2PieceKind;
  azimuthDeg: number;
  capSticker: number;
  capFaceId: 'U' | 'D';
  capColor: string;
  /** For 'edge' (小邊): single middle side sticker */
  sideSticker?: number;
  sideFaceId?: Penta2SideFace;
  sideColor?: string;
  /** For 'corner' (大角): left-half (delta < 0) and right-half (delta > 0) side stickers */
  leftSideSticker?: number;
  leftSideFaceId?: Penta2SideFace;
  leftSideColor?: string;
  rightSideSticker?: number;
  rightSideFaceId?: Penta2SideFace;
  rightSideColor?: string;
}

export const PENTA2_SIDE_NORMALS: Record<Penta2SideFace, THREE.Vector3> = {
  F: new THREE.Vector3(0, 0, 1),
  R: new THREE.Vector3(Math.sqrt(3) / 2, 0, -0.5),
  L: new THREE.Vector3(-Math.sqrt(3) / 2, 0, -0.5),
};

// Sticker index layout (30 total), grouped by face in PUZZLE_DEFINITIONS:
//   U:  0..5   (slots 0..5: 0=F edge, 1=FR corner, 2=R edge, 3=B corner, 4=L edge, 5=FL corner)
//   F:  6..11  (top row: 6=FL, 7=F, 8=FR; bottom row: 9=FL, 10=F, 11=FR)
//   R: 12..17  (top row: 12=FR, 13=R, 14=B; bottom row: 15=FR, 16=R, 17=B)
//   L: 18..23  (top row: 18=B, 19=L, 20=FL; bottom row: 21=B, 22=L, 23=FL)
//   D: 24..29  (slots 0..5: 24=F edge, 25=FR corner, 26=R edge, 27=B corner, 28=L edge, 29=FL corner)
export const PENTA2_PIECES: Penta2PieceDef[] = [
  // U layer (0..5)
  {
    id: 0,
    layer: 'U',
    slot: 0,
    kind: 'edge',
    azimuthDeg: 0,
    capSticker: 0,
    capFaceId: 'U',
    capColor: PENTA2_COLORS.U,
    sideSticker: 7,
    sideFaceId: 'F',
    sideColor: PENTA2_COLORS.F,
  },
  {
    id: 1,
    layer: 'U',
    slot: 1,
    kind: 'corner',
    azimuthDeg: 60,
    capSticker: 1,
    capFaceId: 'U',
    capColor: PENTA2_COLORS.U,
    leftSideSticker: 8,
    leftSideFaceId: 'F',
    leftSideColor: PENTA2_COLORS.F,
    rightSideSticker: 12,
    rightSideFaceId: 'R',
    rightSideColor: PENTA2_COLORS.R,
  },
  {
    id: 2,
    layer: 'U',
    slot: 2,
    kind: 'edge',
    azimuthDeg: 120,
    capSticker: 2,
    capFaceId: 'U',
    capColor: PENTA2_COLORS.U,
    sideSticker: 13,
    sideFaceId: 'R',
    sideColor: PENTA2_COLORS.R,
  },
  {
    id: 3,
    layer: 'U',
    slot: 3,
    kind: 'corner',
    azimuthDeg: 180,
    capSticker: 3,
    capFaceId: 'U',
    capColor: PENTA2_COLORS.U,
    leftSideSticker: 14,
    leftSideFaceId: 'R',
    leftSideColor: PENTA2_COLORS.R,
    rightSideSticker: 18,
    rightSideFaceId: 'L',
    rightSideColor: PENTA2_COLORS.L,
  },
  {
    id: 4,
    layer: 'U',
    slot: 4,
    kind: 'edge',
    azimuthDeg: 240,
    capSticker: 4,
    capFaceId: 'U',
    capColor: PENTA2_COLORS.U,
    sideSticker: 19,
    sideFaceId: 'L',
    sideColor: PENTA2_COLORS.L,
  },
  {
    id: 5,
    layer: 'U',
    slot: 5,
    kind: 'corner',
    azimuthDeg: 300,
    capSticker: 5,
    capFaceId: 'U',
    capColor: PENTA2_COLORS.U,
    leftSideSticker: 20,
    leftSideFaceId: 'L',
    leftSideColor: PENTA2_COLORS.L,
    rightSideSticker: 6,
    rightSideFaceId: 'F',
    rightSideColor: PENTA2_COLORS.F,
  },

  // D layer (6..11)
  {
    id: 6,
    layer: 'D',
    slot: 0,
    kind: 'edge',
    azimuthDeg: 0,
    capSticker: 24,
    capFaceId: 'D',
    capColor: PENTA2_COLORS.D,
    sideSticker: 10,
    sideFaceId: 'F',
    sideColor: PENTA2_COLORS.F,
  },
  {
    id: 7,
    layer: 'D',
    slot: 1,
    kind: 'corner',
    azimuthDeg: 60,
    capSticker: 25,
    capFaceId: 'D',
    capColor: PENTA2_COLORS.D,
    leftSideSticker: 11,
    leftSideFaceId: 'F',
    leftSideColor: PENTA2_COLORS.F,
    rightSideSticker: 15,
    rightSideFaceId: 'R',
    rightSideColor: PENTA2_COLORS.R,
  },
  {
    id: 8,
    layer: 'D',
    slot: 2,
    kind: 'edge',
    azimuthDeg: 120,
    capSticker: 26,
    capFaceId: 'D',
    capColor: PENTA2_COLORS.D,
    sideSticker: 16,
    sideFaceId: 'R',
    sideColor: PENTA2_COLORS.R,
  },
  {
    id: 9,
    layer: 'D',
    slot: 3,
    kind: 'corner',
    azimuthDeg: 180,
    capSticker: 27,
    capFaceId: 'D',
    capColor: PENTA2_COLORS.D,
    leftSideSticker: 17,
    leftSideFaceId: 'R',
    leftSideColor: PENTA2_COLORS.R,
    rightSideSticker: 21,
    rightSideFaceId: 'L',
    rightSideColor: PENTA2_COLORS.L,
  },
  {
    id: 10,
    layer: 'D',
    slot: 4,
    kind: 'edge',
    azimuthDeg: 240,
    capSticker: 28,
    capFaceId: 'D',
    capColor: PENTA2_COLORS.D,
    sideSticker: 22,
    sideFaceId: 'L',
    sideColor: PENTA2_COLORS.L,
  },
  {
    id: 11,
    layer: 'D',
    slot: 5,
    kind: 'corner',
    azimuthDeg: 300,
    capSticker: 29,
    capFaceId: 'D',
    capColor: PENTA2_COLORS.D,
    leftSideSticker: 23,
    leftSideFaceId: 'L',
    leftSideColor: PENTA2_COLORS.L,
    rightSideSticker: 9,
    rightSideFaceId: 'F',
    rightSideColor: PENTA2_COLORS.F,
  },
];

export function buildSolvedPenta2Stickers(): StickerState[] {
  const arr: StickerState[] = new Array(PENTA2_TOTAL_STICKERS);
  for (const p of PENTA2_PIECES) {
    arr[p.capSticker] = { color: p.capColor, opacity: 1 };
    if (p.kind === 'edge') {
      arr[p.sideSticker!] = { color: p.sideColor!, opacity: 1 };
    } else {
      arr[p.leftSideSticker!] = { color: p.leftSideColor!, opacity: 1 };
      arr[p.rightSideSticker!] = { color: p.rightSideColor!, opacity: 1 };
    }
  }
  return arr;
}
