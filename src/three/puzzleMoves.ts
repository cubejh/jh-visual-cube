import * as THREE from 'three';
import {
  ArrowDirection,
  FisherPiecePose,
  FtoOrientationMode,
  IvyParity,
  PuzzleType,
  StickerState,
} from '../types/puzzle';
import {
  getIvyStickerMeta,
  getPuzzleStickerMeta,
  StickerGeoMeta,
} from './puzzleBuilder';
import {
  generateSq1ScrambleIds,
  SQ1_SLICE_AXIS,
} from './sq1Model';
import { PENTA2_SIDE_NORMALS } from './penta2Model';

export interface TurnMoveSpec {
  id: string;
  label: string;
  axis: THREE.Vector3;
  pivot: THREE.Vector3;
  angle: number; // radians
  minDot: number;
  maxDot: number;
  quickButton?: boolean;
  /** True when the move is a whole-puzzle rotation (x, y, z) */
  isRotation?: boolean;
  /** Used to avoid redundant consecutive moves on the same axis group */
  axisKey?: string;
  /** Optional FTO mode transition marker (`/` switches corner-front notation to face-front) */
  targetFtoMode?: FtoOrientationMode;
}

export function createFtoModeSwitchMove(
  targetMode: FtoOrientationMode,
): TurnMoveSpec {
  return {
    id: '/',
    label: '/',
    axis: AXIS_X.clone(),
    pivot: ORIGIN,
    angle: 0,
    minDot: 100,
    maxDot: -100,
    quickButton: false,
    axisKey: targetMode === 'face' ? 'FTO-MODE-FACE' : 'FTO-MODE-CORNER',
    targetFtoMode: targetMode,
  };
}

export function createFtoFaceSwitchMove(): TurnMoveSpec {
  return createFtoModeSwitchMove('face');
}

const ORIGIN = new THREE.Vector3(0, 0, 0);
const PYRAMINX_CENTER = new THREE.Vector3(0, -0.12, 0);

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

// Fisher Cube orthonormal mechanism basis: E1 x Y = E2
export const FISHER_E1 = new THREE.Vector3(1, 0, 1).normalize();
export const FISHER_Y = new THREE.Vector3(0, 1, 0);
export const FISHER_E2 = new THREE.Vector3(-1, 0, 1).normalize();

function appendWholeCubeXYZ(
  moves: TurnMoveSpec[],
  angleX: number,
  angleY: number,
  angleZ: number,
): void {
  const specs: {
    base: string;
    axis: THREE.Vector3;
    angle: number;
  }[] = [
    { base: 'x', axis: AXIS_X, angle: angleX },
    { base: 'y', axis: AXIS_Y, angle: angleY },
    { base: 'z', axis: AXIS_Z, angle: angleZ },
  ];

  for (const s of specs) {
    if (Math.abs(Math.abs(s.angle) - Math.PI) < 1e-4) {
      moves.push({
        id: `${s.base}2`,
        label: `${s.base}2`,
        axis: s.axis,
        pivot: ORIGIN,
        angle: Math.PI,
        minDot: -10,
        maxDot: 10,
        quickButton: true,
        isRotation: true,
        axisKey: `ROT-${s.base}`,
      });
    } else {
      moves.push({
        id: s.base,
        label: s.base,
        axis: s.axis,
        pivot: ORIGIN,
        angle: s.angle,
        minDot: -10,
        maxDot: 10,
        quickButton: true,
        isRotation: true,
        axisKey: `ROT-${s.base}`,
      });
      moves.push({
        id: `${s.base}'`,
        label: `${s.base}'`,
        axis: s.axis,
        pivot: ORIGIN,
        angle: -s.angle,
        minDot: -10,
        maxDot: 10,
        quickButton: true,
        isRotation: true,
        axisKey: `ROT-${s.base}`,
      });
      if (Math.abs(Math.abs(s.angle) - Math.PI / 2) < 1e-4) {
        moves.push({
          id: `${s.base}2`,
          label: `${s.base}2`,
          axis: s.axis,
          pivot: ORIGIN,
          angle: Math.PI,
          minDot: -10,
          maxDot: 10,
          quickButton: true,
          isRotation: true,
          axisKey: `ROT-${s.base}`,
        });
      }
    }
  }
}

function makeSliceBounds(
  layerIndexFromPlus: number,
  layerCount: number,
  pitch: number,
): { minDot: number; maxDot: number } {
  const halfSpan = (layerCount - 1) / 2;
  const minDot =
    layerIndexFromPlus >= layerCount - 1
      ? -10
      : (halfSpan - layerIndexFromPlus - 0.5) * pitch;
  const maxDot =
    layerIndexFromPlus <= 0
      ? 10
      : (halfSpan - layerIndexFromPlus + 0.5) * pitch;
  return { minDot, maxDot };
}

