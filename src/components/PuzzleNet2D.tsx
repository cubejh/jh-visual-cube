import React, {
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import * as THREE from 'three';
import {
  getDino4Regions2D,
  getMegaminx11Regions2D,
  getSkewb5Regions2D,
  getTriangle9SubFaces2D,
  insetPolygon,
} from '../three/shapeUtils';
import {
  canSliceSq1,
  createSolvedSq1State,
  getSq1PlacedPieces,
  SQ1_EQUATOR_STICKERS,
  SQ1_SEAM_DEG,
} from '../three/sq1Model';
import {
  evalPenta2PieceRadius,
  getPenta2PieceHalfRad,
  PENTA2_PIECES,
} from '../three/penta2Model';
import {
  IvyParity,
  PuzzleType,
  Sq1State,
  StickerState,
} from '../types/puzzle';

export interface PuzzleNet2DHandle {
  exportPng: (resolution: number) => Promise<string | null>;
}

interface PuzzleNet2DProps {
  puzzleType: PuzzleType;
  stickers: StickerState[];
  sq1State?: Sq1State;
  ivyParity?: IvyParity;
  onStickerClick: (index: number, isSecondary?: boolean) => void;
  compact?: boolean;
  lang?: 'zh' | 'en';
  puzzleOpacity?: number;
}

interface SvgPolygonItem {
  index: number;
  points: string;
  pathD?: string;
  cx?: number;
  cy?: number;
  arrowScale?: number;
}

interface NetFaceLabel {
  text: string;
  x: number;
  y: number;
  isHeader?: boolean;
}

interface NetOverlayLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  dashArray?: string;
}

interface NetGeometryData {
  viewBox: string;
  width: number;
  height: number;
  bgShapes: { type: 'rect' | 'poly'; dOrPoints: string; rx?: number; x?: number; y?: number; w?: number; h?: number }[];
  stickers: SvgPolygonItem[];
  labels: NetFaceLabel[];
  overlayLines?: NetOverlayLine[];
}

function ptsToStr(pts: { x: number; y: number }[]): string {
  return pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
}

function roundedPolyPathD(verts: THREE.Vector2[], radius: number): string {
  const n = verts.length;
  if (n < 3) return '';
  const starts: THREE.Vector2[] = [];
  const ends: THREE.Vector2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = verts[(i - 1 + n) % n];
    const curr = verts[i];
    const next = verts[(i + 1) % n];
    const vp = new THREE.Vector2().subVectors(prev, curr);
    const vn = new THREE.Vector2().subVectors(next, curr);
    const r = Math.min(radius, vp.length() * 0.38, vn.length() * 0.38);
    vp.normalize().multiplyScalar(r);
    vn.normalize().multiplyScalar(r);
    starts.push(new THREE.Vector2().addVectors(curr, vp));
    ends.push(new THREE.Vector2().addVectors(curr, vn));
  }
  let d = `M ${starts[0].x.toFixed(2)} ${starts[0].y.toFixed(2)} `;
  for (let i = 0; i < n; i++) {
    const curr = verts[i];
    const end = ends[i];
    const nextStart = starts[(i + 1) % n];
    d += `Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${end.x.toFixed(2)} ${end.y.toFixed(2)} `;
    d += `L ${nextStart.x.toFixed(2)} ${nextStart.y.toFixed(2)} `;
  }
  return d + 'Z';
}

function buildCuboidNet(nx: number, ny: number, nz: number): NetGeometryData {
  const maxDim = Math.max(nx, ny, nz);
  const cell = 140 / maxDim;
  const gap = 14;
  const pad = 28;
  const cellGap = maxDim <= 3 ? 6 : maxDim === 4 ? 4.5 : maxDim === 5 ? 3.5 : maxDim === 6 ? 2.8 : 2.2;
  const cornerR = maxDim <= 3 ? 6 : maxDim === 4 ? 4.5 : maxDim === 5 ? 3.2 : 2.2;

  const wU = nx * cell;
  const hU = nz * cell;
  const wF = nx * cell;
  const hF = ny * cell;
  const wR = nz * cell;
  const hR = ny * cell;

  // Positions matching cross: U above F; L, F, R, B in middle row; D below F
  const xL = pad;
  const xF = xL + wR + gap;
  const xR = xF + wF + gap;
  const xB = xR + wR + gap;

  const yU = pad;
  const yMid = yU + hU + gap;
  const yD = yMid + hF + gap;

  const faces: { id: string; cols: number; rows: number; fx: number; fy: number }[] = [
    { id: 'U', cols: nx, rows: nz, fx: xF, fy: yU },
    { id: 'R', cols: nz, rows: ny, fx: xR, fy: yMid },
    { id: 'F', cols: nx, rows: ny, fx: xF, fy: yMid },
    { id: 'D', cols: nx, rows: nz, fx: xF, fy: yD },
    { id: 'L', cols: nz, rows: ny, fx: xL, fy: yMid },
    { id: 'B', cols: nx, rows: ny, fx: xB, fy: yMid },
  ];

  const bgShapes: NetGeometryData['bgShapes'] = [];
  const stickers: SvgPolygonItem[] = [];
  const labels: NetFaceLabel[] = [];

  let idx = 0;
  for (const f of faces) {
    const fw = f.cols * cell;
    const fh = f.rows * cell;
    bgShapes.push({
      type: 'rect',
      dOrPoints: '',
      x: f.fx - 4,
      y: f.fy - 4,
      w: fw + 8,
      h: fh + 8,
      rx: 12,
    });
    labels.push({
      text: f.id,
      x: f.fx + fw / 2,
      y: f.fy - 12,
    });

    for (let r = 0; r < f.rows; r++) {
      for (let c = 0; c < f.cols; c++) {
        const x = f.fx + c * cell + cellGap / 2;
        const y = f.fy + r * cell + cellGap / 2;
        const w = cell - cellGap;
        const verts = [
          new THREE.Vector2(x, y),
          new THREE.Vector2(x + w, y),
          new THREE.Vector2(x + w, y + w),
          new THREE.Vector2(x, y + w),
        ];
        stickers.push({
          index: idx++,
          points: ptsToStr(verts),
          pathD: roundedPolyPathD(verts, cornerR),
          cx: x + w / 2,
          cy: y + w / 2,
          arrowScale: w / 36,
        });
      }
    }
  }

  const width = xB + wF + pad;
  const height = yD + hU + pad;
  return {
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    bgShapes,
    stickers,
    labels,
  };
}