function buildNxNMoves(n: number): TurnMoveSpec[] {
  const pitch = 2.4 / n;
  const moves: TurnMoveSpec[] = [];

  const outerFaces: {
    base: string;
    axis: THREE.Vector3;
    cwAngle: number;
    layerFromPlus: number;
    axisKey: string;
  }[] = [
    { base: 'U', axis: AXIS_Y, cwAngle: -Math.PI / 2, layerFromPlus: 0, axisKey: 'Y' },
    { base: 'R', axis: AXIS_X, cwAngle: -Math.PI / 2, layerFromPlus: 0, axisKey: 'X' },
    { base: 'F', axis: AXIS_Z, cwAngle: -Math.PI / 2, layerFromPlus: 0, axisKey: 'Z' },
    { base: 'D', axis: AXIS_Y, cwAngle: Math.PI / 2, layerFromPlus: n - 1, axisKey: 'Y' },
    { base: 'L', axis: AXIS_X, cwAngle: Math.PI / 2, layerFromPlus: n - 1, axisKey: 'X' },
    { base: 'B', axis: AXIS_Z, cwAngle: Math.PI / 2, layerFromPlus: n - 1, axisKey: 'Z' },
  ];

  for (const f of outerFaces) {
    const { minDot, maxDot } = makeSliceBounds(f.layerFromPlus, n, pitch);
    moves.push({
      id: f.base,
      label: f.base,
      axis: f.axis,
      pivot: ORIGIN,
      angle: f.cwAngle,
      minDot,
      maxDot,
      quickButton: true,
      axisKey: `${f.axisKey}-${f.layerFromPlus}`,
    });
    moves.push({
      id: `${f.base}'`,
      label: `${f.base}'`,
      axis: f.axis,
      pivot: ORIGIN,
      angle: -f.cwAngle,
      minDot,
      maxDot,
      quickButton: true,
      axisKey: `${f.axisKey}-${f.layerFromPlus}`,
    });
    moves.push({
      id: `${f.base}2`,
      label: `${f.base}2`,
      axis: f.axis,
      pivot: ORIGIN,
      angle: Math.PI,
      minDot,
      maxDot,
      quickButton: true,
      axisKey: `${f.axisKey}-${f.layerFromPlus}`,
    });
  }

  // Lowercase 2-layer wide turns for 3x3 (u, r, f, d, l, b) & Wide Rw/Uw/Fw for 4x4+
  if (n === 3) {
    const wideDefs3 = [
      { lower: 'u', wBase: 'Uw', axis: AXIS_Y, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'Y' },
      { lower: 'r', wBase: 'Rw', axis: AXIS_X, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'X' },
      { lower: 'f', wBase: 'Fw', axis: AXIS_Z, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'Z' },
      { lower: 'd', wBase: 'Dw', axis: AXIS_Y, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'Y' },
      { lower: 'l', wBase: 'Lw', axis: AXIS_X, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'X' },
      { lower: 'b', wBase: 'Bw', axis: AXIS_Z, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'Z' },
    ];
    for (const w of wideDefs3) {
      const b0 = makeSliceBounds(w.fromPlus ? 1 : n - 2, n, pitch);
      const minDot = w.fromPlus ? b0.minDot : -10;
      const maxDot = w.fromPlus ? 10 : b0.maxDot;
      moves.push({
        id: w.lower,
        label: w.lower,
        axis: w.axis,
        pivot: ORIGIN,
        angle: w.cwAngle,
        minDot,
        maxDot,
        quickButton: true,
        axisKey: `${w.axisKey}-w2`,
      });
      moves.push({
        id: `${w.lower}'`,
        label: `${w.lower}'`,
        axis: w.axis,
        pivot: ORIGIN,
        angle: -w.cwAngle,
        minDot,
        maxDot,
        quickButton: true,
        axisKey: `${w.axisKey}-w2`,
      });
      // Non-quick Uw/Rw/Fw aliases for algorithm parser
      moves.push({
        id: w.wBase,
        label: w.wBase,
        axis: w.axis,
        pivot: ORIGIN,
        angle: w.cwAngle,
        minDot,
        maxDot,
        quickButton: false,
        axisKey: `${w.axisKey}-w2`,
      });
      moves.push({
        id: `${w.wBase}'`,
        label: `${w.wBase}'`,
        axis: w.axis,
        pivot: ORIGIN,
        angle: -w.cwAngle,
        minDot,
        maxDot,
        quickButton: false,
        axisKey: `${w.axisKey}-w2`,
      });
    }
  } else if (n >= 4) {
    const wideDefs = [
      { base: 'Uw', lower: 'u', axis: AXIS_Y, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'Y' },
      { base: 'Rw', lower: 'r', axis: AXIS_X, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'X' },
      { base: 'Fw', lower: 'f', axis: AXIS_Z, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'Z' },
      { base: 'Dw', lower: 'd', axis: AXIS_Y, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'Y' },
      { base: 'Lw', lower: 'l', axis: AXIS_X, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'X' },
      { base: 'Bw', lower: 'b', axis: AXIS_Z, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'Z' },
    ];
    for (const w of wideDefs) {
      const innerLayerIdx = w.fromPlus ? 1 : n - 2;
      const b0 = makeSliceBounds(innerLayerIdx, n, pitch);
      const minDot = w.fromPlus ? b0.minDot : -10;
      const maxDot = w.fromPlus ? 10 : b0.maxDot;
      moves.push({
        id: w.base,
        label: w.base,
        axis: w.axis,
        pivot: ORIGIN,
        angle: w.cwAngle,
        minDot,
        maxDot,
        quickButton: w.fromPlus,
        axisKey: `${w.axisKey}-w2`,
      });
      moves.push({
        id: `${w.base}'`,
        label: `${w.base}'`,
        axis: w.axis,
        pivot: ORIGIN,
        angle: -w.cwAngle,
        minDot,
        maxDot,
        quickButton: w.fromPlus,
        axisKey: `${w.axisKey}-w2`,
      });
      moves.push({
        id: `${w.base}2`,
        label: `${w.base}2`,
        axis: w.axis,
        pivot: ORIGIN,
        angle: Math.PI,
        minDot,
        maxDot,
        quickButton: w.fromPlus,
        axisKey: `${w.axisKey}-w2`,
      });

      // On 4x4, lowercase u/r/f/d/l/b equals Rw R' -> single inner slice turn!
      if (n === 4) {
        moves.push({
          id: w.lower,
          label: w.lower,
          axis: w.axis,
          pivot: ORIGIN,
          angle: w.cwAngle,
          minDot: b0.minDot,
          maxDot: b0.maxDot,
          quickButton: true,
          axisKey: `${w.axisKey}-inner-${innerLayerIdx}`,
        });
        moves.push({
          id: `${w.lower}'`,
          label: `${w.lower}'`,
          axis: w.axis,
          pivot: ORIGIN,
          angle: -w.cwAngle,
          minDot: b0.minDot,
          maxDot: b0.maxDot,
          quickButton: true,
          axisKey: `${w.axisKey}-inner-${innerLayerIdx}`,
        });
      }
    }
  }

  // 3-layer wide turns for 6x6+ (3Rw, 3Uw, 3Fw, 3Dw, 3Lw, 3Bw)
  if (n >= 6) {
    const wide3 = [
      { base: '3Uw', axis: AXIS_Y, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'Y' },
      { base: '3Rw', axis: AXIS_X, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'X' },
      { base: '3Fw', axis: AXIS_Z, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'Z' },
      { base: '3Dw', axis: AXIS_Y, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'Y' },
      { base: '3Lw', axis: AXIS_X, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'X' },
      { base: '3Bw', axis: AXIS_Z, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'Z' },
    ];
    for (const w of wide3) {
      const b = makeSliceBounds(w.fromPlus ? 2 : n - 3, n, pitch);
      const minDot = w.fromPlus ? b.minDot : -10;
      const maxDot = w.fromPlus ? 10 : b.maxDot;
      moves.push({
        id: w.base,
        label: w.base,
        axis: w.axis,
        pivot: ORIGIN,
        angle: w.cwAngle,
        minDot,
        maxDot,
        quickButton: true,
        axisKey: `${w.axisKey}-w3`,
      });
      moves.push({
        id: `${w.base}'`,
        label: `${w.base}'`,
        axis: w.axis,
        pivot: ORIGIN,
        angle: -w.cwAngle,
        minDot,
        maxDot,
        quickButton: true,
        axisKey: `${w.axisKey}-w3`,
      });
      moves.push({
        id: `${w.base}2`,
        label: `${w.base}2`,
        axis: w.axis,
        pivot: ORIGIN,
        angle: Math.PI,
        minDot,
        maxDot,
        quickButton: true,
        axisKey: `${w.axisKey}-w3`,
      });
    }

    // Symmetric single inner slices counting inward from each face (only 1 and 2)
    // 1r = 2nd layer from right, 2r = 3rd layer from right; 1l/2l mirror from left.
    const innerFaces = [
      { ch: 'r', axis: AXIS_X, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'X', quick: true },
      { ch: 'l', axis: AXIS_X, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'X', quick: true },
      { ch: 'u', axis: AXIS_Y, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'Y', quick: false },
      { ch: 'd', axis: AXIS_Y, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'Y', quick: false },
      { ch: 'f', axis: AXIS_Z, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'Z', quick: false },
      { ch: 'b', axis: AXIS_Z, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'Z', quick: false },
    ];
    for (const inf of innerFaces) {
      for (const depth of [1, 2]) {
        const layerIdx = inf.fromPlus ? depth : n - 1 - depth;
        const b = makeSliceBounds(layerIdx, n, pitch);
        const id = `${depth}${inf.ch}`;
        moves.push({
          id,
          label: id,
          axis: inf.axis,
          pivot: ORIGIN,
          angle: inf.cwAngle,
          minDot: b.minDot,
          maxDot: b.maxDot,
          quickButton: inf.quick,
          axisKey: `${inf.axisKey}-inner-${layerIdx}`,
        });
        moves.push({
          id: `${id}'`,
          label: `${id}'`,
          axis: inf.axis,
          pivot: ORIGIN,
          angle: -inf.cwAngle,
          minDot: b.minDot,
          maxDot: b.maxDot,
          quickButton: inf.quick,
          axisKey: `${inf.axisKey}-inner-${layerIdx}`,
        });
        moves.push({
          id: `${id}2`,
          label: `${id}2`,
          axis: inf.axis,
          pivot: ORIGIN,
          angle: Math.PI,
          minDot: b.minDot,
          maxDot: b.maxDot,
          quickButton: inf.quick,
          axisKey: `${inf.axisKey}-inner-${layerIdx}`,
        });
      }
    }
  }

  // Middle slices for odd cubes (3x3, 5x5, 7x7)
  if (n % 2 === 1 && n >= 3) {
    const midIdx = (n - 1) / 2;
    const b = makeSliceBounds(midIdx, n, pitch);
    const midDefs = [
      { id: 'M', axis: AXIS_X, cwAngle: Math.PI / 2, axisKey: 'X-mid' },
      { id: 'E', axis: AXIS_Y, cwAngle: Math.PI / 2, axisKey: 'Y-mid' },
      { id: 'S', axis: AXIS_Z, cwAngle: -Math.PI / 2, axisKey: 'Z-mid' },
    ];
    for (const m of midDefs) {
      moves.push({
        id: m.id,
        label: m.id,
        axis: m.axis,
        pivot: ORIGIN,
        angle: m.cwAngle,
        minDot: b.minDot,
        maxDot: b.maxDot,
        quickButton: n === 3,
        axisKey: m.axisKey,
      });
      moves.push({
        id: `${m.id}'`,
        label: `${m.id}'`,
        axis: m.axis,
        pivot: ORIGIN,
        angle: -m.cwAngle,
        minDot: b.minDot,
        maxDot: b.maxDot,
        quickButton: n === 3,
        axisKey: m.axisKey,
      });
      moves.push({
        id: `${m.id}2`,
        label: `${m.id}2`,
        axis: m.axis,
        pivot: ORIGIN,
        angle: Math.PI,
        minDot: b.minDot,
        maxDot: b.maxDot,
        quickButton: n === 3,
        axisKey: m.axisKey,
      });
    }

    // Pure center-divider slice `m` for 5x5 and 7x7
    if (n === 5 || n === 7) {
      moves.push({
        id: 'm',
        label: 'm',
        axis: AXIS_X,
        pivot: ORIGIN,
        angle: Math.PI / 2,
        minDot: b.minDot,
        maxDot: b.maxDot,
        quickButton: true,
        axisKey: 'X-mid',
      });
      moves.push({
        id: "m'",
        label: "m'",
        axis: AXIS_X,
        pivot: ORIGIN,
        angle: -Math.PI / 2,
        minDot: b.minDot,
        maxDot: b.maxDot,
        quickButton: true,
        axisKey: 'X-mid',
      });
      moves.push({
        id: 'm2',
        label: 'm2',
        axis: AXIS_X,
        pivot: ORIGIN,
        angle: Math.PI,
        minDot: b.minDot,
        maxDot: b.maxDot,
        quickButton: true,
        axisKey: 'X-mid',
      });
    }
  }

  // Inner slices (for 3D swipe interaction on 4x4 - 7x7)
  for (let k = 1; k < n - 1; k++) {
    const b = makeSliceBounds(k, n, pitch);
    const slicePairs = [
      { prefix: `${k + 1}R`, axis: AXIS_X, angle: -Math.PI / 2, key: `X-${k}` },
      { prefix: `${k + 1}U`, axis: AXIS_Y, angle: -Math.PI / 2, key: `Y-${k}` },
      { prefix: `${k + 1}F`, axis: AXIS_Z, angle: -Math.PI / 2, key: `Z-${k}` },
    ];
    for (const sp of slicePairs) {
      moves.push({
        id: sp.prefix,
        label: sp.prefix,
        axis: sp.axis,
        pivot: ORIGIN,
        angle: sp.angle,
        minDot: b.minDot,
        maxDot: b.maxDot,
        quickButton: false,
        axisKey: sp.key,
      });
      moves.push({
        id: `${sp.prefix}'`,
        label: `${sp.prefix}'`,
        axis: sp.axis,
        pivot: ORIGIN,
        angle: -sp.angle,
        minDot: b.minDot,
        maxDot: b.maxDot,
        quickButton: false,
        axisKey: sp.key,
      });
    }
  }

  appendWholeCubeXYZ(moves, -Math.PI / 2, -Math.PI / 2, -Math.PI / 2);
  return moves;
}

function build223Moves(): TurnMoveSpec[] {
  const pitch = 2.4 / 3;
  const moves: TurnMoveSpec[] = [];
  const yLayers = [
    { id: 'U', bounds: makeSliceBounds(0, 3, pitch), cw: -Math.PI / 2, quick: true },
    { id: 'E', bounds: makeSliceBounds(1, 3, pitch), cw: Math.PI / 2, quick: false },
    { id: 'D', bounds: makeSliceBounds(2, 3, pitch), cw: Math.PI / 2, quick: true },
  ];
  for (const yl of yLayers) {
    moves.push({
      id: yl.id,
      label: yl.id,
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: yl.cw,
      minDot: yl.bounds.minDot,
      maxDot: yl.bounds.maxDot,
      quickButton: yl.quick,
      axisKey: `Y-${yl.id}`,
    });
    moves.push({
      id: `${yl.id}'`,
      label: `${yl.id}'`,
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: -yl.cw,
      minDot: yl.bounds.minDot,
      maxDot: yl.bounds.maxDot,
      quickButton: yl.quick,
      axisKey: `Y-${yl.id}`,
    });
    moves.push({
      id: `${yl.id}2`,
      label: `${yl.id}2`,
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: Math.PI,
      minDot: yl.bounds.minDot,
      maxDot: yl.bounds.maxDot,
      quickButton: yl.quick,
      axisKey: `Y-${yl.id}`,
    });
  }
  const side180 = [
    { id: 'R2', axis: AXIS_X, bounds: makeSliceBounds(0, 2, pitch), key: 'X-0' },
    { id: 'L2', axis: AXIS_X, bounds: makeSliceBounds(1, 2, pitch), key: 'X-1' },
    { id: 'F2', axis: AXIS_Z, bounds: makeSliceBounds(0, 2, pitch), key: 'Z-0' },
    { id: 'B2', axis: AXIS_Z, bounds: makeSliceBounds(1, 2, pitch), key: 'Z-1' },
  ];
  for (const s of side180) {
    moves.push({
      id: s.id,
      label: s.id,
      axis: s.axis,
      pivot: ORIGIN,
      angle: Math.PI,
      minDot: s.bounds.minDot,
      maxDot: s.bounds.maxDot,
      quickButton: true,
      axisKey: s.key,
    });
  }
  // 2x2x3 cuboid symmetry rotations: x2, y/y', z2
  appendWholeCubeXYZ(moves, Math.PI, -Math.PI / 2, Math.PI);
  return moves;
}

function build332Moves(): TurnMoveSpec[] {
  const pitch = 2.4 / 3;
  const moves: TurnMoveSpec[] = [];
  const yLayers = [
    { id: 'U', bounds: makeSliceBounds(0, 2, pitch), cw: -Math.PI / 2 },
    { id: 'D', bounds: makeSliceBounds(1, 2, pitch), cw: Math.PI / 2 },
  ];
  for (const yl of yLayers) {
    moves.push({
      id: yl.id,
      label: yl.id,
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: yl.cw,
      minDot: yl.bounds.minDot,
      maxDot: yl.bounds.maxDot,
      quickButton: true,
      axisKey: `Y-${yl.id}`,
    });
    moves.push({
      id: `${yl.id}'`,
      label: `${yl.id}'`,
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: -yl.cw,
      minDot: yl.bounds.minDot,
      maxDot: yl.bounds.maxDot,
      quickButton: true,
      axisKey: `Y-${yl.id}`,
    });
    moves.push({
      id: `${yl.id}2`,
      label: `${yl.id}2`,
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: Math.PI,
      minDot: yl.bounds.minDot,
      maxDot: yl.bounds.maxDot,
      quickButton: true,
      axisKey: `Y-${yl.id}`,
    });
  }
  const side180 = [
    { id: 'R2', axis: AXIS_X, bounds: makeSliceBounds(0, 3, pitch), quick: true, key: 'X-0' },
    { id: 'M2', axis: AXIS_X, bounds: makeSliceBounds(1, 3, pitch), quick: false, key: 'X-1' },
    { id: 'L2', axis: AXIS_X, bounds: makeSliceBounds(2, 3, pitch), quick: true, key: 'X-2' },
    { id: 'F2', axis: AXIS_Z, bounds: makeSliceBounds(0, 3, pitch), quick: true, key: 'Z-0' },
    { id: 'S2', axis: AXIS_Z, bounds: makeSliceBounds(1, 3, pitch), quick: false, key: 'Z-1' },
    { id: 'B2', axis: AXIS_Z, bounds: makeSliceBounds(2, 3, pitch), quick: true, key: 'Z-2' },
  ];
  for (const s of side180) {
    moves.push({
      id: s.id,
      label: s.id,
      axis: s.axis,
      pivot: ORIGIN,
      angle: Math.PI,
      minDot: s.bounds.minDot,
      maxDot: s.bounds.maxDot,
      quickButton: s.quick,
      axisKey: s.key,
    });
  }
  // 3x3x2 cuboid symmetry rotations: x2, y/y', z2
  appendWholeCubeXYZ(moves, Math.PI, -Math.PI / 2, Math.PI);
  return moves;
}