function buildPolygonCubeNet(
  getFacePolygons: (faceId: string, halfSize: number) => THREE.Vector2[][],
): NetGeometryData {
  const faceSize = 140;
  const gap = 14;
  const pad = 28;
  const step = faceSize + gap;
  const placements = [
    { id: 'U', gx: 1, gy: 0 },
    { id: 'R', gx: 2, gy: 1 },
    { id: 'F', gx: 1, gy: 1 },
    { id: 'D', gx: 1, gy: 2 },
    { id: 'L', gx: 0, gy: 1 },
    { id: 'B', gx: 3, gy: 1 },
  ];

  const bgShapes: NetGeometryData['bgShapes'] = [];
  const stickers: SvgPolygonItem[] = [];
  const labels: NetFaceLabel[] = [];

  let idx = 0;
  for (const p of placements) {
    const fx = pad + p.gx * step;
    const fy = pad + p.gy * step;
    const cx = fx + faceSize / 2;
    const cy = fy + faceSize / 2;

    bgShapes.push({
      type: 'rect',
      dOrPoints: '',
      x: fx - 4,
      y: fy - 4,
      w: faceSize + 8,
      h: faceSize + 8,
      rx: 12,
    });
    labels.push({ text: p.id, x: cx, y: fy - 12 });

    const polys = getFacePolygons(p.id, faceSize / 2 - 4);
    for (const poly of polys) {
      const inset = insetPolygon(poly, 2.5);
      // Map Y-up 2D math coordinates to Y-down SVG coordinates centered at (cx, cy)
      const svgVerts = inset.map((v) => new THREE.Vector2(cx + v.x, cy - v.y));
      stickers.push({
        index: idx++,
        points: ptsToStr(svgVerts),
        pathD: roundedPolyPathD(svgVerts, 3.5),
      });
    }
  }

  const width = pad * 2 + 4 * faceSize + 3 * gap;
  const height = pad * 2 + 3 * faceSize + 2 * gap;
  return {
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    bgShapes,
    stickers,
    labels,
  };
}

function buildIvyNet(ivyParity: IvyParity = 0): NetGeometryData {
  const faceSize = 140;
  const gap = 14;
  const pad = 28;
  const step = faceSize + gap;
  const flipDiag = (d: 'BL-TR' | 'TL-BR'): 'BL-TR' | 'TL-BR' =>
    ivyParity === 1 ? (d === 'BL-TR' ? 'TL-BR' : 'BL-TR') : d;
  const placements: { id: string; gx: number; gy: number; diag: 'BL-TR' | 'TL-BR' }[] = [
    { id: 'U', gx: 1, gy: 0, diag: flipDiag('TL-BR') },
    { id: 'R', gx: 2, gy: 1, diag: flipDiag('TL-BR') },
    { id: 'F', gx: 1, gy: 1, diag: flipDiag('BL-TR') },
    { id: 'D', gx: 1, gy: 2, diag: flipDiag('TL-BR') },
    { id: 'L', gx: 0, gy: 1, diag: flipDiag('TL-BR') },
    { id: 'B', gx: 3, gy: 1, diag: flipDiag('BL-TR') },
  ];

  const bgShapes: NetGeometryData['bgShapes'] = [];
  const stickers: SvgPolygonItem[] = [];
  const labels: NetFaceLabel[] = [];

  let idx = 0;
  for (const p of placements) {
    const fx = pad + p.gx * step;
    const fy = pad + p.gy * step;
    const cx = fx + faceSize / 2;
    const cy = fy + faceSize / 2;
    const h = faceSize / 2 - 7;
    const bulge = faceSize * 0.36;
    const halfGap = 4.5;

    bgShapes.push({
      type: 'rect',
      dOrPoints: '',
      x: fx - 4,
      y: fy - 4,
      w: faceSize + 8,
      h: faceSize + 8,
      rx: 12,
    });
    labels.push({ text: p.id, x: cx, y: fy - 12 });

    // Local SVG coordinates around (cx, cy); Note SVG Y is down!
    // In 3D frame: +right = +X, +up = -Y_svg.
    // So BL-TR in 3D is (-h, +h) -> (+h, -h) in SVG.
    const toSvg = (vx: number, vy: number) =>
      new THREE.Vector2(cx + (p.diag === 'BL-TR' ? vx : -vx), cy - vy);

    const pStart = new THREE.Vector2(-h, -h);
    const pEnd = new THREE.Vector2(h, h);
    const cUpper = new THREE.Vector2(-bulge, bulge);
    const cLower = new THREE.Vector2(bulge, -bulge);

    const evalQ = (p0: THREE.Vector2, p1: THREE.Vector2, p2: THREE.Vector2, t: number) => {
      const u = 1 - t;
      const x = u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x;
      const y = u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y;
      const dx = 2 * u * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
      const dy = 2 * u * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
      const len = Math.hypot(dx, dy) || 1;
      return {
        pos: new THREE.Vector2(x, y),
        normal: new THREE.Vector2(-dy / len, dx / len),
      };
    };

    const leafTop: THREE.Vector2[] = [];
    const leafBot: THREE.Vector2[] = [];
    const wingTop: THREE.Vector2[] = [];
    const wingBot: THREE.Vector2[] = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = 0.04 + (i / steps) * 0.92;
      const u = evalQ(pStart, cUpper, pEnd, t);
      leafTop.push(u.pos.clone().addScaledVector(u.normal, -halfGap).clampScalar(-h, h));
      wingTop.push(u.pos.clone().addScaledVector(u.normal, halfGap).clampScalar(-h, h));
      const l = evalQ(pStart, cLower, pEnd, t);
      leafBot.push(l.pos.clone().addScaledVector(l.normal, halfGap).clampScalar(-h, h));
      wingBot.push(l.pos.clone().addScaledVector(l.normal, -halfGap).clampScalar(-h, h));
    }

    const makePath = (pts: THREE.Vector2[]) =>
      'M ' +
      pts
        .map((v) => {
          const s = toSvg(v.x, v.y);
          return `${s.x.toFixed(2)} ${s.y.toFixed(2)}`;
        })
        .join(' L ') +
      ' Z';

    const wingAPts = [new THREE.Vector2(-h, h), ...wingTop];
    const leafPts = [...leafBot, ...leafTop.slice().reverse()];
    const wingBPts = [new THREE.Vector2(h, -h), ...wingBot.slice().reverse()];

    stickers.push({ index: idx++, points: '', pathD: makePath(wingAPts) });
    stickers.push({ index: idx++, points: '', pathD: makePath(leafPts) });
    stickers.push({ index: idx++, points: '', pathD: makePath(wingBPts) });
  }

  const width = pad * 2 + 4 * faceSize + 3 * gap;
  const height = pad * 2 + 3 * faceSize + 2 * gap;
  return {
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    bgShapes,
    stickers,
    labels,
  };
}