function buildSkewbMoves(): TurnMoveSpec[] {
  const angle120 = (2 * Math.PI) / 3;
  // Fixed-Corner Skewb Notation: UFR (+1,+1,+1) stays fixed
  // 4 main axes: U = UBL, R = DBR, L = DFL, B = DBL
  // Other 4 corner hemispheres kept non-quick so 3D swipes anywhere remain responsive
  const corners: { id: string; vec: [number, number, number]; quick: boolean }[] = [
    { id: 'U', vec: [-1, 1, -1], quick: true },   // UBL
    { id: 'R', vec: [1, -1, -1], quick: true },   // DBR
    { id: 'L', vec: [-1, -1, 1], quick: true },   // DFL
    { id: 'B', vec: [-1, -1, -1], quick: true },  // DBL
    { id: 'UFR', vec: [1, 1, 1], quick: false },
    { id: 'UFL', vec: [-1, 1, 1], quick: false },
    { id: 'UBR', vec: [1, 1, -1], quick: false },
    { id: 'DFR', vec: [1, -1, 1], quick: false },
  ];
  const moves: TurnMoveSpec[] = [];
  for (const c of corners) {
    const axis = new THREE.Vector3(...c.vec).normalize();
    moves.push({
      id: c.id,
      label: c.id,
      axis,
      pivot: ORIGIN,
      angle: -angle120,
      minDot: 0.08,
      maxDot: 10,
      quickButton: c.quick,
      axisKey: c.id,
    });
    moves.push({
      id: `${c.id}'`,
      label: `${c.id}'`,
      axis,
      pivot: ORIGIN,
      angle: angle120,
      minDot: 0.08,
      maxDot: 10,
      quickButton: c.quick,
      axisKey: c.id,
    });
  }
  appendWholeCubeXYZ(moves, -Math.PI / 2, -Math.PI / 2, -Math.PI / 2);
  return moves;
}

const IVY_CORNERS_BY_PARITY: Record<
  IvyParity,
  { id: string; vec: [number, number, number] }[]
> = {
  // Parity 0: active tetrahedral corners {UBR, UFL, DFR, DBL} (xyz = -1)
  0: [
    { id: 'R', vec: [1, 1, -1] },   // UBR
    { id: 'L', vec: [-1, 1, 1] },   // UFL
    { id: 'D', vec: [1, -1, 1] },   // DFR
    { id: 'B', vec: [-1, -1, -1] }, // DBL
  ],
  // Parity 1 (after any 90° whole-cube rotation): active corners {UFR, DFL, DBR, UBL} (xyz = +1)
  1: [
    { id: 'R', vec: [1, 1, 1] },    // UFR
    { id: 'L', vec: [-1, -1, 1] },  // DFL
    { id: 'D', vec: [1, -1, -1] },  // DBR
    { id: 'B', vec: [-1, 1, -1] },  // UBL
  ],
};

function buildIvyMovesForParity(parity: IvyParity): TurnMoveSpec[] {
  const angle120 = (2 * Math.PI) / 3;
  const corners = IVY_CORNERS_BY_PARITY[parity];
  const moves: TurnMoveSpec[] = [];
  // Ivy Cube is a 4-axis tetrahedral corner-turning puzzle (R, L, D, B).
  // Each 120° turn isolates strictly 6 stickers: 3 corner wings (dot ≈ +1.39) + 3 adjacent leaves (dot ≈ +0.68),
  // excluding the 3 opposite wings (dot ≈ -0.02) and 3 opposite leaves (dot ≈ -0.68).
  const minCornerDot = 0.35;
  for (const c of corners) {
    const axis = new THREE.Vector3(...c.vec).normalize();
    moves.push({
      id: c.id,
      label: c.id,
      axis,
      pivot: ORIGIN,
      angle: -angle120,
      minDot: minCornerDot,
      maxDot: 10,
      quickButton: true,
      axisKey: c.id,
    });
    moves.push({
      id: `${c.id}'`,
      label: `${c.id}'`,
      axis,
      pivot: ORIGIN,
      angle: angle120,
      minDot: minCornerDot,
      maxDot: 10,
      quickButton: true,
      axisKey: c.id,
    });
  }
  // Full cubic rotations (x, x', x2, y, y', y2, z, z', z2); 90° rotations flip tetrahedral parity 0 <-> 1
  appendWholeCubeXYZ(moves, -Math.PI / 2, -Math.PI / 2, -Math.PI / 2);
  return moves;
}

const ivyMovesByParityCache: Partial<Record<IvyParity, TurnMoveSpec[]>> = {};

export function getIvyMovesForParity(parity: IvyParity): TurnMoveSpec[] {
  let cached = ivyMovesByParityCache[parity];
  if (!cached) {
    cached = buildIvyMovesForParity(parity);
    ivyMovesByParityCache[parity] = cached;
  }
  return cached;
}

export function doesIvyMoveFlipParity(move: TurnMoveSpec): boolean {
  return Boolean(move.isRotation) && Math.abs(Math.abs(move.angle) - Math.PI / 2) < 1e-3;
}