function buildPyraminxNet(): NetGeometryData {
  const side = 220;
  const h = (side * Math.sqrt(3)) / 2;
  const cx = 290;
  const topY = 54;

  // Classic unfolded triangle of 4 faces: F (center upright), L (left inverted), R (right inverted), D (bottom inverted)
  const T = new THREE.Vector2(cx, topY);
  const FL = new THREE.Vector2(cx - side / 2, topY + h);
  const FR = new THREE.Vector2(cx + side / 2, topY + h);
  const BK_L = new THREE.Vector2(cx - side, topY);
  const BK_R = new THREE.Vector2(cx + side, topY);
  const BK_D = new THREE.Vector2(cx, topY + 2 * h);

  // Order matches PYRAMINX_FACES: F, L, R, D
  const faces: { id: string; vTop: THREE.Vector2; vLeft: THREE.Vector2; vRight: THREE.Vector2 }[] = [
    { id: 'F', vTop: T, vLeft: FL, vRight: FR },
    { id: 'L', vTop: T, vLeft: BK_L, vRight: FL },
    { id: 'R', vTop: T, vLeft: FR, vRight: BK_R },
    { id: 'D', vTop: BK_D, vLeft: FR, vRight: FL },
  ];

  const bgShapes: NetGeometryData['bgShapes'] = [];
  const stickers: SvgPolygonItem[] = [];
  const labels: NetFaceLabel[] = [];

  let idx = 0;
  for (const f of faces) {
    bgShapes.push({
      type: 'poly',
      dOrPoints: ptsToStr([f.vTop, f.vLeft, f.vRight]),
    });
    const center = new THREE.Vector2()
      .add(f.vTop)
      .add(f.vLeft)
      .add(f.vRight)
      .divideScalar(3);
    labels.push({ text: f.id, x: center.x, y: center.y });

    const subTris = getTriangle9SubFaces2D(f.vTop, f.vLeft, f.vRight);
    for (const tri of subTris) {
      const insetTri = insetPolygon(tri, 4.5);
      stickers.push({
        index: idx++,
        points: ptsToStr(insetTri),
        pathD: roundedPolyPathD(insetTri, 5),
      });
    }
  }

  return {
    viewBox: `0 0 ${cx * 2} ${topY * 2 + 2 * h}`,
    width: cx * 2,
    height: topY * 2 + 2 * h,
    bgShapes,
    stickers,
    labels,
  };
}

function buildFTONet(lang: 'zh' | 'en' = 'zh'): NetGeometryData {
  // csTimer-style dual square layout: Left = Front (+Z), Right = Back after y2 (-Z)
  // Exact 1-to-1 vertex mapping matching buildFTO in src/three/puzzleBuilder.ts
  const r = 138;
  const sqSize = r * 2;
  const gapX = 46;
  const padX = 28;
  const padTop = 44;
  const padBottom = 22;

  const cL = new THREE.Vector2(padX + r, padTop + r);
  const cR = new THREE.Vector2(padX + sqSize + gapX + r, padTop + r);

  // Front view (+Z facing viewer: +X right, +Y up -> SVG -Y up)
  const F_C = cL;
  const F_TL = new THREE.Vector2(cL.x - r, cL.y - r); // V_UL
  const F_TR = new THREE.Vector2(cL.x + r, cL.y - r); // V_UR
  const F_BL = new THREE.Vector2(cL.x - r, cL.y + r); // V_DL
  const F_BR = new THREE.Vector2(cL.x + r, cL.y + r); // V_DR

  // Back view after y2 ((x,y,z) -> (-x,y,-z))
  const B_C = cR;
  const B_TL = new THREE.Vector2(cR.x - r, cR.y - r); // V_UR
  const B_TR = new THREE.Vector2(cR.x + r, cR.y - r); // V_UL
  const B_BL = new THREE.Vector2(cR.x - r, cR.y + r); // V_DR
  const B_BR = new THREE.Vector2(cR.x + r, cR.y + r); // V_DL

  const faceTriangles = new Map<
    string,
    { vTop: THREE.Vector2; vLeft: THREE.Vector2; vRight: THREE.Vector2 }
  >([
    // Front 4 faces around V_F
    ['U', { vTop: F_C, vLeft: F_TR, vRight: F_TL }],
    ['F', { vTop: F_C, vLeft: F_BL, vRight: F_BR }],
    ['R', { vTop: F_TR, vLeft: F_C, vRight: F_BR }],
    ['L', { vTop: F_TL, vLeft: F_BL, vRight: F_C }],
    // Back 4 faces around V_B (after y2)
    ['B', { vTop: B_C, vLeft: B_TR, vRight: B_TL }],
    ['D', { vTop: B_C, vLeft: B_BL, vRight: B_BR }],
    ['BR', { vTop: B_TL, vLeft: B_BL, vRight: B_C }],
    ['BL', { vTop: B_TR, vLeft: B_C, vRight: B_BR }],
  ]);

  // Order matches FTO_FACES: U, F, R, L, BR, BL, B, D
  const faceOrder = ['U', 'F', 'R', 'L', 'BR', 'BL', 'B', 'D'];

  const bgShapes: NetGeometryData['bgShapes'] = [
    {
      type: 'rect',
      dOrPoints: '',
      x: cL.x - r - 4,
      y: cL.y - r - 4,
      w: sqSize + 8,
      h: sqSize + 8,
      rx: 10,
    },
    {
      type: 'rect',
      dOrPoints: '',
      x: cR.x - r - 4,
      y: cR.y - r - 4,
      w: sqSize + 8,
      h: sqSize + 8,
      rx: 10,
    },
  ];
  const stickers: SvgPolygonItem[] = [];
  const labels: NetFaceLabel[] = [
    { text: lang === 'zh' ? '正面' : 'Front', x: cL.x, y: padTop - 22, isHeader: true },
    { text: 'y2', x: cR.x, y: padTop - 22, isHeader: true },
  ];

  let idx = 0;
  for (const id of faceOrder) {
    const f = faceTriangles.get(id)!;
    bgShapes.push({
      type: 'poly',
      dOrPoints: ptsToStr([f.vTop, f.vLeft, f.vRight]),
    });
    const center = new THREE.Vector2()
      .add(f.vTop)
      .add(f.vLeft)
      .add(f.vRight)
      .divideScalar(3);
    labels.push({ text: id, x: center.x, y: center.y });

    const subTris = getTriangle9SubFaces2D(f.vTop, f.vLeft, f.vRight);
    for (const tri of subTris) {
      const insetTri = insetPolygon(tri, 3.8);
      stickers.push({
        index: idx++,
        points: ptsToStr(insetTri),
        pathD: roundedPolyPathD(insetTri, 3.5),
      });
    }
  }

  const width = padX * 2 + sqSize * 2 + gapX;
  const height = padTop + sqSize + padBottom;
  return {
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    bgShapes,
    stickers,
    labels,
  };
}

function buildMegaminxNet(): NetGeometryData {
  // Dual-flower net: Left flower centered on U, Right flower centered on D
  const R = 64;
  const apothem = R * Math.cos(Math.PI / 5); // center-to-edge
  const ringDist = apothem * 2 + 8;

  const leftCenter = new THREE.Vector2(215, 215);
  const rightCenter = new THREE.Vector2(615, 215);

  const faceConfigs: {
    id: string;
    cx: number;
    cy: number;
    rotDeg: number; // rotation in SVG space
  }[] = [];

  // U: vertex pointing UP (-90 deg in SVG), flat bottom edge
  faceConfigs.push({ id: 'U', cx: leftCenter.x, cy: leftCenter.y, rotDeg: 0 });

  // Upper 5 faces around U (F at bottom +90 deg, R +18 deg, BR -54 deg, BL -126 deg, L +162 deg)
  const upperRing: { id: string; angleDeg: number }[] = [
    { id: 'F', angleDeg: 90 },
    { id: 'R', angleDeg: 18 },
    { id: 'BR', angleDeg: -54 },
    { id: 'BL', angleDeg: -126 },
    { id: 'L', angleDeg: 162 },
  ];
  for (const item of upperRing) {
    const rad = (item.angleDeg * Math.PI) / 180;
    faceConfigs.push({
      id: item.id,
      cx: leftCenter.x + Math.cos(rad) * ringDist,
      cy: leftCenter.y + Math.sin(rad) * ringDist,
      rotDeg: item.angleDeg + 90, // flat edge touches U, vertex points outward
    });
  }

  // Lower 5 faces around D (DR, DBR, DB, DBL, DL)
  // Order in MEGAMINX_FACES: U, F, R, BR, BL, L, DR, DBR, DB, DBL, DL, D
  const lowerRing: { id: string; angleDeg: number }[] = [
    { id: 'DR', angleDeg: -18 },
    { id: 'DBR', angleDeg: 54 },
    { id: 'DB', angleDeg: 126 },
    { id: 'DBL', angleDeg: -162 },
    { id: 'DL', angleDeg: -90 },
  ];
  // Wait: let's match D's orientation (vertex pointing UP = -90 deg in SVG? No, if D has vertex at top (+up), flat edge at bottom (-up -> DB), then DB is at +90 deg!)
  // Let's check exact angles around D when D has rotDeg = 0 (vertex up -90 deg, flat bottom +90 deg):
  // Edge normals of D are at +90° (DB), +18° (DBR), -54° (DR), -126° (DL), +162° (DBL)!
  const lowerRingExact: { id: string; angleDeg: number }[] = [
    { id: 'DR', angleDeg: -54 },
    { id: 'DBR', angleDeg: 18 },
    { id: 'DB', angleDeg: 90 },
    { id: 'DBL', angleDeg: 162 },
    { id: 'DL', angleDeg: -126 },
  ];
  void lowerRing;
  for (const item of lowerRingExact) {
    const rad = (item.angleDeg * Math.PI) / 180;
    faceConfigs.push({
      id: item.id,
      cx: rightCenter.x + Math.cos(rad) * ringDist,
      cy: rightCenter.y + Math.sin(rad) * ringDist,
      rotDeg: item.angleDeg + 90,
    });
  }

  faceConfigs.push({ id: 'D', cx: rightCenter.x, cy: rightCenter.y, rotDeg: 0 });

  const regions2D = getMegaminx11Regions2D(R);
  const bgShapes: NetGeometryData['bgShapes'] = [];
  const stickers: SvgPolygonItem[] = [];
  const labels: NetFaceLabel[] = [];

  let idx = 0;
  for (const fc of faceConfigs) {
    const rotRad = (fc.rotDeg * Math.PI) / 180;
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);

    const xform = (v: THREE.Vector2) => {
      // Flip Y from 2D math (Y-up) to SVG (Y-down), then rotate by rotRad
      const sx = v.x;
      const sy = -v.y;
      return new THREE.Vector2(
        fc.cx + sx * cosR - sy * sinR,
        fc.cy + sx * sinR + sy * cosR,
      );
    };

    // Outer pentagon background
    const outerPent: THREE.Vector2[] = [];
    for (let k = 0; k < 5; k++) {
      const a = Math.PI / 2 - (k * 2 * Math.PI) / 5;
      outerPent.push(xform(new THREE.Vector2(Math.cos(a) * (R + 3), Math.sin(a) * (R + 3))));
    }
    bgShapes.push({ type: 'poly', dOrPoints: ptsToStr(outerPent) });
    labels.push({ text: fc.id, x: fc.cx, y: fc.cy });

    for (const poly of regions2D) {
      const insetPoly = insetPolygon(poly, 2.2);
      const svgPoly = insetPoly.map(xform);
      stickers.push({
        index: idx++,
        points: ptsToStr(svgPoly),
        pathD: roundedPolyPathD(svgPoly, 3),
      });
    }
  }

  return {
    viewBox: '0 0 830 430',
    width: 830,
    height: 430,
    bgShapes,
    stickers,
    labels,
  };
}