export function resolveIvyMoveForParity(
  move: TurnMoveSpec,
  parity: IvyParity,
): TurnMoveSpec {
  if (move.isRotation) return move;
  const parityMoves = getIvyMovesForParity(parity);
  const baseId = move.id.replace(/'$/, '');
  const matched = parityMoves.find((m) => m.id === baseId);
  if (!matched) return move;
  if (matched.axis.distanceToSquared(move.axis) < 1e-6) return move;
  return {
    ...move,
    axis: matched.axis,
  };
}

function buildIvyMoves(): TurnMoveSpec[] {
  return getIvyMovesForParity(0);
}

function buildDinoMoves(): TurnMoveSpec[] {
  const angle120 = (2 * Math.PI) / 3;
  const corners: { id: string; vec: [number, number, number] }[] = [
    { id: 'F', vec: [1, 1, 1] },    // UFR
    { id: 'L', vec: [-1, 1, 1] },   // UFL
    { id: 'R', vec: [1, 1, -1] },   // UBR
    { id: 'U', vec: [-1, 1, -1] },  // UBL
    { id: 'D', vec: [1, -1, 1] },   // DFR
    { id: 'BL', vec: [-1, -1, 1] }, // DFL
    { id: 'BR', vec: [1, -1, -1] }, // DBR
    { id: 'B', vec: [-1, -1, -1] }, // DBL
  ];
  const moves: TurnMoveSpec[] = [];
  for (const c of corners) {
    const axis = new THREE.Vector3(...c.vec).normalize();
    moves.push({
      id: c.id,
      label: c.id,
      axis,
      pivot: ORIGIN,
      angle: -angle120,
      minDot: 0.45,
      maxDot: 10,
      quickButton: true,
      axisKey: c.id,
    });
    moves.push({
      id: `${c.id}'`,
      label: `${c.id}'`,
      axis,
      pivot: ORIGIN,
      angle: angle120,
      minDot: 0.45,
      maxDot: 10,
      quickButton: true,
      axisKey: c.id,
    });
  }
  appendWholeCubeXYZ(moves, -Math.PI / 2, -Math.PI / 2, -Math.PI / 2);
  return moves;
}

function buildFisherMoves(): TurnMoveSpec[] {
  const moves: TurnMoveSpec[] = [];
  // Right-handed basis (FISHER_R, FISHER_U, FISHER_F) where R = -E2 (+X side), U = Y, F = +E1 (+Z front)
  const FISHER_R = FISHER_E2.clone().negate();
  const FISHER_U = FISHER_Y;
  const FISHER_F = FISHER_E1;

  // 1. Standard 6 outer face turns: U, R, F, D, L, B (90° shapeshifting on F/R/B/L)
  const outerFaces: {
    base: string;
    lower: string;
    wBase: string;
    axis: THREE.Vector3;
    cwAngle: number;
    fromPlus: boolean;
    axisKey: string;
  }[] = [
    { base: 'U', lower: 'u', wBase: 'Uw', axis: FISHER_U, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'Y' },
    { base: 'R', lower: 'r', wBase: 'Rw', axis: FISHER_R, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'R' },
    { base: 'F', lower: 'f', wBase: 'Fw', axis: FISHER_F, cwAngle: -Math.PI / 2, fromPlus: true, axisKey: 'F' },
    { base: 'D', lower: 'd', wBase: 'Dw', axis: FISHER_U, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'Y' },
    { base: 'L', lower: 'l', wBase: 'Lw', axis: FISHER_R, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'R' },
    { base: 'B', lower: 'b', wBase: 'Bw', axis: FISHER_F, cwAngle: Math.PI / 2, fromPlus: false, axisKey: 'F' },
  ];

  for (const f of outerFaces) {
    const minDot = f.fromPlus ? 0.5 : -1.5;
    const maxDot = f.fromPlus ? 1.5 : -0.5;
    moves.push({
      id: f.base,
      label: f.base,
      axis: f.axis,
      pivot: ORIGIN,
      angle: f.cwAngle,
      minDot,
      maxDot,
      quickButton: true,
      axisKey: `${f.axisKey}-${f.fromPlus ? 'p' : 'n'}`,
    });
    moves.push({
      id: `${f.base}'`,
      label: `${f.base}'`,
      axis: f.axis,
      pivot: ORIGIN,
      angle: -f.cwAngle,
      minDot,
      maxDot,
      quickButton: true,
      axisKey: `${f.axisKey}-${f.fromPlus ? 'p' : 'n'}`,
    });
    moves.push({
      id: `${f.base}2`,
      label: `${f.base}2`,
      axis: f.axis,
      pivot: ORIGIN,
      angle: Math.PI,
      minDot,
      maxDot,
      quickButton: true,
      axisKey: `${f.axisKey}-${f.fromPlus ? 'p' : 'n'}`,
    });
  }

  // 2. Middle slices: M, E, S
  const midDefs = [
    { id: 'M', axis: FISHER_R, cwAngle: Math.PI / 2, axisKey: 'R-mid' },
    { id: 'E', axis: FISHER_U, cwAngle: Math.PI / 2, axisKey: 'Y-mid' },
    { id: 'S', axis: FISHER_F, cwAngle: -Math.PI / 2, axisKey: 'F-mid' },
  ];
  for (const m of midDefs) {
    moves.push({
      id: m.id,
      label: m.id,
      axis: m.axis,
      pivot: ORIGIN,
      angle: m.cwAngle,
      minDot: -0.5,
      maxDot: 0.5,
      quickButton: true,
      axisKey: m.axisKey,
    });
    moves.push({
      id: `${m.id}'`,
      label: `${m.id}'`,
      axis: m.axis,
      pivot: ORIGIN,
      angle: -m.cwAngle,
      minDot: -0.5,
      maxDot: 0.5,
      quickButton: true,
      axisKey: m.axisKey,
    });
    moves.push({
      id: `${m.id}2`,
      label: `${m.id}2`,
      axis: m.axis,
      pivot: ORIGIN,
      angle: Math.PI,
      minDot: -0.5,
      maxDot: 0.5,
      quickButton: true,
      axisKey: m.axisKey,
    });
  }

  // 3. Lowercase 2-layer wide turns: u, r, f, d, l, b (+ Uw..Bw aliases)
  for (const f of outerFaces) {
    const minDot = f.fromPlus ? -0.5 : -1.5;
    const maxDot = f.fromPlus ? 1.5 : 0.5;
    moves.push({
      id: f.lower,
      label: f.lower,
      axis: f.axis,
      pivot: ORIGIN,
      angle: f.cwAngle,
      minDot,
      maxDot,
      quickButton: true,
      axisKey: `${f.axisKey}-w2`,
    });
    moves.push({
      id: `${f.lower}'`,
      label: `${f.lower}'`,
      axis: f.axis,
      pivot: ORIGIN,
      angle: -f.cwAngle,
      minDot,
      maxDot,
      quickButton: true,
      axisKey: `${f.axisKey}-w2`,
    });
    moves.push({
      id: f.wBase,
      label: f.wBase,
      axis: f.axis,
      pivot: ORIGIN,
      angle: f.cwAngle,
      minDot,
      maxDot,
      quickButton: false,
      axisKey: `${f.axisKey}-w2`,
    });
    moves.push({
      id: `${f.wBase}'`,
      label: `${f.wBase}'`,
      axis: f.axis,
      pivot: ORIGIN,
      angle: -f.cwAngle,
      minDot,
      maxDot,
      quickButton: false,
      axisKey: `${f.axisKey}-w2`,
    });
  }

  // 4. Whole-puzzle rotations: x (around R), y (around U), z (around F)
  const rotSpecs = [
    { id: 'x', axis: FISHER_R, angle: -Math.PI / 2, key: 'ROT-x' },
    { id: 'y', axis: FISHER_U, angle: -Math.PI / 2, key: 'ROT-y' },
    { id: 'z', axis: FISHER_F, angle: -Math.PI / 2, key: 'ROT-z' },
  ];
  for (const r of rotSpecs) {
    moves.push({
      id: r.id,
      label: r.id,
      axis: r.axis,
      pivot: ORIGIN,
      angle: r.angle,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: r.key,
    });
    moves.push({
      id: `${r.id}'`,
      label: `${r.id}'`,
      axis: r.axis,
      pivot: ORIGIN,
      angle: -r.angle,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: r.key,
    });
    moves.push({
      id: `${r.id}2`,
      label: `${r.id}2`,
      axis: r.axis,
      pivot: ORIGIN,
      angle: Math.PI,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: r.key,
    });
  }

  return moves;
}

function buildPyraminxMoves(): TurnMoveSpec[] {
  const s = 3.25;
  const H = s * Math.sqrt(2 / 3);
  const T = new THREE.Vector3(0, (3 * H) / 4 - 0.12, 0);
  const FL = new THREE.Vector3(-s / 2, -H / 4 - 0.12, s / (2 * Math.sqrt(3)));
  const FR = new THREE.Vector3(s / 2, -H / 4 - 0.12, s / (2 * Math.sqrt(3)));
  const BK = new THREE.Vector3(0, -H / 4 - 0.12, -s / Math.sqrt(3));

  const vertices = [
    { main: 'U', tip: 'u', pt: T },
    { main: 'R', tip: 'r', pt: FR },
    { main: 'L', tip: 'l', pt: FL },
    { main: 'B', tip: 'b', pt: BK },
  ];

  const angle120 = (2 * Math.PI) / 3;
  const moves: TurnMoveSpec[] = [];

  for (const v of vertices) {
    const axis = v.pt.clone().sub(PYRAMINX_CENTER).normalize();
    moves.push({
      id: v.main,
      label: v.main,
      axis,
      pivot: PYRAMINX_CENTER,
      angle: -angle120,
      minDot: 0.2,
      maxDot: 10,
      quickButton: true,
      axisKey: v.main,
    });
    moves.push({
      id: `${v.main}'`,
      label: `${v.main}'`,
      axis,
      pivot: PYRAMINX_CENTER,
      angle: angle120,
      minDot: 0.2,
      maxDot: 10,
      quickButton: true,
      axisKey: v.main,
    });

    moves.push({
      id: v.tip,
      label: v.tip,
      axis,
      pivot: PYRAMINX_CENTER,
      angle: -angle120,
      minDot: 1.05,
      maxDot: 10,
      quickButton: true,
      axisKey: v.tip,
    });
    moves.push({
      id: `${v.tip}'`,
      label: `${v.tip}'`,
      axis,
      pivot: PYRAMINX_CENTER,
      angle: angle120,
      minDot: 1.05,
      maxDot: 10,
      quickButton: true,
      axisKey: v.tip,
    });
  }

  // Pyraminx 120° symmetry rotations: x (around R vertex), y (around U vertex), z (around F face normal)
  const fCenter = new THREE.Vector3().add(T).add(FL).add(FR).divideScalar(3);
  const fNormal = new THREE.Vector3()
    .crossVectors(
      new THREE.Vector3().subVectors(FL, T),
      new THREE.Vector3().subVectors(FR, T),
    )
    .normalize();
  if (fNormal.dot(fCenter.clone().sub(PYRAMINX_CENTER)) < 0) fNormal.negate();

  const rotAxes: { id: string; axis: THREE.Vector3 }[] = [
    { id: 'x', axis: FR.clone().sub(PYRAMINX_CENTER).normalize() },
    { id: 'y', axis: T.clone().sub(PYRAMINX_CENTER).normalize() },
    { id: 'z', axis: fNormal },
  ];
  for (const r of rotAxes) {
    moves.push({
      id: r.id,
      label: r.id,
      axis: r.axis,
      pivot: PYRAMINX_CENTER,
      angle: -angle120,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: `ROT-${r.id}`,
    });
    moves.push({
      id: `${r.id}'`,
      label: `${r.id}'`,
      axis: r.axis,
      pivot: PYRAMINX_CENTER,
      angle: angle120,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: `ROT-${r.id}`,
    });
  }

  return moves;
}

function buildFTOMoves(ftoMode: FtoOrientationMode = 'corner'): TurnMoveSpec[] {
  const angle120 = (2 * Math.PI) / 3;
  // Matches buildFTO vertex-front octahedron geometry
  const a = 1.76;
  const s = a / Math.SQRT2;

  const V_F = new THREE.Vector3(0, 0, a);
  const V_B = new THREE.Vector3(0, 0, -a);
  const V_UL = new THREE.Vector3(-s, s, 0);
  const V_UR = new THREE.Vector3(s, s, 0);
  const V_DL = new THREE.Vector3(-s, -s, 0);
  const V_DR = new THREE.Vector3(s, -s, 0);

  // Corner-front mapping (default): vertex +Z faces viewer.
  // Face-front mapping: inverted triangle U_corner faces viewer as F,
  // with top edge B_corner as U, right edge R_corner as R, left edge L_corner as L,
  // opposite faces F_corner as D and D_corner as B, remaining BR_corner as BR, BL_corner as BL.
  const faces =
    ftoMode === 'face'
      ? [
          { id: 'F', vTop: V_F, vLeft: V_UR, vRight: V_UL },
          { id: 'U', vTop: V_B, vLeft: V_UL, vRight: V_UR },
          { id: 'R', vTop: V_UR, vLeft: V_F, vRight: V_DR },
          { id: 'L', vTop: V_UL, vLeft: V_DL, vRight: V_F },
          { id: 'BR', vTop: V_UR, vLeft: V_DR, vRight: V_B },
          { id: 'BL', vTop: V_UL, vLeft: V_B, vRight: V_DL },
          { id: 'D', vTop: V_F, vLeft: V_DL, vRight: V_DR },
          { id: 'B', vTop: V_B, vLeft: V_DR, vRight: V_DL },
        ]
      : [
          { id: 'U', vTop: V_F, vLeft: V_UR, vRight: V_UL },
          { id: 'F', vTop: V_F, vLeft: V_DL, vRight: V_DR },
          { id: 'R', vTop: V_UR, vLeft: V_F, vRight: V_DR },
          { id: 'L', vTop: V_UL, vLeft: V_DL, vRight: V_F },
          { id: 'BR', vTop: V_UR, vLeft: V_DR, vRight: V_B },
          { id: 'BL', vTop: V_UL, vLeft: V_B, vRight: V_DL },
          { id: 'B', vTop: V_B, vLeft: V_UL, vRight: V_UR },
          { id: 'D', vTop: V_B, vLeft: V_DR, vRight: V_DL },
        ];

  const normals = new Map<string, THREE.Vector3>();
  const moves: TurnMoveSpec[] = [];

  for (const f of faces) {
    const center = new THREE.Vector3().add(f.vTop).add(f.vLeft).add(f.vRight).divideScalar(3);
    const e1 = new THREE.Vector3().subVectors(f.vLeft, f.vTop);
    const e2 = new THREE.Vector3().subVectors(f.vRight, f.vTop);
    const normal = new THREE.Vector3().crossVectors(e1, e2).normalize();
    if (normal.dot(center) < 0) normal.negate();
    normals.set(f.id, normal);

    // Standard single-layer FTO turn (120°)
    moves.push({
      id: f.id,
      label: f.id,
      axis: normal,
      pivot: ORIGIN,
      angle: -angle120,
      minDot: 0.34,
      maxDot: 10,
      quickButton: true,
      axisKey: f.id,
    });
    moves.push({
      id: `${f.id}'`,
      label: `${f.id}'`,
      axis: normal,
      pivot: ORIGIN,
      angle: angle120,
      minDot: 0.34,
      maxDot: 10,
      quickButton: true,
      axisKey: f.id,
    });

    // Wide 2-layer FTO moves
    moves.push({
      id: `${f.id}w`,
      label: `${f.id}w`,
      axis: normal,
      pivot: ORIGIN,
      angle: -angle120,
      minDot: -0.34,
      maxDot: 10,
      quickButton: false,
      axisKey: `${f.id}w`,
    });
    moves.push({
      id: `${f.id}w'`,
      label: `${f.id}w'`,
      axis: normal,
      pivot: ORIGIN,
      angle: angle120,
      minDot: -0.34,
      maxDot: 10,
      quickButton: false,
      axisKey: `${f.id}w`,
    });
  }

  // Middle slice M (available only in face-front mode):
  // With front face F as an inverted triangle (▽), M turns the middle layer parallel to R/BL
  // from top-right to bottom-left (same axis as R, opposite sign; 120° 3-cycle, 18 stickers).
  if (ftoMode === 'face') {
    const rNormal = normals.get('R')!;
    moves.push({
      id: 'M',
      label: 'M',
      axis: rNormal.clone(),
      pivot: ORIGIN,
      angle: angle120,
      minDot: -0.34,
      maxDot: 0.34,
      quickButton: true,
      axisKey: 'M',
    });
    moves.push({
      id: "M'",
      label: "M'",
      axis: rNormal.clone(),
      pivot: ORIGIN,
      angle: -angle120,
      minDot: -0.34,
      maxDot: 0.34,
      quickButton: true,
      axisKey: 'M',
    });
  }

  // Whole-puzzle rotations preserve the octahedron's fixed face/vertex frame so XYZ never switches modes:
  // - corner mode: x (120° around R), y (120° around U), z (90° around front vertex +Z)
  // - face mode:   x (120° around R), y (120° around U), z (120° around front face F)
  const rotDefs: { id: string; axis: THREE.Vector3; cwAngle: number; has180?: boolean; axis180?: THREE.Vector3 }[] =
    ftoMode === 'face'
      ? [
          { id: 'x', axis: normals.get('R')!, cwAngle: -angle120, has180: true, axis180: AXIS_X },
          { id: 'y', axis: normals.get('U')!, cwAngle: -angle120, has180: true, axis180: AXIS_Y },
          { id: 'z', axis: normals.get('F')!, cwAngle: -angle120, has180: true, axis180: AXIS_Z },
        ]
      : [
          { id: 'x', axis: normals.get('R')!, cwAngle: -angle120, has180: true, axis180: AXIS_X },
          { id: 'y', axis: normals.get('U')!, cwAngle: -angle120, has180: true, axis180: AXIS_Y },
          { id: 'z', axis: AXIS_Z, cwAngle: -Math.PI / 2, has180: true, axis180: AXIS_Z },
        ];
  for (const r of rotDefs) {
    moves.push({
      id: r.id,
      label: r.id,
      axis: r.axis,
      pivot: ORIGIN,
      angle: r.cwAngle,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: `ROT-${r.id}`,
    });
    moves.push({
      id: `${r.id}'`,
      label: `${r.id}'`,
      axis: r.axis,
      pivot: ORIGIN,
      angle: -r.cwAngle,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: `ROT-${r.id}`,
    });
    if (r.has180 && r.axis180) {
      moves.push({
        id: `${r.id}2`,
        label: `${r.id}2`,
        axis: r.axis180,
        pivot: ORIGIN,
        angle: Math.PI,
        minDot: -10,
        maxDot: 10,
        quickButton: true,
        isRotation: true,
        axisKey: `ROT-${r.id}`,
      });
    }
  }

  return moves;
}

function buildMegaminxMoves(): TurnMoveSpec[] {
  const angle72 = (2 * Math.PI) / 5;
  const sinA = 2 / Math.sqrt(5);
  const cosA = 1 / Math.sqrt(5);

  const faces: { id: string; normal: THREE.Vector3; quick: boolean }[] = [
    { id: 'U', normal: new THREE.Vector3(0, 1, 0), quick: true },
  ];
  const upperIds = ['F', 'R', 'BR', 'BL', 'L'];
  for (let k = 0; k < 5; k++) {
    const phi = (k * 2 * Math.PI) / 5;
    // User requested: Megaminx quick buttons without BR/BL, with DR/DL
    const quick = upperIds[k] !== 'BR' && upperIds[k] !== 'BL';
    faces.push({
      id: upperIds[k],
      normal: new THREE.Vector3(Math.sin(phi) * sinA, cosA, Math.cos(phi) * sinA).normalize(),
      quick,
    });
  }
  const lowerIds = ['DR', 'DBR', 'DB', 'DBL', 'DL'];
  for (let k = 0; k < 5; k++) {
    const psi = Math.PI / 5 + (k * 2 * Math.PI) / 5;
    const quick = lowerIds[k] === 'DR' || lowerIds[k] === 'DL';
    faces.push({
      id: lowerIds[k],
      normal: new THREE.Vector3(Math.sin(psi) * sinA, -cosA, Math.cos(psi) * sinA).normalize(),
      quick,
    });
  }
  faces.push({ id: 'D', normal: new THREE.Vector3(0, -1, 0), quick: false });

  const byId = new Map<string, THREE.Vector3>();
  const moves: TurnMoveSpec[] = [];
  for (const f of faces) {
    byId.set(f.id, f.normal);
    moves.push({
      id: f.id,
      label: f.id,
      axis: f.normal,
      pivot: ORIGIN,
      angle: -angle72,
      minDot: 0.78,
      maxDot: 10,
      quickButton: f.quick,
      axisKey: f.id,
    });
    moves.push({
      id: `${f.id}'`,
      label: `${f.id}'`,
      axis: f.normal,
      pivot: ORIGIN,
      angle: angle72,
      minDot: 0.78,
      maxDot: 10,
      quickButton: f.quick,
      axisKey: f.id,
    });
    moves.push({
      id: `${f.id}2`,
      label: `${f.id}2`,
      axis: f.normal,
      pivot: ORIGIN,
      angle: -2 * angle72,
      minDot: 0.78,
      maxDot: 10,
      quickButton: f.quick,
      axisKey: f.id,
    });
    moves.push({
      id: `${f.id}2'`,
      label: `${f.id}2'`,
      axis: f.normal,
      pivot: ORIGIN,
      angle: 2 * angle72,
      minDot: 0.78,
      maxDot: 10,
      quickButton: f.quick,
      axisKey: f.id,
    });
  }

  // Megaminx symmetry rotations: x (around R face), y (around U face), z (around F face)
  const rotAxes: { id: string; axis: THREE.Vector3 }[] = [
    { id: 'x', axis: byId.get('R')! },
    { id: 'y', axis: byId.get('U')! },
    { id: 'z', axis: byId.get('F')! },
  ];
  for (const r of rotAxes) {
    moves.push({
      id: r.id,
      label: r.id,
      axis: r.axis,
      pivot: ORIGIN,
      angle: -angle72,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: `ROT-${r.id}`,
    });
    moves.push({
      id: `${r.id}'`,
      label: `${r.id}'`,
      axis: r.axis,
      pivot: ORIGIN,
      angle: angle72,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: `ROT-${r.id}`,
    });
  }

  return moves;
}

const moveCache = new Map<string, TurnMoveSpec[]>();

export function getPuzzleMoves(
  puzzleType: PuzzleType,
  ftoMode: FtoOrientationMode = 'corner',
): TurnMoveSpec[] {
  const cacheKey = puzzleType === 'fto' ? `fto:${ftoMode}` : puzzleType;
  const existing = moveCache.get(cacheKey);
  if (existing) return existing;

  let moves: TurnMoveSpec[];
  switch (puzzleType) {
    case '2x2':
      moves = buildNxNMoves(2);
      break;
    case '3x3':
    case 'arrow3x3':
      moves = buildNxNMoves(3);
      break;
    case '4x4':
      moves = buildNxNMoves(4);
      break;
    case '5x5':
      moves = buildNxNMoves(5);
      break;
    case '6x6':
      moves = buildNxNMoves(6);
      break;
    case '7x7':
      moves = buildNxNMoves(7);
      break;
    case '2x2x3':
      moves = build223Moves();
      break;
    case '3x3x2':
      moves = build332Moves();
      break;
    case 'skewb':
      moves = buildSkewbMoves();
      break;
    case 'ivy':
      moves = buildIvyMoves();
      break;
    case 'fisher':
      moves = buildFisherMoves();
      break;
    case 'pyraminx':
      moves = buildPyraminxMoves();
      break;
    case 'fto':
      moves = buildFTOMoves(ftoMode);
      break;
    case 'dino':
      moves = buildDinoMoves();
      break;
    case 'megaminx':
      moves = buildMegaminxMoves();
      break;
    case 'sq1':
      moves = buildSq1Moves();
      break;
    case 'penta2':
      moves = buildPenta2Moves();
      break;
  }
  moveCache.set(cacheKey, moves);
  return moves;
}

function buildPenta2Moves(): TurnMoveSpec[] {
  const moves: TurnMoveSpec[] = [];
  const deg120 = (2 * Math.PI) / 3;

  // 2 Triangular base axes (non-shapeshifting 120° turns: Corners -> Corners, Edges -> Edges)
  moves.push(
    {
      id: 'U',
      label: 'U',
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: -deg120,
      minDot: 0.05,
      maxDot: 10,
      quickButton: true,
      axisKey: 'P2-U',
    },
    {
      id: "U'",
      label: "U'",
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: deg120,
      minDot: 0.05,
      maxDot: 10,
      quickButton: true,
      axisKey: 'P2-U',
    },
    {
      id: 'U2',
      label: 'U2',
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: deg120,
      minDot: 0.05,
      maxDot: 10,
      quickButton: false,
      axisKey: 'P2-U',
    },
    {
      id: 'D',
      label: 'D',
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: deg120,
      minDot: -10,
      maxDot: -0.05,
      quickButton: true,
      axisKey: 'P2-D',
    },
    {
      id: "D'",
      label: "D'",
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: -deg120,
      minDot: -10,
      maxDot: -0.05,
      quickButton: true,
      axisKey: 'P2-D',
    },
    {
      id: 'D2',
      label: 'D2',
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: -deg120,
      minDot: -10,
      maxDot: -0.05,
      quickButton: false,
      axisKey: 'P2-D',
    },
  );

  // 3 Lateral side face axes (F2, R2, L2: 180° half-turns preserving Big Corners & Small Edges)
  const sideSpecs: { id: string; axis: THREE.Vector3; axisKey: string; quick: boolean }[] = [
    { id: 'F2', axis: PENTA2_SIDE_NORMALS.F.clone(), axisKey: 'P2-F', quick: true },
    { id: 'R2', axis: PENTA2_SIDE_NORMALS.R.clone(), axisKey: 'P2-R', quick: true },
    { id: 'L2', axis: PENTA2_SIDE_NORMALS.L.clone(), axisKey: 'P2-L', quick: true },
    // Opposite beak-half 180° turns (same 3 cut planes, available in notation & swipe)
    { id: 'B2', axis: PENTA2_SIDE_NORMALS.F.clone().negate(), axisKey: 'P2-F', quick: false },
    { id: 'FL2', axis: PENTA2_SIDE_NORMALS.R.clone().negate(), axisKey: 'P2-R', quick: false },
    { id: 'FR2', axis: PENTA2_SIDE_NORMALS.L.clone().negate(), axisKey: 'P2-L', quick: false },
  ];
  for (const s of sideSpecs) {
    moves.push({
      id: s.id,
      label: s.id,
      axis: s.axis,
      pivot: ORIGIN,
      angle: Math.PI,
      minDot: 0.05,
      maxDot: 10,
      quickButton: s.quick,
      axisKey: s.axisKey,
    });
  }

  // Whole-puzzle D3 prism symmetry rotations: y (-120°), y' (+120°), z2 (180° around F/+Z)
  moves.push(
    {
      id: 'y',
      label: 'y',
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: -deg120,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: 'ROT-y',
    },
    {
      id: "y'",
      label: "y'",
      axis: AXIS_Y,
      pivot: ORIGIN,
      angle: deg120,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: 'ROT-y',
    },
    {
      id: 'z2',
      label: 'z2',
      axis: AXIS_Z,
      pivot: ORIGIN,
      angle: Math.PI,
      minDot: -10,
      maxDot: 10,
      quickButton: true,
      isRotation: true,
      axisKey: 'ROT-z',
    },
  );

  return moves;
}

function buildSq1Moves(): TurnMoveSpec[] {
  const moves: TurnMoveSpec[] = [];
  const yAxis = new THREE.Vector3(0, 1, 0);
  const stepRad = Math.PI / 6; // 30° per unit

  // (n,0) U-layer moves: WCA +n = CW from top = negative rotation around +Y
  for (let u = -5; u <= 6; u++) {
    if (u === 0) continue;
    moves.push({
      id: `(${u},0)`,
      label: `(${u},0)`,
      axis: yAxis.clone(),
      pivot: new THREE.Vector3(0, 0, 0),
      angle: -u * stepRad,
      minDot: 0.2,
      maxDot: 10,
      quickButton: true,
      axisKey: 'SQ1_U',
    });
  }

  // (0,n) D-layer moves: WCA +n = CW from bottom = positive rotation around +Y
  for (let d = -5; d <= 6; d++) {
    if (d === 0) continue;
    moves.push({
      id: `(0,${d})`,
      label: `(0,${d})`,
      axis: yAxis.clone(),
      pivot: new THREE.Vector3(0, 0, 0),
      angle: d * stepRad,
      minDot: -10,
      maxDot: -0.2,
      quickButton: true,
      axisKey: 'SQ1_D',
    });
  }

  // '/' slice move: 180° rotation of right half around SQ1_SLICE_AXIS
  moves.push({
    id: '/',
    label: '/',
    axis: SQ1_SLICE_AXIS.clone(),
    pivot: new THREE.Vector3(0, 0, 0),
    angle: Math.PI,
    minDot: 0,
    maxDot: 10,
    quickButton: true,
    axisKey: 'SQ1_SLASH',
  });

  return moves;
}

export function getQuickTurnButtons(puzzleType: PuzzleType): TurnMoveSpec[] {
  return getPuzzleMoves(puzzleType).filter((m) => m.quickButton);
}

export interface TurnMoveGroupItem {
  move: TurnMoveSpec;
  altMove?: TurnMoveSpec;
}

export interface TurnMoveGroup {
  id: string;
  columns: 1 | 2 | 3 | 4;
  items: TurnMoveGroupItem[];
}

export function getQuickTurnGroups(
  puzzleType: PuzzleType,
  ftoMode: FtoOrientationMode = 'corner',
): {
  primaryGroups: TurnMoveGroup[];
  extraGroups: TurnMoveGroup[];
  rotGroups: TurnMoveGroup[];
} {
  const all = getPuzzleMoves(puzzleType, ftoMode);
  const byId = new Map(all.map((m) => [m.id, m]));

  const makeGroup = (
    id: string,
    columns: 1 | 2 | 3 | 4,
    specs: { id: string; altId?: string }[],
  ): TurnMoveGroup | null => {
    const items: TurnMoveGroupItem[] = [];
    for (const sp of specs) {
      const m = byId.get(sp.id);
      if (!m) continue;
      items.push({
        move: m,
        altMove: sp.altId ? byId.get(sp.altId) : undefined,
      });
    }
    return items.length > 0 ? { id, columns, items } : null;
  };

  const compact = (list: (TurnMoveGroup | null)[]): TurnMoveGroup[] =>
    list.filter((g): g is TurnMoveGroup => g !== null);

  const faces6 = ['R', 'U', 'F', 'D', 'L', 'B'];
  const primaryGroups: TurnMoveGroup[] = [];
  const extraGroups: TurnMoveGroup[] = [];
  let rotGroups: TurnMoveGroup[] = [];

  switch (puzzleType) {
    case '3x3':
    case 'arrow3x3':
    case 'fisher': {
      for (const f of faces6) {
        const lower = f.toLowerCase();
        const g = makeGroup(f, 2, [
          { id: f },
          { id: `${f}'` },
          { id: `${f}2` },
          { id: lower, altId: `${lower}'` },
        ]);
        if (g) primaryGroups.push(g);
      }
      extraGroups.push(
        ...compact([
          makeGroup('M', 3, [{ id: 'M' }, { id: "M'" }, { id: 'M2' }]),
          makeGroup('E', 3, [{ id: 'E' }, { id: "E'" }, { id: 'E2' }]),
          makeGroup('S', 3, [{ id: 'S' }, { id: "S'" }, { id: 'S2' }]),
        ]),
      );
      rotGroups = compact([
        makeGroup('x', 3, [{ id: 'x' }, { id: "x'" }, { id: 'x2' }]),
        makeGroup('y', 3, [{ id: 'y' }, { id: "y'" }, { id: 'y2' }]),
        makeGroup('z', 3, [{ id: 'z' }, { id: "z'" }, { id: 'z2' }]),
      ]);
      break;
    }

    case '4x4': {
      for (const f of faces6) {
        const lower = f.toLowerCase();
        const g = makeGroup(f, 2, [
          { id: f },
          { id: `${f}'` },
          { id: `${f}2` },
          { id: lower, altId: `${lower}'` },
        ]);
        if (g) primaryGroups.push(g);
      }
      extraGroups.push(
        ...compact([
          makeGroup('Rw', 3, [{ id: 'Rw' }, { id: "Rw'" }, { id: 'Rw2' }]),
          makeGroup('Uw', 3, [{ id: 'Uw' }, { id: "Uw'" }, { id: 'Uw2' }]),
          makeGroup('Fw', 3, [{ id: 'Fw' }, { id: "Fw'" }, { id: 'Fw2' }]),
        ]),
      );
      rotGroups = compact([
        makeGroup('x', 3, [{ id: 'x' }, { id: "x'" }, { id: 'x2' }]),
        makeGroup('y', 3, [{ id: 'y' }, { id: "y'" }, { id: 'y2' }]),
        makeGroup('z', 3, [{ id: 'z' }, { id: "z'" }, { id: 'z2' }]),
      ]);
      break;
    }

    case '5x5':
    case '6x6':
    case '7x7': {
      for (const f of faces6) {
        const g = makeGroup(f, 2, [
          { id: f },
          { id: `${f}'` },
          { id: `${f}2` },
          { id: `${f}w`, altId: `${f}w'` },
        ]);
        if (g) primaryGroups.push(g);
      }
      if (puzzleType === '5x5') {
        extraGroups.push(
          ...compact([
            makeGroup('m', 3, [{ id: 'm' }, { id: "m'" }, { id: 'm2' }]),
          ]),
        );
      } else {
        extraGroups.push(
          ...compact([
            makeGroup('3Rw', 3, [{ id: '3Rw' }, { id: "3Rw'" }, { id: '3Rw2' }]),
            makeGroup('3Uw', 3, [{ id: '3Uw' }, { id: "3Uw'" }, { id: '3Uw2' }]),
            makeGroup('3Fw', 3, [{ id: '3Fw' }, { id: "3Fw'" }, { id: '3Fw2' }]),
            makeGroup('3Dw', 3, [{ id: '3Dw' }, { id: "3Dw'" }, { id: '3Dw2' }]),
            makeGroup('3Lw', 3, [{ id: '3Lw' }, { id: "3Lw'" }, { id: '3Lw2' }]),
            makeGroup('3Bw', 3, [{ id: '3Bw' }, { id: "3Bw'" }, { id: '3Bw2' }]),
            makeGroup('1r', 3, [{ id: '1r' }, { id: "1r'" }, { id: '1r2' }]),
            makeGroup('2r', 3, [{ id: '2r' }, { id: "2r'" }, { id: '2r2' }]),
            makeGroup('1l', 3, [{ id: '1l' }, { id: "1l'" }, { id: '1l2' }]),
            makeGroup('2l', 3, [{ id: '2l' }, { id: "2l'" }, { id: '2l2' }]),
            puzzleType === '7x7'
              ? makeGroup('m', 3, [{ id: 'm' }, { id: "m'" }, { id: 'm2' }])
              : null,
          ]),
        );
      }
      rotGroups = compact([
        makeGroup('x', 3, [{ id: 'x' }, { id: "x'" }, { id: 'x2' }]),
        makeGroup('y', 3, [{ id: 'y' }, { id: "y'" }, { id: 'y2' }]),
        makeGroup('z', 3, [{ id: 'z' }, { id: "z'" }, { id: 'z2' }]),
      ]);
      break;
    }

    case '2x2': {
      for (const f of faces6) {
        const g = makeGroup(f, 3, [{ id: f }, { id: `${f}'` }, { id: `${f}2` }]);
        if (g) primaryGroups.push(g);
      }
      rotGroups = compact([
        makeGroup('x', 3, [{ id: 'x' }, { id: "x'" }, { id: 'x2' }]),
        makeGroup('y', 3, [{ id: 'y' }, { id: "y'" }, { id: 'y2' }]),
        makeGroup('z', 3, [{ id: 'z' }, { id: "z'" }, { id: 'z2' }]),
      ]);
      break;
    }

    case '2x2x3':
    case '3x3x2': {
      primaryGroups.push(
        ...compact([
          makeGroup('U', 3, [{ id: 'U' }, { id: "U'" }, { id: 'U2' }]),
          makeGroup('D', 3, [{ id: 'D' }, { id: "D'" }, { id: 'D2' }]),
          makeGroup('side180', 2, [{ id: 'R2' }, { id: 'L2' }, { id: 'F2' }, { id: 'B2' }]),
        ]),
      );
      rotGroups = compact([
        makeGroup('y', 2, [{ id: 'y' }, { id: "y'" }]),
        makeGroup('xz', 2, [{ id: 'x2' }, { id: 'z2' }]),
      ]);
      break;
    }

    case 'pyraminx': {
      for (const f of ['U', 'R', 'L', 'B']) {
        const tip = f.toLowerCase();
        const g = makeGroup(f, 2, [
          { id: f },
          { id: `${f}'` },
          { id: tip },
          { id: `${tip}'` },
        ]);
        if (g) primaryGroups.push(g);
      }
      rotGroups = compact([
        makeGroup('x', 2, [{ id: 'x' }, { id: "x'" }]),
        makeGroup('y', 2, [{ id: 'y' }, { id: "y'" }]),
        makeGroup('z', 2, [{ id: 'z' }, { id: "z'" }]),
      ]);
      break;
    }

    case 'fto': {
      const ftoOrder =
        ftoMode === 'face'
          ? ['F', 'U', 'R', 'L', 'BR', 'BL', 'D', 'B']
          : ['U', 'F', 'R', 'L', 'BR', 'BL', 'D', 'B'];
      for (const f of ftoOrder) {
        const g = makeGroup(f, 2, [
          { id: f },
          { id: `${f}'` },
          { id: `${f}w` },
          { id: `${f}w'` },
        ]);
        if (g) primaryGroups.push(g);
      }
      if (ftoMode === 'face') {
        const mGroup = makeGroup('M', 2, [{ id: 'M' }, { id: "M'" }]);
        if (mGroup) extraGroups.push(mGroup);
      }
      rotGroups = compact([
        makeGroup('x', 3, [{ id: 'x' }, { id: "x'" }, { id: 'x2' }]),
        makeGroup('y', 3, [{ id: 'y' }, { id: "y'" }, { id: 'y2' }]),
        makeGroup('z', 3, [{ id: 'z' }, { id: "z'" }, { id: 'z2' }]),
      ]);
      break;
    }

    case 'skewb': {
      for (const f of ['U', 'R', 'L', 'B']) {
        const g = makeGroup(f, 2, [{ id: f }, { id: `${f}'` }]);
        if (g) primaryGroups.push(g);
      }
      rotGroups = compact([
        makeGroup('x', 3, [{ id: 'x' }, { id: "x'" }, { id: 'x2' }]),
        makeGroup('y', 3, [{ id: 'y' }, { id: "y'" }, { id: 'y2' }]),
        makeGroup('z', 3, [{ id: 'z' }, { id: "z'" }, { id: 'z2' }]),
      ]);
      break;
    }

    case 'ivy': {
      for (const f of ['R', 'L', 'D', 'B']) {
        const g = makeGroup(f, 2, [{ id: f }, { id: `${f}'` }]);
        if (g) primaryGroups.push(g);
      }
      rotGroups = compact([
        makeGroup('x', 3, [{ id: 'x' }, { id: "x'" }, { id: 'x2' }]),
        makeGroup('y', 3, [{ id: 'y' }, { id: "y'" }, { id: 'y2' }]),
        makeGroup('z', 3, [{ id: 'z' }, { id: "z'" }, { id: 'z2' }]),
      ]);
      break;
    }

    case 'dino': {
      for (const f of ['F', 'L', 'R', 'U', 'D', 'BL', 'BR', 'B']) {
        const g = makeGroup(f, 2, [{ id: f }, { id: `${f}'` }]);
        if (g) primaryGroups.push(g);
      }
      rotGroups = compact([
        makeGroup('x', 3, [{ id: 'x' }, { id: "x'" }, { id: 'x2' }]),
        makeGroup('y', 3, [{ id: 'y' }, { id: "y'" }, { id: 'y2' }]),
        makeGroup('z', 3, [{ id: 'z' }, { id: "z'" }, { id: 'z2' }]),
      ]);
      break;
    }

    case 'megaminx': {
      for (const f of ['U', 'F', 'R', 'L', 'DR', 'DL']) {
        const g = makeGroup(f, 2, [
          { id: f },
          { id: `${f}'` },
          { id: `${f}2` },
          { id: `${f}2'` },
        ]);
        if (g) primaryGroups.push(g);
      }
      rotGroups = compact([
        makeGroup('x', 2, [{ id: 'x' }, { id: "x'" }]),
        makeGroup('y', 2, [{ id: 'y' }, { id: "y'" }]),
        makeGroup('z', 2, [{ id: 'z' }, { id: "z'" }]),
      ]);
      break;
    }

    case 'sq1': {
      const uGroup = makeGroup(
        '(n,0)',
        4,
        [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6].map((n) => ({ id: `(${n},0)` })),
      );
      const dGroup = makeGroup(
        '(0,n)',
        4,
        [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6].map((n) => ({ id: `(0,${n})` })),
      );
      const sGroup = makeGroup('/', 1, [{ id: '/' }]);
      if (uGroup) primaryGroups.push(uGroup);
      if (dGroup) primaryGroups.push(dGroup);
      if (sGroup) extraGroups.push(sGroup);
      // No cube rotations for SQ1 per WCA standard
      rotGroups = [];
      break;
    }

    case 'penta2': {
      primaryGroups.push(
        ...compact([
          makeGroup('U', 2, [{ id: 'U' }, { id: "U'" }]),
          makeGroup('D', 2, [{ id: 'D' }, { id: "D'" }]),
        ]),
      );
      extraGroups.push(
        ...compact([
          makeGroup('side180', 3, [{ id: 'F2' }, { id: 'R2' }, { id: 'L2' }]),
        ]),
      );
      rotGroups = compact([
        makeGroup('rot', 3, [{ id: 'y' }, { id: "y'" }, { id: 'z2' }]),
      ]);
      break;
    }
  }

  return { primaryGroups, extraGroups, rotGroups };
}

// =========================================================================
// Fisher Cube Shapeshifting Pose State Helpers (26 pieces in (E1, Y, E2))
// =========================================================================

export function createInitialFisherPoses(): FisherPiecePose[] {
  const poses: FisherPiecePose[] = [];
  for (const a of [-1, 0, 1] as const) {
    for (const y of [-1, 0, 1] as const) {
      for (const b of [-1, 0, 1] as const) {
        if (a === 0 && y === 0 && b === 0) continue;
        poses.push({ a, y, b, quat: [0, 0, 0, 1] });
      }
    }
  }
  return poses;
}

const _fisherPosVec = new THREE.Vector3();
const _fisherQ = new THREE.Quaternion();
const _fisherCurQ = new THREE.Quaternion();

export function getFisherPoseCoordVector(
  pose: FisherPiecePose,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  return out
    .copy(FISHER_E1)
    .multiplyScalar(pose.a)
    .addScaledVector(FISHER_Y, pose.y)
    .addScaledVector(FISHER_E2, pose.b);
}

export function isFisherPoseInMoveSlice(
  pose: FisherPiecePose,
  move: TurnMoveSpec,
): boolean {
  getFisherPoseCoordVector(pose, _fisherPosVec);
  const d = _fisherPosVec.dot(move.axis);
  return d >= move.minDot && d <= move.maxDot;
}

export function applyTurnMoveToFisherPoses(
  poses: FisherPiecePose[],
  move: TurnMoveSpec,
): FisherPiecePose[] {
  _fisherQ.setFromAxisAngle(move.axis, move.angle);
  const snapCoord = (v: number): -1 | 0 | 1 => {
    const r = Math.round(v);
    if (r <= -1) return -1;
    if (r >= 1) return 1;
    return 0;
  };

  return poses.map((p) => {
    if (!isFisherPoseInMoveSlice(p, move)) return p;
    getFisherPoseCoordVector(p, _fisherPosVec).applyQuaternion(_fisherQ);
    _fisherCurQ.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
    _fisherCurQ.premultiply(_fisherQ).normalize();
    return {
      a: snapCoord(_fisherPosVec.dot(FISHER_E1)),
      y: snapCoord(_fisherPosVec.dot(FISHER_Y)),
      b: snapCoord(_fisherPosVec.dot(FISHER_E2)),
      quat: [_fisherCurQ.x, _fisherCurQ.y, _fisherCurQ.z, _fisherCurQ.w],
    };
  });
}

export function findFisherSwipeTurnMove(
  piecePose: FisherPiecePose,
  hitPointWorld: THREE.Vector3,
  dragWorldDir: THREE.Vector3,
  hitNormalWorld: THREE.Vector3,
): TurnMoveSpec | null {
  const desiredAxis = new THREE.Vector3()
    .crossVectors(hitNormalWorld, dragWorldDir)
    .normalize();
  if (desiredAxis.lengthSq() < 0.01) return null;

  const allMoves = getPuzzleMoves('fisher').filter((m) => !m.isRotation);
  let bestMove: TurnMoveSpec | null = null;
  let bestScore = -1;

  for (const m of allMoves) {
    if (!isFisherPoseInMoveSlice(piecePose, m)) continue;
    const axisAlign = Math.abs(desiredAxis.dot(m.axis));
    const normalOverlap = Math.abs(hitNormalWorld.dot(m.axis));
    if (normalOverlap > 0.94) continue;

    const tangent = new THREE.Vector3().crossVectors(m.axis, hitPointWorld);
    if (tangent.lengthSq() < 1e-4) continue;
    const signFactor = m.angle >= 0 ? 1 : -1;
    const motionAlign = tangent.multiplyScalar(signFactor).normalize().dot(dragWorldDir);
    if (motionAlign <= 0.15) continue;

    const score = axisAlign * 0.65 + motionAlign * 0.35;
    if (score > bestScore) {
      bestScore = score;
      bestMove = m;
    }
  }

  return bestMove;
}

function isInMoveSlice(pos: THREE.Vector3, move: TurnMoveSpec): boolean {
  const rel = pos.clone().sub(move.pivot);
  const d = rel.dot(move.axis);
  return d >= move.minDot && d <= move.maxDot;
}

function getArrowWorldVector(meta: StickerGeoMeta, dir: ArrowDirection): THREE.Vector3 {
  switch (dir) {
    case 0:
      return meta.up;
    case 1:
      return meta.right;
    case 2:
      return meta.up.clone().negate();
    case 3:
      return meta.right.clone().negate();
  }
}

export function applyTurnMoveToStickers(
  puzzleType: PuzzleType,
  stickers: StickerState[],
  move: TurnMoveSpec,
  ivyParity: IvyParity = 0,
): StickerState[] {
  // Shapeshifting piece-tracked puzzles store physical piece transforms directly
  if (puzzleType === 'fisher' || puzzleType === 'sq1' || move.targetFtoMode) {
    return stickers;
  }

  const effectiveMove =
    puzzleType === 'ivy' ? resolveIvyMoveForParity(move, ivyParity) : move;
  const srcMeta =
    puzzleType === 'ivy'
      ? getIvyStickerMeta(ivyParity)
      : getPuzzleStickerMeta(puzzleType);
  const nextIvyParity: IvyParity =
    puzzleType === 'ivy' && doesIvyMoveFlipParity(effectiveMove)
      ? ivyParity === 0
        ? 1
        : 0
      : ivyParity;
  const dstMetaList =
    puzzleType === 'ivy' ? getIvyStickerMeta(nextIvyParity) : srcMeta;

  const q = new THREE.Quaternion().setFromAxisAngle(
    effectiveMove.axis,
    effectiveMove.angle,
  );
  const next = stickers.map((s) => ({ ...s }));

  for (let i = 0; i < srcMeta.length; i++) {
    const m = srcMeta[i];
    if (!isInMoveSlice(m.center, effectiveMove)) continue;

    const rotPos = m.center
      .clone()
      .sub(effectiveMove.pivot)
      .applyQuaternion(q)
      .add(effectiveMove.pivot);
    const rotNorm = m.normal.clone().applyQuaternion(q);

    let bestJ = i;
    let bestDist = Infinity;
    for (let j = 0; j < dstMetaList.length; j++) {
      const target = dstMetaList[j];
      if (rotNorm.dot(target.normal) < 0.92) continue;
      const dist = rotPos.distanceToSquared(target.center);
      if (dist < bestDist) {
        bestDist = dist;
        bestJ = j;
      }
    }

    const src = stickers[i];
    if (!src) continue;
    const copied: StickerState = { ...src };

    if (src.arrow !== undefined && src.arrow !== null) {
      const oldVec = getArrowWorldVector(m, src.arrow);
      const newVec = oldVec.clone().applyQuaternion(q);
      let bestArrow: ArrowDirection = src.arrow;
      let bestDot = -2;
      const dstMeta = dstMetaList[bestJ];
      for (const candidate of [0, 1, 2, 3] as ArrowDirection[]) {
        const dVec = getArrowWorldVector(dstMeta, candidate);
        const dot = newVec.dot(dVec);
        if (dot > bestDot) {
          bestDot = dot;
          bestArrow = candidate;
        }
      }
      copied.arrow = bestArrow;
    }

    next[bestJ] = copied;
  }

  return next;
}

/**
 * Given a raycasted sticker and a 3D tangent drag direction on that sticker's plane,
 * resolve the best matching puzzle slice turn and rotation direction.
 */
export function findSwipeTurnMove(
  puzzleType: PuzzleType,
  stickerIndex: number,
  dragWorldDir: THREE.Vector3,
  hitNormal: THREE.Vector3,
  ivyParity: IvyParity = 0,
): TurnMoveSpec | null {
  const allMeta =
    puzzleType === 'ivy'
      ? getIvyStickerMeta(ivyParity)
      : getPuzzleStickerMeta(puzzleType);
  const meta = allMeta[stickerIndex];
  if (!meta) return null;

  const desiredAxis = new THREE.Vector3()
    .crossVectors(hitNormal, dragWorldDir)
    .normalize();
  if (desiredAxis.lengthSq() < 0.01) return null;

  const allMoves = (
    puzzleType === 'ivy'
      ? getIvyMovesForParity(ivyParity)
      : getPuzzleMoves(puzzleType)
  ).filter((m) => !m.isRotation);
  let bestMove: TurnMoveSpec | null = null;
  let bestScore = -1;

  for (const m of allMoves) {
    if (!isInMoveSlice(meta.center, m)) continue;

    const axisAlign = Math.abs(desiredAxis.dot(m.axis));
    const normalOverlap = Math.abs(hitNormal.dot(m.axis));
    if (normalOverlap > 0.94) continue;

    const rel = meta.center.clone().sub(m.pivot);
    const tangent = new THREE.Vector3().crossVectors(m.axis, rel);
    if (tangent.lengthSq() < 1e-5) continue;
    const signFactor = m.angle >= 0 ? 1 : -1;
    const isHalfTurn = Math.abs(Math.abs(m.angle) - Math.PI) < 1e-3;
    const signedAlign = tangent
      .clone()
      .multiplyScalar(signFactor)
      .normalize()
      .dot(dragWorldDir);
    const motionAlign = isHalfTurn ? Math.abs(signedAlign) : signedAlign;
    if (motionAlign <= 0.15) continue;

    const sliceSpan = m.maxDot - m.minDot;
    const specificityBonus = sliceSpan < 1.2 ? 0.18 : sliceSpan < 9 ? 0.08 : 0;
    const quickBonus = m.quickButton ? 0.04 : 0;

    const score = axisAlign * 0.65 + motionAlign * 0.35 + specificityBonus + quickBonus;
    if (score > bestScore) {
      bestScore = score;
      bestMove =
        isHalfTurn && signedAlign < 0 ? { ...m, angle: -m.angle } : m;
    }
  }

  return bestMove;
}

function normalizeAlgText(text: string): string {
  return text
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[［]/g, '[')
    .replace(/[］]/g, ']')
    .replace(/[｛]/g, '{')
    .replace(/[｝]/g, '}')
    .replace(/[，]/g, ',')
    .replace(/[／]/g, '/')
    .replace(/[’′＇]/g, "'")
    .replace(/[−–—－]/g, '-');
}