function buildSq1Net(sq1State: Sq1State): NetGeometryData {
  // csTimer-style Square-1 2D net (no text labels):
  //   Top:    U layer (rigid 60° kite corners & 30° triangular edges, Front at bottom edge)
  //   Middle: Equator bar (left fixed half + right half reflecting flipped state & width)
  //   Bottom: D layer (rigid 60° kite corners & 30° triangular edges viewed from below, Front at top edge)
  const cx = 220;
  const uCy = 148;
  const eqY = 306;
  const dCy = 464;
  const R = 82; // inscribed square half-side (peak radius = R * sqrt(2) ≈ 116)
  const sideThick = 15; // constant perpendicular band width for side stickers
  const rSideUnit = 1 / Math.cos(THREE.MathUtils.degToRad(15));
  const rPeakUnit = Math.SQRT2;

  const bgShapes: NetGeometryData['bgShapes'] = [];
  const stickers: SvgPolygonItem[] = [];
  const labels: NetFaceLabel[] = [];
  const overlayLines: NetOverlayLine[] = [];

  // Rigid polar coordinate in layer XZ plane (x = sin α, z = cos α)
  const polarPt = (deg: number, radius: number) => {
    const rad = THREE.MathUtils.degToRad(deg);
    return { x: Math.sin(rad) * radius, z: Math.cos(rad) * radius };
  };

  // Map layer-local XZ point to SVG point
  // U layer (top view from +Y): +X right, +Z down (front at bottom edge)
  // D layer (bottom view from -Y): +X right, +Z up (front at top edge)
  const toSvg = (layer: 'U' | 'D', p: { x: number; z: number }) => {
    if (layer === 'U') {
      return new THREE.Vector2(cx + p.x, uCy + p.z);
    }
    return new THREE.Vector2(cx + p.x, dCy - p.z);
  };

  const placed = getSq1PlacedPieces(sq1State);
  for (const p of placed) {
    const a0 = SQ1_SEAM_DEG + p.startSlot * 30;
    const isCorner = p.def.type === 'C';
    const a1 = a0 + (isCorner ? 60 : 30);
    const aMid = a0 + 30;
    const centerSvg = toSvg(p.layer, { x: 0, z: 0 });

    const rSideOut = (R + 2.5) * rSideUnit;
    const rPeakOut = (R + 2.5) * rPeakUnit;
    const rSideIn = (R - sideThick) * rSideUnit;
    const rPeakIn = (R - sideThick) * rPeakUnit;

    const p0Out = toSvg(p.layer, polarPt(a0, rSideOut));
    const p1Out = toSvg(p.layer, polarPt(a1, rSideOut));
    const pMidOut = isCorner ? toSvg(p.layer, polarPt(aMid, rPeakOut)) : null;

    const bgPts = pMidOut ? [centerSvg, p0Out, pMidOut, p1Out] : [centerSvg, p0Out, p1Out];
    bgShapes.push({ type: 'poly', dOrPoints: ptsToStr(bgPts) });

    // Top/bottom face sticker (parallel inset from outer edge)
    const p0In = toSvg(p.layer, polarPt(a0, rSideIn));
    const p1In = toSvg(p.layer, polarPt(a1, rSideIn));
    const pMidIn = isCorner ? toSvg(p.layer, polarPt(aMid, rPeakIn)) : null;
    const topVerts = insetPolygon(
      pMidIn ? [centerSvg, p0In, pMidIn, p1In] : [centerSvg, p0In, p1In],
      2,
    );
    stickers.push({
      index: p.def.topSticker,
      points: ptsToStr(topVerts),
      pathD: roundedPolyPathD(topVerts, 2.2),
    });

    // Side sticker bands (swap corner sides when piece flipped to opposite layer)
    const s0Idx = p.isFlipped && isCorner ? p.def.sideStickers[1] : p.def.sideStickers[0];
    const s1Idx = p.isFlipped && isCorner ? p.def.sideStickers[0] : p.def.sideStickers[1];

    if (isCorner && pMidOut && pMidIn) {
      const band0 = insetPolygon([p0In, p0Out, pMidOut, pMidIn], 1.5);
      stickers.push({
        index: s0Idx,
        points: ptsToStr(band0),
        pathD: roundedPolyPathD(band0, 1.8),
      });
      const band1 = insetPolygon([pMidIn, pMidOut, p1Out, p1In], 1.5);
      stickers.push({
        index: s1Idx,
        points: ptsToStr(band1),
        pathD: roundedPolyPathD(band1, 1.8),
      });
    } else {
      const band0 = insetPolygon([p0In, p0Out, p1Out, p1In], 1.5);
      stickers.push({
        index: p.def.sideStickers[0],
        points: ptsToStr(band0),
        pathD: roundedPolyPathD(band0, 1.8),
      });
    }
  }

  // Middle equator bar (exact front-edge widths for left fixed half and right normal/flipped half)
  const eqH = 26;
  const fullEqW = R * 2;
  const eqX = cx - R;
  const shortRatio = (1 - Math.tan(THREE.MathUtils.degToRad(15))) * 0.5;
  const longRatio = 1 - shortRatio;
  const leftW = fullEqW * shortRatio;
  const rightW = fullEqW * (sq1State.eqFlipped ? shortRatio : longRatio);
  const gap = 3;

  bgShapes.push({
    type: 'rect',
    dOrPoints: '',
    x: eqX - 4,
    y: eqY - eqH / 2 - 4,
    w: leftW + gap + rightW + 8,
    h: eqH + 8,
    rx: 6,
  });

  const makeRectSticker = (x: number, y: number, w: number, h: number, idx: number) => {
    const verts = [
      new THREE.Vector2(x, y),
      new THREE.Vector2(x + w, y),
      new THREE.Vector2(x + w, y + h),
      new THREE.Vector2(x, y + h),
    ];
    stickers.push({
      index: idx,
      points: ptsToStr(verts),
      pathD: roundedPolyPathD(verts, 2.2),
    });
  };

  // Left equator half (fixed short front edge): Blue side + Red front
  const lSideW = leftW * 0.34 - gap / 2;
  makeRectSticker(eqX, eqY - eqH / 2, lSideW, eqH, SQ1_EQUATOR_STICKERS.leftSide);
  makeRectSticker(
    eqX + lSideW + gap,
    eqY - eqH / 2,
    leftW - lSideW - gap,
    eqH,
    SQ1_EQUATOR_STICKERS.leftFront,
  );

  // Right equator half (flips on `/`): long Red/Green when normal, short Orange/Green when flipped
  const rxStart = eqX + leftW + gap;
  const rSideW = sq1State.eqFlipped ? rightW * 0.34 - gap / 2 : rightW * 0.24 - gap / 2;
  const rMainW = rightW - rSideW - gap;
  if (!sq1State.eqFlipped) {
    makeRectSticker(rxStart, eqY - eqH / 2, rMainW, eqH, SQ1_EQUATOR_STICKERS.rightFront);
    makeRectSticker(rxStart + rMainW + gap, eqY - eqH / 2, rSideW, eqH, SQ1_EQUATOR_STICKERS.rightSide);
  } else {
    makeRectSticker(rxStart, eqY - eqH / 2, rMainW, eqH, SQ1_EQUATOR_STICKERS.rightBack);
    makeRectSticker(rxStart + rMainW + gap, eqY - eqH / 2, rSideW, eqH, SQ1_EQUATOR_STICKERS.rightSide);
  }

  // Subtle dashed slice-plane guide line on U and D layers showing whether `/` can cut cleanly
  const sliceable = canSliceSq1(sq1State);
  const lineColor = sliceable ? 'rgba(226,232,240,0.45)' : 'rgba(248,113,113,0.72)';
  const rLine = R * rPeakUnit + 12;
  const uLineA = toSvg('U', polarPt(SQ1_SEAM_DEG, rLine));
  const uLineB = toSvg('U', polarPt(SQ1_SEAM_DEG + 180, rLine));
  const dLineA = toSvg('D', polarPt(SQ1_SEAM_DEG, rLine));
  const dLineB = toSvg('D', polarPt(SQ1_SEAM_DEG + 180, rLine));
  overlayLines.push(
    { x1: uLineA.x, y1: uLineA.y, x2: uLineB.x, y2: uLineB.y, stroke: lineColor, dashArray: '5 4' },
    { x1: dLineA.x, y1: dLineA.y, x2: dLineB.x, y2: dLineB.y, stroke: lineColor, dashArray: '5 4' },
  );

  return {
    viewBox: '0 0 440 612',
    width: 440,
    height: 612,
    bgShapes,
    stickers,
    labels,
    overlayLines,
  };
}