/**
 * Parse a move algorithm string into individual TurnMoveSpecs.
 * - For Square-1: supports `(u,d)` and unparenthesized `u,d` with or without spaces around `/`.
 * - For other puzzles: ignores grouping parentheses/brackets (`()`, `[]`, `{}`), supports attached
 *   group repeats like `(R U R' U')3`, and expands `2` / `2'` modifiers.
 */
export function parseAlgorithm(
  puzzleType: PuzzleType,
  text: string,
  ftoMode: FtoOrientationMode = 'corner',
): { moves: TurnMoveSpec[]; invalidTokens: string[] } {
  const allMoves = getPuzzleMoves(puzzleType, ftoMode);
  const normalized = normalizeAlgText(text);

  if (puzzleType === 'sq1') {
    const result: TurnMoveSpec[] = [];
    const invalidTokens: string[] = [];
    const byId = new Map(allMoves.map((m) => [m.id, m]));
    // Normalize into [-5..6] mod 12
    const norm = (n: number) => {
      const r = ((n % 12) + 12) % 12;
      return r > 6 ? r - 12 : r;
    };
    // Support standard WCA SQ1 notation with or without parentheses or spaces around `/`:
    // e.g. `(1,0)/(-1,-1)/(3,0)/` or `/ 3,3 / -1,0 / 2,-4 / 4,-2`
    const sq1TokenRegex =
      /\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)|(-?\d+)\s*,\s*(-?\d+)|\/|[()[\]{}]|[^\s/()[\]{}]+/g;
    let match: RegExpExecArray | null;
    while ((match = sq1TokenRegex.exec(normalized)) !== null) {
      const raw = match[0].trim();
      if (
        !raw ||
        raw === ',' ||
        raw === '(' ||
        raw === ')' ||
        raw === '[' ||
        raw === ']' ||
        raw === '{' ||
        raw === '}'
      ) {
        continue;
      }
      if (raw === '/') {
        const slash = byId.get('/');
        if (slash) result.push(slash);
        continue;
      }
      const uStr = match[1] ?? match[3];
      const dStr = match[2] ?? match[4];
      if (uStr !== undefined && dStr !== undefined) {
        const u = norm(parseInt(uStr, 10));
        const d = norm(parseInt(dStr, 10));
        if (u !== 0) {
          const mu = byId.get(`(${u},0)`);
          if (mu) result.push(mu);
        }
        if (d !== 0) {
          const md = byId.get(`(0,${d})`);
          if (md) result.push(md);
        }
        continue;
      }
      invalidTokens.push(raw);
    }
    return { moves: result, invalidTokens };
  }

  let byExact = new Map<string, TurnMoveSpec>();
  let byLower = new Map<string, TurnMoveSpec>();
  const rebuildLookups = (movesList: TurnMoveSpec[]) => {
    byExact = new Map<string, TurnMoveSpec>();
    byLower = new Map<string, TurnMoveSpec>();
    for (const m of movesList) {
      byExact.set(m.id, m);
      if (!byLower.has(m.id.toLowerCase())) {
        byLower.set(m.id.toLowerCase(), m);
      }
    }
  };
  rebuildLookups(allMoves);

  const lookupMove = (token: string): TurnMoveSpec | undefined =>
    byExact.get(token) ?? byLower.get(token.toLowerCase());

  const resolveMoveToken = (clean: string): TurnMoveSpec[] | null => {
    const direct = lookupMove(clean);
    if (direct) return [direct];
    if (clean.length > 2 && clean.endsWith("2'")) {
      const base = clean.slice(0, -2);
      const basePrime = lookupMove(`${base}'`);
      if (basePrime) return [basePrime, basePrime];
      const baseDouble = lookupMove(`${base}2`);
      if (baseDouble) return [baseDouble];
      const baseMove = lookupMove(base);
      if (baseMove) return [baseMove, baseMove];
    }
    if (clean.length > 1 && clean.endsWith('2')) {
      const base = clean.slice(0, -1);
      const baseMove = lookupMove(base);
      if (baseMove) return [baseMove, baseMove];
    }
    return null;
  };

  // Tokenize grouping delimiters separately so `(R U R' U')` and `(R U R' U')3` never fail lookup.
  // For FTO, also isolate `/` so it toggles notation between corner-front and face-front modes.
  let activeFtoMode: FtoOrientationMode = ftoMode;
  const tokenRegex =
    puzzleType === 'fto'
      ? /\/|[()[\]{}]|[^\s,()[\]{}/]+/g
      : /[()[\]{}]|[^\s,()[\]{}]+/g;
  const frames: TurnMoveSpec[][] = [[]];
  const invalidTokens: string[] = [];
  const MAX_GROUP_REPEAT = 20;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(normalized)) !== null) {
    const raw = match[0];
    if (puzzleType === 'fto' && raw === '/') {
      activeFtoMode = activeFtoMode === 'corner' ? 'face' : 'corner';
      rebuildLookups(getPuzzleMoves('fto', activeFtoMode));
      frames[frames.length - 1].push(createFtoModeSwitchMove(activeFtoMode));
      continue;
    }
    if (raw === '(' || raw === '[' || raw === '{') {
      frames.push([]);
      continue;
    }
    if (raw === ')' || raw === ']' || raw === '}') {
      // Optional attached repeat count after closing delimiter, e.g. `(R U R' U')3` or `(R U)*2`
      let repeat = 1;
      const tail = normalized.slice(tokenRegex.lastIndex);
      const repMatch = tail.match(/^(?:[×*]?(\d+))(?=[\s,()[\]{}/]|$)/);
      if (repMatch) {
        const parsedRep = parseInt(repMatch[1], 10);
        if (parsedRep >= 1) {
          repeat = Math.min(parsedRep, MAX_GROUP_REPEAT);
          tokenRegex.lastIndex += repMatch[0].length;
        }
      }
      if (frames.length > 1) {
        const groupMoves = frames.pop()!;
        const target = frames[frames.length - 1];
        for (let r = 0; r < repeat; r++) {
          target.push(...groupMoves);
        }
      }
      continue;
    }

    const resolved = resolveMoveToken(raw);
    if (resolved) {
      frames[frames.length - 1].push(...resolved);
    } else {
      invalidTokens.push(raw);
    }
  }

  // Flush any unclosed grouping frames so valid moves inside aren't lost
  while (frames.length > 1) {
    const leftover = frames.pop()!;
    frames[frames.length - 1].push(...leftover);
  }

  return { moves: frames[0], invalidTokens };
}