function buildPenta2Net(): NetGeometryData {
  // Unfolded 5-Axis 2x2 prism net (30 stickers):
  //   Top:    U curved Reuleaux triangle (6 stickers: 3 Big Corners + 3 Small Edges, F edge at bottom)
  //   Middle: L, F, R lateral faces (each 2 rows x 3 columns: Big Corner | Small Edge | Big Corner)
  //   Bottom: D curved Reuleaux triangle (6 stickers, F edge at top)
  const width = 590;
  const height = 570;
  const cx = width / 2;
  const scale = 68;
  const uCy = 132;
  const sideTopY = 228;
  const faceW = 166;
  const faceH = 114;
  const gapX = 16;
  const dCy = 438;

  const bgShapes: NetGeometryData['bgShapes'] = [];
  const stickers: SvgPolygonItem[] = [];
  const labels: NetFaceLabel[] = [];

  const toCapSvg = (layer: 'U' | 'D', x: number, z: number) =>
    layer === 'U' ? new THREE.Vector2(cx + x, uCy + z) : new THREE.Vector2(cx + x, dCy - z);

  // Build U and D curved Reuleaux triangular caps (each has 3 Big Corners + 3 Small Edges)
  const buildCap = (layer: 'U' | 'D') => {
    const outerBgPts: THREE.Vector2[] = [];
    const bgStepsPerSlot = 12;
    for (let slot = 0; slot < 6; slot++) {
      const kind = slot % 2 === 0 ? 'edge' : 'corner';
      const halfRad = getPenta2PieceHalfRad(kind);
      const centerA = THREE.MathUtils.degToRad(slot * 60);
      for (let i = 0; i < bgStepsPerSlot; i++) {
        const delta = -halfRad + (i / bgStepsPerSlot) * (halfRad * 2);
        const theta = centerA + delta;
        const r = evalPenta2PieceRadius(kind, delta) * scale + 4;
        outerBgPts.push(toCapSvg(layer, r * Math.sin(theta), r * Math.cos(theta)));
      }
    }
    bgShapes.push({
      type: 'poly',
      dOrPoints: ptsToStr(outerBgPts),
    });

    const layerPieces = PENTA2_PIECES.filter((p) => p.layer === layer);
    const steps = 14;
    const seamHalfPx = 4.2; // matching wider parallel piece gap
    for (const piece of layerPieces) {
      const centerA = THREE.MathUtils.degToRad(piece.azimuthDeg);
      const halfRad = getPenta2PieceHalfRad(piece.kind);
      const rSeam = evalPenta2PieceRadius(piece.kind, halfRad) * scale;
      const outerAngInset = Math.asin(Math.min(0.85, seamHalfPx / rSeam));
      const rInner = piece.kind === 'corner' ? 18 : 21;
      const innerAngInset = Math.asin(Math.min(0.85, seamHalfPx / rInner));

      const outerPts: THREE.Vector2[] = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const delta = -halfRad + outerAngInset + t * (halfRad * 2 - outerAngInset * 2);
        const theta = centerA + delta;
        const r = Math.max(rInner + 6, evalPenta2PieceRadius(piece.kind, delta) * scale - 5);
        outerPts.push(toCapSvg(layer, r * Math.sin(theta), r * Math.cos(theta)));
      }

      const startInnerA = centerA - halfRad + innerAngInset;
      const endInnerA = centerA + halfRad - innerAngInset;
      const innerStart = toCapSvg(
        layer,
        rInner * Math.sin(startInnerA),
        rInner * Math.cos(startInnerA),
      );
      const innerEnd = toCapSvg(
        layer,
        rInner * Math.sin(endInnerA),
        rInner * Math.cos(endInnerA),
      );

      const polyPts = [innerStart, ...outerPts, innerEnd];
      const pathD =
        'M ' +
        polyPts.map((pt) => `${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`).join(' L ') +
        ' Z';
      stickers.push({
        index: piece.capSticker,
        points: ptsToStr(polyPts),
        pathD,
      });
    }
  };

  buildCap('U');
  buildCap('D');

  // Middle row: L (18..23), F (6..11), R (12..17)
  // Proportional column widths [Big Corner half, Small Edge, Big Corner half]
  const colRatios = [0.36, 0.28, 0.36];
  const cellGap = 9;
  const cornerR = 6;

  const sideFaces: { id: string; fx: number; rows: [number[], number[]] }[] = [
    {
      id: 'L',
      fx: cx - faceW / 2 - gapX - faceW,
      rows: [
        [18, 19, 20],
        [21, 22, 23],
      ],
    },
    {
      id: 'F',
      fx: cx - faceW / 2,
      rows: [
        [6, 7, 8],
        [9, 10, 11],
      ],
    },
    {
      id: 'R',
      fx: cx + faceW / 2 + gapX,
      rows: [
        [12, 13, 14],
        [15, 16, 17],
      ],
    },
  ];

  const rowH = faceH / 2;
  for (const sf of sideFaces) {
    bgShapes.push({
      type: 'rect',
      dOrPoints: '',
      x: sf.fx - 4,
      y: sideTopY - 4,
      w: faceW + 8,
      h: faceH + 8,
      rx: 12,
    });
    labels.push({
      text: sf.id,
      x: sf.fx + faceW / 2,
      y: sideTopY - 12,
    });

    for (let r = 0; r < 2; r++) {
      let cursorX = sf.fx;
      for (let c = 0; c < 3; c++) {
        const colW = faceW * colRatios[c];
        const x = cursorX + cellGap / 2;
        const y = sideTopY + r * rowH + cellGap / 2;
        const w = colW - cellGap;
        const h = rowH - cellGap;
        const verts = [
          new THREE.Vector2(x, y),
          new THREE.Vector2(x + w, y),
          new THREE.Vector2(x + w, y + h),
          new THREE.Vector2(x, y + h),
        ];
        stickers.push({
          index: sf.rows[r][c],
          points: ptsToStr(verts),
          pathD: roundedPolyPathD(verts, cornerR),
        });
        cursorX += colW;
      }
    }
  }

  return {
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    bgShapes,
    stickers,
    labels,
  };
}