export function generateScrambleMoves(
  puzzleType: PuzzleType,
  ftoMode: FtoOrientationMode = 'corner',
): TurnMoveSpec[] {
  if (puzzleType === 'sq1') {
    const byId = new Map(getPuzzleMoves('sq1').map((m) => [m.id, m]));
    return generateSq1ScrambleIds(12)
      .map((id) => byId.get(id))
      .filter((m): m is TurnMoveSpec => Boolean(m));
  }

  const quick = getPuzzleMoves(puzzleType, ftoMode).filter((m) => {
    if (m.isRotation) return false;
    if (puzzleType === 'pyraminx') {
      return Boolean(m.quickButton) && !['u', 'r', 'l', 'b'].some((t) => m.id.startsWith(t));
    }
    if (puzzleType === 'megaminx' || puzzleType === 'fto') {
      return !m.id.includes('w') && !m.id.startsWith('M');
    }
    if (puzzleType === '3x3' || puzzleType === 'arrow3x3' || puzzleType === 'fisher') {
      return /^[URFDLB]'?$/.test(m.id);
    }
    if (puzzleType === '4x4') {
      return Boolean(m.quickButton) && !/^[urfdlb]'?$/.test(m.id);
    }
    return Boolean(m.quickButton) && !/^[MES]/.test(m.id);
  });
  const pool = quick.length > 0 ? quick : getPuzzleMoves(puzzleType).filter((m) => !m.isRotation);

  const lengthMap: Record<PuzzleType, number> = {
    '2x2': 10,
    '3x3': 20,
    '4x4': 32,
    '5x5': 42,
    '6x6': 52,
    '7x7': 60,
    '2x2x3': 14,
    '3x3x2': 16,
    skewb: 12,
    ivy: 10,
    fisher: 18,
    pyraminx: 12,
    fto: 18,
    dino: 14,
    megaminx: 28,
    arrow3x3: 20,
    sq1: 24,
    penta2: 16,
  };
  const targetLen = lengthMap[puzzleType] ?? 18;
  const seq: TurnMoveSpec[] = [];
  let lastKey = '';

  for (let i = 0; i < targetLen; i++) {
    const candidates = pool.filter((m) => (m.axisKey ?? m.id) !== lastKey);
    const pickFrom = candidates.length > 0 ? candidates : pool;
    const picked = pickFrom[Math.floor(Math.random() * pickFrom.length)];
    seq.push(picked);
    lastKey = picked.axisKey ?? picked.id;
  }

  return seq;
}