export const PuzzleNet2D = forwardRef<PuzzleNet2DHandle, PuzzleNet2DProps>(
  function PuzzleNet2D(
    {
      puzzleType,
      stickers,
      sq1State,
      ivyParity = 0,
      onStickerClick,
      compact = false,
      lang = 'zh',
      puzzleOpacity = 1,
    },
    ref,
  ) {
    const svgRef = useRef<SVGSVGElement | null>(null);
    const effectiveSq1State = sq1State ?? createSolvedSq1State();

    const netData = useMemo<NetGeometryData | null>(() => {
      switch (puzzleType) {
        case '2x2':
          return buildCuboidNet(2, 2, 2);
        case '3x3':
        case 'arrow3x3':
          return buildCuboidNet(3, 3, 3);
        case '4x4':
          return buildCuboidNet(4, 4, 4);
        case '5x5':
          return buildCuboidNet(5, 5, 5);
        case '6x6':
          return buildCuboidNet(6, 6, 6);
        case '7x7':
          return buildCuboidNet(7, 7, 7);
        case '2x2x3':
          return buildCuboidNet(2, 3, 2);
        case '3x3x2':
          return buildCuboidNet(3, 2, 3);
        case 'skewb':
          return buildPolygonCubeNet((_faceId, half) => getSkewb5Regions2D(half));
        case 'fisher':
          return null;
        case 'ivy':
          return buildIvyNet(ivyParity);
        case 'pyraminx':
          return buildPyraminxNet();
        case 'fto':
          return buildFTONet(lang);
        case 'dino':
          return buildPolygonCubeNet((_faceId, half) => getDino4Regions2D(half));
        case 'megaminx':
          return buildMegaminxNet();
        case 'sq1':
          return buildSq1Net(effectiveSq1State);
        case 'penta2':
          return buildPenta2Net();
      }
    }, [puzzleType, lang, effectiveSq1State, ivyParity]);

    useImperativeHandle(ref, () => ({
      exportPng: async (resolution: number) => {
        const svgEl = svgRef.current;
        if (!svgEl || !netData) return null;

        const clone = svgEl.cloneNode(true) as SVGSVGElement;
        // Hide face labels if needed? Keeping subtle labels or clean stickers — actually removing labels for clean diagram PNG or keeping? Let's keep stickers crisp and remove small UI guide labels on export so PNG looks pure!
        clone.querySelectorAll('[data-export-ignore="true"]').forEach((n) => n.remove());

        const aspect = netData.width / netData.height;
        const outW = aspect >= 1 ? resolution : Math.round(resolution * aspect);
        const outH = aspect >= 1 ? Math.round(resolution / aspect) : resolution;

        clone.setAttribute('width', String(outW));
        clone.setAttribute('height', String(outH));

        const serializer = new XMLSerializer();
        const svgStr = serializer.serializeToString(clone);
        const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);

        try {
          const img = new Image();
          img.decoding = 'async';
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = (err) => reject(err);
            img.src = url;
          });

          const canvas = document.createElement('canvas');
          canvas.width = outW;
          canvas.height = outH;
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.clearRect(0, 0, outW, outH);
          ctx.drawImage(img, 0, 0, outW, outH);
          return canvas.toDataURL('image/png');
        } finally {
          URL.revokeObjectURL(url);
        }
      },
    }));

    const bodyFill = '#11141a';
    const bodyStroke = '#262b36';
    const labelColor = '#94a3b8';

    if (!netData) {
      return (
        <div className="w-full h-full flex items-center justify-center p-4 text-xs text-neutral-400">
          {lang === 'zh' ? '此方塊不支援展開圖' : 'Net view is not supported for this puzzle'}
        </div>
      );
    }

    return (
      <div
        className={
          compact
            ? 'w-full h-full flex items-center justify-center'
            : 'w-full h-full flex items-center justify-center p-6 sm:p-10 pb-36'
        }
      >
        <svg
          ref={svgRef}
          viewBox={netData.viewBox}
          style={{ opacity: puzzleOpacity }}
          className={
            compact
              ? 'max-w-full max-h-full w-auto h-auto select-none'
              : 'max-w-full max-h-full w-auto h-auto drop-shadow-[0_20px_40px_rgba(0,0,0,0.45)] select-none'
          }
          onContextMenu={(e) => e.preventDefault()}
        >
          {/* Body backing plates */}
          <g>
            {netData.bgShapes.map((bg, i) =>
              bg.type === 'rect' ? (
                <rect
                  key={i}
                  x={bg.x}
                  y={bg.y}
                  width={bg.w}
                  height={bg.h}
                  rx={bg.rx}
                  fill={bodyFill}
                  stroke={bodyStroke}
                  strokeWidth={2}
                />
              ) : (
                <polygon
                  key={i}
                  points={bg.dOrPoints}
                  fill={bodyFill}
                  stroke={bodyStroke}
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
              ),
            )}
          </g>

          {/* Interactive Stickers */}
          <g>
            {netData.stickers.map((item) => {
              const st = stickers[item.index] ?? { color: '#F8FAFC', opacity: 1 };
              const isHidden = st.opacity <= 0.005;
              return (
                <g
                  key={item.index}
                  className="cursor-pointer group"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onStickerClick(item.index, e.button === 2);
                  }}
                >
                  {item.pathD ? (
                    <path
                      d={item.pathD}
                      fill={isHidden ? 'transparent' : st.color}
                      fillOpacity={isHidden ? 0 : st.opacity}
                      stroke={
                        isHidden
                          ? 'rgba(148,163,184,0.35)'
                          : 'rgba(255,255,255,0.18)'
                      }
                      strokeDasharray={isHidden ? '4 3' : undefined}
                      strokeWidth={1.2}
                      className="transition-opacity duration-100 group-hover:brightness-110"
                    />
                  ) : (
                    <polygon
                      points={item.points}
                      fill={isHidden ? 'transparent' : st.color}
                      fillOpacity={isHidden ? 0 : st.opacity}
                      stroke={
                        isHidden
                          ? 'rgba(148,163,184,0.35)'
                          : 'rgba(255,255,255,0.18)'
                      }
                      strokeDasharray={isHidden ? '4 3' : undefined}
                      strokeWidth={1.2}
                      className="transition-opacity duration-100 group-hover:brightness-110"
                    />
                  )}
                  {!isHidden &&
                    st.arrow !== undefined &&
                    st.arrow !== null &&
                    item.cx !== undefined &&
                    item.cy !== undefined && (
                      <path
                        d="M 0 -11 L 8 -2 L 3.5 -2 L 3.5 10 L -3.5 10 L -3.5 -2 L -8 -2 Z"
                        fill={
                          (() => {
                            const hex = st.color.replace('#', '');
                            const r = parseInt(hex.slice(0, 2), 16) || 0;
                            const g = parseInt(hex.slice(2, 4), 16) || 0;
                            const b = parseInt(hex.slice(4, 6), 16) || 0;
                            return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62
                              ? '#0f172a'
                              : '#ffffff';
                          })()
                        }
                        fillOpacity={st.opacity}
                        transform={`translate(${item.cx.toFixed(1)}, ${item.cy.toFixed(1)}) rotate(${st.arrow * 90}) scale(${(item.arrowScale ?? 1).toFixed(2)})`}
                        pointerEvents="none"
                      />
                    )}
                </g>
              );
            })}
          </g>

          {netData.overlayLines && netData.overlayLines.length > 0 && (
            <g pointerEvents="none">
              {netData.overlayLines.map((ln, idx) => (
                <line
                  key={idx}
                  x1={ln.x1}
                  y1={ln.y1}
                  x2={ln.x2}
                  y2={ln.y2}
                  stroke={ln.stroke}
                  strokeWidth={2}
                  strokeDasharray={ln.dashArray}
                  strokeLinecap="round"
                />
              ))}
            </g>
          )}

        </svg>
      </div>
    );
  },
);