interface OrientationGroupEntry {
  quat: THREE.Quaternion;
  moves: TurnMoveSpec[];
}

const orientationGroupCache = new Map<string, OrientationGroupEntry[]>();

function getRotationGroupEntries(
  puzzleType: PuzzleType,
  ftoMode: FtoOrientationMode = 'corner',
): OrientationGroupEntry[] {
  const key = puzzleType === 'fto' ? `fto:${ftoMode}` : puzzleType;
  const cached = orientationGroupCache.get(key);
  if (cached) return cached;

  const rots = getPuzzleMoves(puzzleType, ftoMode).filter((m) => m.isRotation);
  const qKey = (q: THREE.Quaternion) => {
    const n = q.clone().normalize();
    const arr = [n.x, n.y, n.z, n.w];
    const firstNonZero = arr.find((v) => Math.abs(v) > 1e-4) ?? 1;
    const sign = firstNonZero < 0 ? -1 : 1;
    return arr.map((v) => Math.round(v * sign * 1000)).join(',');
  };

  const start: OrientationGroupEntry = {
    quat: new THREE.Quaternion(),
    moves: [],
  };
  const seen = new Map<string, OrientationGroupEntry>([[qKey(start.quat), start]]);
  const queue: OrientationGroupEntry[] = [start];

  while (queue.length > 0 && seen.size < 120) {
    const cur = queue.shift()!;
    for (const m of rots) {
      const mq = new THREE.Quaternion().setFromAxisAngle(m.axis, m.angle);
      const nextQ = mq.multiply(cur.quat.clone()).normalize();
      const k = qKey(nextQ);
      if (!seen.has(k)) {
        const entry: OrientationGroupEntry = {
          quat: nextQ,
          moves: [...cur.moves, m],
        };
        seen.set(k, entry);
        queue.push(entry);
      }
    }
  }

  const list = [...seen.values()];
  orientationGroupCache.set(key, list);
  return list;
}

/**
 * Find the shortest sequence of whole-puzzle rotation moves whose resulting orientation
 * brings the currently viewed face closest to the puzzle's canonical front frame.
 */
export function findClosestOrientationMoves(
  puzzleType: PuzzleType,
  camQuat: THREE.Quaternion,
  homeQuat: THREE.Quaternion,
  ftoMode: FtoOrientationMode = 'corner',
): { quat: THREE.Quaternion; moves: TurnMoveSpec[] } {
  const group = getRotationGroupEntries(puzzleType, ftoMode);
  if (group.length <= 1) {
    return { quat: new THREE.Quaternion(), moves: [] };
  }
  const target = homeQuat.clone().multiply(camQuat.clone().invert()).normalize();
  let best = group[0];
  let bestDot = -1;
  for (const entry of group) {
    const dot = Math.abs(entry.quat.dot(target));
    if (dot > bestDot) {
      bestDot = dot;
      best = entry;
    }
  }
  return best;
}
