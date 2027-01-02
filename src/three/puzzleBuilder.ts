import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  ArrowDirection,
  FisherPiecePose,
  IvyParity,
  PuzzleType,
  Sq1State,
  StickerState,
} from '../types/puzzle';
import {
  createIvyFaceShapes,
  createRoundedPolygonShape,
  createRoundedSquareShape,
  getDino4Regions2D,
  getFisherSide9Regions2D,
  getFisherTop9Regions2D,
  getMegaminx11Regions2D,
  getSkewb5Regions2D,
  getTriangle9SubFaces2D,
  insetPolygon,
} from './shapeUtils';
import {
  createSolvedSq1State,
  getSq1PieceTransform,
  getSq1PlacedPieces,
  SQ1_COLORS,
  SQ1_EQ_LEFT_INDEX,
  SQ1_EQ_RIGHT_INDEX,
  SQ1_EQUATOR_STICKERS,
  SQ1_HALF_SIZE,
  SQ1_LAYER_HEIGHT,
  SQ1_PIECES,
  SQ1_SLICE_AXIS,
} from './sq1Model';
import {
  evalPenta2PieceRadius,
  getPenta2PieceHalfRad,
  PENTA2_LAYER_HEIGHT,
  PENTA2_PIECES,
  PENTA2_SIDE_NORMALS,
  Penta2PieceKind,
  samplePenta2PieceArcXZ,
} from './penta2Model';

export interface StickerGeoMeta {
  index: number;
  faceId: string;
  center: THREE.Vector3;
  normal: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
}

export interface MovablePiece {
  mesh: THREE.Object3D;
  center: THREE.Vector3;
  homePosition: THREE.Vector3;
  homeQuaternion: THREE.Quaternion;
}

export interface FisherPieceGroupRef {
  group: THREE.Group;
  initA: -1 | 0 | 1;
  initY: -1 | 0 | 1;
  initB: -1 | 0 | 1;
}

export interface Sq1PieceGroupRef {
  pieceId: number; // 0..15 pieces, 16 = eqLeft, 17 = eqRight
  group: THREE.Group;
}

export interface IvyParityVariant {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
}

export interface BuiltPuzzle {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
  fisherPieceGroups?: FisherPieceGroupRef[];
  sq1PieceGroups?: Sq1PieceGroupRef[];
  ivyParityVariants?: [IvyParityVariant, IvyParityVariant];
  dispose: () => void;
}

interface FaceFrame {
  id: string;
  normal: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
}

const CUBE_FACE_FRAMES: FaceFrame[] = [
  {
    id: 'U',
    normal: new THREE.Vector3(0, 1, 0),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 0, -1),
  },
  {
    id: 'R',
    normal: new THREE.Vector3(1, 0, 0),
    right: new THREE.Vector3(0, 0, -1),
    up: new THREE.Vector3(0, 1, 0),
  },
  {
    id: 'F',
    normal: new THREE.Vector3(0, 0, 1),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 1, 0),
  },
  {
    id: 'D',
    normal: new THREE.Vector3(0, -1, 0),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 0, 1),
  },
  {
    id: 'L',
    normal: new THREE.Vector3(-1, 0, 0),
    right: new THREE.Vector3(0, 0, 1),
    up: new THREE.Vector3(0, 1, 0),
  },
  {
    id: 'B',
    normal: new THREE.Vector3(0, 0, -1),
    right: new THREE.Vector3(-1, 0, 0),
    up: new THREE.Vector3(0, 1, 0),
  },
];

function createBodyMaterial(): THREE.MeshPhysicalMaterial {
  // Black ABS speedcube plastic
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#161920'),
    roughness: 0.34,
    metalness: 0.04,
    clearcoat: 0.38,
    clearcoatRoughness: 0.22,
  });
}

function createCoreMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#080a0e'),
    roughness: 0.92,
    metalness: 0.0,
  });
}

const arrowTextureCache = new Map<string, THREE.CanvasTexture>();

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62;
}

function getArrowCanvasTexture(
  colorHex: string,
  arrow: ArrowDirection,
): THREE.CanvasTexture {
  const key = `${colorHex.toUpperCase()}_${arrow}`;
  const existing = arrowTextureCache.get(key);
  if (existing) return existing;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = colorHex;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate((arrow * Math.PI) / 2);

  const ink = isLightHex(colorHex) ? '#0f172a' : '#ffffff';
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Sleek geometric arrow pointing UP (-Y on canvas)
  ctx.beginPath();
  ctx.moveTo(0, -76);
  ctx.lineTo(58, -14);
  ctx.lineTo(24, -14);
  ctx.lineTo(24, 72);
  ctx.lineTo(-24, 72);
  ctx.lineTo(-24, -14);
  ctx.lineTo(-58, -14);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  arrowTextureCache.set(key, tex);
  return tex;
}

function normalizeTileTopUVs(geo: THREE.BufferGeometry, tileSize: number): void {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos || !norm || !uv) return;

  const half = tileSize / 2;
  for (let i = 0; i < pos.count; i++) {
    const nz = norm.getZ(i);
    if (nz > 0.85) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      uv.setXY(i, (x + half) / tileSize, (y + half) / tileSize);
    } else {
      // Edge / bevel stays solid sticker background color
      uv.setXY(i, 0.02, 0.02);
    }
  }
  uv.needsUpdate = true;
}

function createStickerMaterial(state: StickerState): THREE.MeshPhysicalMaterial {
  const hasArrow = state.arrow !== undefined && state.arrow !== null;
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hasArrow ? '#ffffff' : state.color),
    map: hasArrow ? getArrowCanvasTexture(state.color, state.arrow!) : null,
    roughness: 0.15,
    metalness: 0.0,
    clearcoat: 0.75,
    clearcoatRoughness: 0.12,
    ior: 1.49,
    transparent: state.opacity < 0.999,
    opacity: state.opacity,
    depthWrite: state.opacity >= 0.999,
  });
  return mat;
}

export function applyStickerStateToMesh(
  mesh: THREE.Mesh,
  state: StickerState,
  puzzleOpacity = 1,
): void {
  const mat = mesh.material as THREE.MeshPhysicalMaterial | THREE.MeshBasicMaterial;
  const hasArrow = state.arrow !== undefined && state.arrow !== null;
  const nextMap = hasArrow ? getArrowCanvasTexture(state.color, state.arrow!) : null;

  mesh.userData.baseOpacity = state.opacity;
  const effectiveOpacity = Math.max(0, Math.min(1, state.opacity * puzzleOpacity));
  const isHidden = effectiveOpacity <= 0.005;
  const isTransparent = effectiveOpacity < 0.999;

  mesh.visible = true;
  mesh.castShadow = effectiveOpacity > 0.35;
  mesh.renderOrder = 1;

  const syncMat = (m: THREE.MeshPhysicalMaterial | THREE.MeshBasicMaterial) => {
    const mapChanged = Boolean(m.map) !== Boolean(nextMap);
    m.map = nextMap;
    m.color.set(hasArrow ? '#ffffff' : state.color);
    if (
      m.transparent !== isTransparent ||
      m.colorWrite !== !isHidden ||
      mapChanged
    ) {
      m.transparent = isTransparent;
      m.colorWrite = !isHidden;
      m.needsUpdate = true;
    }
    m.opacity = isHidden ? 0 : effectiveOpacity;
    m.depthWrite = !isTransparent;
  };

  syncMat(mat);
  const litPair = mat.userData?.litPair as THREE.MeshPhysicalMaterial | undefined;
  const flatPair = mat.userData?.flatPair as THREE.MeshBasicMaterial | undefined;
  if (litPair) syncMat(litPair);
  if (flatPair) syncMat(flatPair);
}

export function applyPuzzleOpacityToBuiltPuzzle(
  built: BuiltPuzzle,
  puzzleOpacity: number,
): void {
  const clamped = Math.max(0, Math.min(1, puzzleOpacity));
  built.group.userData.puzzleOpacity = clamped;

  built.group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const isSticker = obj.userData.stickerIndex !== undefined;
    const baseOpacity =
      typeof obj.userData.baseOpacity === 'number' ? obj.userData.baseOpacity : 1;
    const effectiveOpacity = Math.max(0, Math.min(1, baseOpacity * clamped));
    const isHidden = effectiveOpacity <= 0.005;
    const isTransparent = effectiveOpacity < 0.999;

    obj.castShadow = effectiveOpacity > 0.35;
    obj.renderOrder = isSticker ? 1 : 0;

    const syncMat = (m: THREE.Material) => {
      const mat = m as THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | THREE.MeshBasicMaterial;
      if (mat.transparent !== isTransparent || mat.colorWrite !== !isHidden) {
        mat.transparent = isTransparent;
        mat.colorWrite = !isHidden;
        mat.needsUpdate = true;
      }
      mat.opacity = isHidden ? 0 : effectiveOpacity;
      mat.depthWrite = !isTransparent;
    };

    const currentMat = obj.material as THREE.Material;
    syncMat(currentMat);
    const litPair = currentMat.userData?.litPair as THREE.Material | undefined;
    const flatPair = currentMat.userData?.flatPair as THREE.Material | undefined;
    const storedLit = obj.userData.litMaterial as THREE.Material | undefined;
    if (litPair && litPair !== currentMat) syncMat(litPair);
    if (flatPair && flatPair !== currentMat) syncMat(flatPair);
    if (storedLit && storedLit !== currentMat && storedLit !== litPair) syncMat(storedLit);
  });
}

export function applyLightingModeToBuiltPuzzle(
  built: BuiltPuzzle,
  lightingEnabled: boolean,
): void {
  const flatCache =
    (built.group.userData.flatMatCache as Map<THREE.Material, THREE.MeshBasicMaterial>) ??
    new Map<THREE.Material, THREE.MeshBasicMaterial>();
  built.group.userData.flatMatCache = flatCache;

  built.group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const currentMat = obj.material as THREE.Material;
    const litMat =
      (obj.userData.litMaterial as THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial) ??
      (currentMat as THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial);
    if (!obj.userData.litMaterial) {
      obj.userData.litMaterial = litMat;
    }

    if (lightingEnabled) {
      if (obj.material !== litMat) {
        obj.material = litMat;
      }
      if (obj.userData.stickerIndex !== undefined && litMat.emissive) {
        litMat.emissive.setHex(0x000000);
      }
      return;
    }

    let flatMat = flatCache.get(litMat);
    if (!flatMat) {
      flatMat = new THREE.MeshBasicMaterial({
        color: litMat.color.clone(),
        map: litMat.map ?? null,
        transparent: litMat.transparent,
        opacity: litMat.opacity,
        depthWrite: litMat.depthWrite,
        colorWrite: litMat.colorWrite,
        toneMapped: false,
      });
      flatMat.userData.litPair = litMat;
      litMat.userData.flatPair = flatMat;
      flatCache.set(litMat, flatMat);
    }
    if (obj.material !== flatMat) {
      obj.material = flatMat;
    }
  });

  const savedOpacity =
    typeof built.group.userData.puzzleOpacity === 'number'
      ? built.group.userData.puzzleOpacity
      : 1;
  applyPuzzleOpacityToBuiltPuzzle(built, savedOpacity);
}

function makeBasisMatrix(right: THREE.Vector3, up: THREE.Vector3, normal: THREE.Vector3): THREE.Matrix4 {
  return new THREE.Matrix4().makeBasis(right, up, normal);
}

function buildCuboid(
  nx: number,
  ny: number,
  nz: number,
  stickers: StickerState[],
  geometriesToDispose: THREE.BufferGeometry[],
  materialsToDispose: THREE.Material[],
  withArrowUV = false,
): {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
} {
  const group = new THREE.Group();
  const stickerMeshes: THREE.Mesh[] = [];
  const stickerMeta: StickerGeoMeta[] = [];
  const movablePieces: MovablePiece[] = [];

  const maxDim = Math.max(nx, ny, nz);
  const pitch = 2.4 / maxDim;
  const totalW = nx * pitch;
  const totalH = ny * pitch;
  const totalD = nz * pitch;

  const cubieSize = pitch * 0.962;
  const cubieRadius = pitch * 0.115;

  const boxSegs = maxDim >= 5 ? 3 : 4;
  const cubieGeo = new RoundedBoxGeometry(cubieSize, cubieSize, cubieSize, boxSegs, cubieRadius);
  geometriesToDispose.push(cubieGeo);

  const bodyMat = createBodyMaterial();
  const coreMat = createCoreMaterial();
  materialsToDispose.push(bodyMat, coreMat);

  // Recessed rotationally symmetric inner core so turning slices never expose protruding box corners
  const isCube = nx === ny && ny === nz;
  const coreGeo = isCube
    ? new THREE.SphereGeometry(totalW * 0.35, 32, 24)
    : new THREE.SphereGeometry(1, 32, 24);
  geometriesToDispose.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  if (!isCube) {
    coreMesh.scale.set(totalW * 0.34, totalH * 0.34, totalD * 0.34);
  }
  group.add(coreMesh);

  const halfX = (nx - 1) / 2;
  const halfY = (ny - 1) / 2;
  const halfZ = (nz - 1) / 2;
  for (let x = 0; x < nx; x++) {
    for (let y = 0; y < ny; y++) {
      for (let z = 0; z < nz; z++) {
        if (x === 0 || x === nx - 1 || y === 0 || y === ny - 1 || z === 0 || z === nz - 1) {
          const p = new THREE.Vector3((x - halfX) * pitch, (y - halfY) * pitch, (z - halfZ) * pitch);
          const cubieMesh = new THREE.Mesh(cubieGeo, bodyMat);
          cubieMesh.position.copy(p);
          cubieMesh.castShadow = maxDim <= 5;
          cubieMesh.receiveShadow = true;
          group.add(cubieMesh);
          movablePieces.push({
            mesh: cubieMesh,
            center: p.clone(),
            homePosition: p.clone(),
            homeQuaternion: cubieMesh.quaternion.clone(),
          });
        }
      }
    }
  }

  const tileSize = pitch * 0.77;
  const tileRadius = pitch * 0.105;
  const tileShape = createRoundedSquareShape(tileSize, tileRadius);
  const tileDepth = pitch * 0.009;
  const bevelT = pitch * 0.005;
  const bevelS = pitch * 0.006;

  const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
    depth: tileDepth,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: bevelS,
    bevelSegments: maxDim >= 5 ? 3 : 4,
    curveSegments: maxDim >= 5 ? 6 : 8,
  });
  if (withArrowUV) {
    normalizeTileTopUVs(tileGeo, tileSize);
  }
  geometriesToDispose.push(tileGeo);

  const faceDimensions: Record<string, { cols: number; rows: number; depthSpan: number }> = {
    U: { cols: nx, rows: nz, depthSpan: totalH / 2 },
    D: { cols: nx, rows: nz, depthSpan: totalH / 2 },
    F: { cols: nx, rows: ny, depthSpan: totalD / 2 },
    B: { cols: nx, rows: ny, depthSpan: totalD / 2 },
    R: { cols: nz, rows: ny, depthSpan: totalW / 2 },
    L: { cols: nz, rows: ny, depthSpan: totalW / 2 },
  };

  const insetOffset = pitch * 0.02;
  let stickerIdx = 0;

  for (const frame of CUBE_FACE_FRAMES) {
    const dim = faceDimensions[frame.id];
    const basis = makeBasisMatrix(frame.right, frame.up, frame.normal);
    const faceQuat = new THREE.Quaternion().setFromRotationMatrix(basis);
    const halfCols = (dim.cols - 1) / 2;
    const halfRows = (dim.rows - 1) / 2;

    for (let row = 0; row < dim.rows; row++) {
      for (let col = 0; col < dim.cols; col++) {
        const u = (col - halfCols) * pitch;
        const v = (halfRows - row) * pitch;

        const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
        const mat = createStickerMaterial(st);
        materialsToDispose.push(mat);

        const mesh = new THREE.Mesh(tileGeo, mat);
        mesh.position
          .copy(frame.normal)
          .multiplyScalar(dim.depthSpan - insetOffset)
          .addScaledVector(frame.right, u)
          .addScaledVector(frame.up, v);
        mesh.quaternion.copy(faceQuat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = { stickerIndex: stickerIdx, faceId: frame.id };
        applyStickerStateToMesh(mesh, st);

        const meta: StickerGeoMeta = {
          index: stickerIdx,
          faceId: frame.id,
          center: mesh.position.clone(),
          normal: frame.normal.clone(),
          right: frame.right.clone(),
          up: frame.up.clone(),
        };
        stickerMeta.push(meta);
        movablePieces.push({
          mesh,
          center: meta.center.clone(),
          homePosition: mesh.position.clone(),
          homeQuaternion: mesh.quaternion.clone(),
        });

        group.add(mesh);
        stickerMeshes.push(mesh);
        stickerIdx++;
      }
    }
  }

  return { group, stickerMeshes, stickerMeta, movablePieces };
}

function averageVec2(pts: THREE.Vector2[]): THREE.Vector2 {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  return new THREE.Vector2(cx, cy);
}

function computePolygonAreaCentroid2D(pts: THREE.Vector2[]): THREE.Vector2 {
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const cross = a.x * b.y - b.x * a.y;
    area2 += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area2) < 1e-8) return averageVec2(pts);
  return new THREE.Vector2(cx / (3 * area2), cy / (3 * area2));
}

/**
 * Build a solid flat-shaded BufferGeometry from convex polygon faces,
 * guaranteeing consistent outward triangle winding relative to `interiorPoint`.
 */
function buildFacetedSolidGeometry(
  interiorPoint: THREE.Vector3,
  faces: THREE.Vector3[][],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const norm = new THREE.Vector3();
  const toFace = new THREE.Vector3();

  for (const poly of faces) {
    if (poly.length < 3) continue;
    const v0 = poly[0];
    for (let i = 1; i < poly.length - 1; i++) {
      let a = v0;
      let b = poly[i];
      let c = poly[i + 1];
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      norm.crossVectors(ab, ac);
      toFace.subVectors(a, interiorPoint);
      if (norm.dot(toFace) < 0) {
        const tmp = b;
        b = c;
        c = tmp;
      }
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sutherland-Hodgman 2D convex polygon clip keeping `nx*x + ny*y + d >= 0`.
 */
function clipPolygonHalfPlane2D(
  poly: THREE.Vector2[],
  nx: number,
  ny: number,
  d: number,
): THREE.Vector2[] {
  if (poly.length === 0) return [];
  const evalFn = (p: THREE.Vector2) => nx * p.x + ny * p.y + d;
  const out: THREE.Vector2[] = [];

  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const nxt = poly[(i + 1) % poly.length];
    const dc = evalFn(cur);
    const dn = evalFn(nxt);
    const inCur = dc >= -1e-6;
    const inNxt = dn >= -1e-6;

    if (inCur && inNxt) {
      out.push(nxt.clone());
    } else if (inCur && !inNxt) {
      const t = dc / (dc - dn);
      out.push(new THREE.Vector2(cur.x + t * (nxt.x - cur.x), cur.y + t * (nxt.y - cur.y)));
    } else if (!inCur && inNxt) {
      const t = dc / (dc - dn);
      out.push(new THREE.Vector2(cur.x + t * (nxt.x - cur.x), cur.y + t * (nxt.y - cur.y)));
      out.push(nxt.clone());
    }
  }
  return out;
}

interface HalfSpacePlane {
  n: THREE.Vector3;
  d: number; // keeps n . p <= d
}

function clipPolygon3DByPlane(
  poly: THREE.Vector3[],
  plane: HalfSpacePlane,
): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const eps = 1e-6;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = plane.n.dot(a) - plane.d;
    const db = plane.n.dot(b) - plane.d;
    const inA = da <= eps;
    const inB = db <= eps;
    if (inA && inB) {
      out.push(b.clone());
    } else if (inA && !inB) {
      const t = da / (da - db);
      out.push(a.clone().lerp(b, t));
    } else if (!inA && inB) {
      const t = da / (da - db);
      out.push(a.clone().lerp(b, t));
      out.push(b.clone());
    }
  }
  const clean: THREE.Vector3[] = [];
  for (const p of out) {
    if (clean.length === 0 || p.distanceTo(clean[clean.length - 1]) > 1e-5) {
      clean.push(p);
    }
  }
  if (clean.length > 1 && clean[0].distanceTo(clean[clean.length - 1]) <= 1e-5) {
    clean.pop();
  }
  return clean;
}

function buildConvexFacesFromPlanes(planes: HalfSpacePlane[]): THREE.Vector3[][] | null {
  const faces: THREE.Vector3[][] = [];
  const extent = 8;
  for (let i = 0; i < planes.length; i++) {
    const p = planes[i];
    const n = p.n;
    const ref =
      Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(ref, n).normalize();
    const v = new THREE.Vector3().crossVectors(n, u).normalize();
    const origin = n.clone().multiplyScalar(p.d);
    let poly = [
      origin.clone().addScaledVector(u, -extent).addScaledVector(v, -extent),
      origin.clone().addScaledVector(u, extent).addScaledVector(v, -extent),
      origin.clone().addScaledVector(u, extent).addScaledVector(v, extent),
      origin.clone().addScaledVector(u, -extent).addScaledVector(v, extent),
    ];
    for (let j = 0; j < planes.length; j++) {
      if (i === j) continue;
      poly = clipPolygon3DByPlane(poly, planes[j]);
      if (poly.length < 3) break;
    }
    if (poly.length >= 3) faces.push(poly);
  }
  return faces.length >= 4 ? faces : null;
}

function computeConvexCentroid(faces: THREE.Vector3[][]): THREE.Vector3 {
  const verts: THREE.Vector3[] = [];
  for (const f of faces) {
    for (const p of f) {
      if (!verts.some((q) => q.distanceToSquared(p) < 1e-8)) verts.push(p);
    }
  }
  const c = new THREE.Vector3();
  for (const p of verts) c.add(p);
  return c.divideScalar(Math.max(1, verts.length));
}

function buildSkewb(
  stickers: StickerState[],
  geometriesToDispose: THREE.BufferGeometry[],
  materialsToDispose: THREE.Material[],
): {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
} {
  const group = new THREE.Group();
  const stickerMeshes: THREE.Mesh[] = [];
  const stickerMeta: StickerGeoMeta[] = [];
  const movablePieces: MovablePiece[] = [];

  const size = 2.36;
  const half = size / 2;

  const bodyMat = createBodyMaterial();
  const coreMat = createCoreMaterial();
  materialsToDispose.push(bodyMat, coreMat);

  // Spherical inner core seals deep seam gaps during 60° mid-turns
  const coreGeo = new THREE.SphereGeometry(half * 0.64, 24, 18);
  geometriesToDispose.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  // 14 solid chunks: 6 centers + 8 corners, each housed in a Group pivoted at origin
  const centerGroups = new Map<string, { grp: THREE.Group; center: THREE.Vector3 }>();
  const cornerGroups = new Map<string, { grp: THREE.Group; center: THREE.Vector3 }>();

  const chunkRadius = half * 0.985;
  const seam = 0.022; // gap half-width along cut planes
  const bevelPull = 0.038; // subtle chamfer bevel on outer face perimeter
  const innerTaper = 0.36; // truncate sharp inner tips inside core radius

  // 6 Solid Center Chunks (inverted chamfered pyramids)
  for (const frame of CUBE_FACE_FRAMES) {
    const grp = new THREE.Group();
    const hOut = chunkRadius - bevelPull;
    const hCollar = chunkRadius;
    const rOuter = hCollar - seam * Math.SQRT2;
    const rTop = Math.max(0.1, rOuter - bevelPull);
    const rApex = innerTaper * half;

    const to3D = (u: number, v: number, depth: number) =>
      frame.normal
        .clone()
        .multiplyScalar(depth)
        .addScaledVector(frame.right, u)
        .addScaledVector(frame.up, v);

    const topPts = [
      to3D(0, rTop, hCollar),
      to3D(-rTop, 0, hCollar),
      to3D(0, -rTop, hCollar),
      to3D(rTop, 0, hCollar),
    ];
    const collarPts = [
      to3D(0, rOuter, hOut),
      to3D(-rOuter, 0, hOut),
      to3D(0, -rOuter, hOut),
      to3D(rOuter, 0, hOut),
    ];
    const innerPts = [
      to3D(0, rApex * 0.45, rApex),
      to3D(-rApex * 0.45, 0, rApex),
      to3D(0, -rApex * 0.45, rApex),
      to3D(rApex * 0.45, 0, rApex),
    ];

    const faces3D: THREE.Vector3[][] = [topPts, innerPts.slice().reverse()];
    for (let i = 0; i < 4; i++) {
      const nxt = (i + 1) % 4;
      faces3D.push([topPts[i], collarPts[i], collarPts[nxt], topPts[nxt]]);
      faces3D.push([collarPts[i], innerPts[i], innerPts[nxt], collarPts[nxt]]);
    }

    const solidGeo = buildFacetedSolidGeometry(
      frame.normal.clone().multiplyScalar(half * 0.68),
      faces3D,
    );
    geometriesToDispose.push(solidGeo);
    const solidMesh = new THREE.Mesh(solidGeo, bodyMat);
    solidMesh.castShadow = true;
    solidMesh.receiveShadow = true;
    grp.add(solidMesh);

    const pieceCenter = frame.normal.clone().multiplyScalar(half * 0.85);
    group.add(grp);
    centerGroups.set(frame.id, { grp, center: pieceCenter });
    movablePieces.push({
      mesh: grp,
      center: pieceCenter.clone(),
      homePosition: new THREE.Vector3(0, 0, 0),
      homeQuaternion: new THREE.Quaternion(),
    });
  }

  // 8 Solid Corner Chunks (chamfered tri-rectangular tetrahedra)
  for (const sx of [-1, 1] as const) {
    for (const sy of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        const key = `${sx},${sy},${sz}`;
        const grp = new THREE.Group();
        const h = chunkRadius;
        const cPull = seam * Math.SQRT2;
        const e = h - cPull;
        const tipChamfer = bevelPull * 0.9;

        // 3 chamfered vertices lying strictly on the 3 outer cube edges around (sx*h, sy*h, sz*h)
        const eX = new THREE.Vector3(sx * (h - tipChamfer), sy * h, sz * h);
        const eY = new THREE.Vector3(sx * h, sy * (h - tipChamfer), sz * h);
        const eZ = new THREE.Vector3(sx * h, sy * h, sz * (h - tipChamfer));

        // 3 midpoint vertices along diamond edges
        const mXY = new THREE.Vector3(sx * e, sy * e, sz * seam);
        const mXZ = new THREE.Vector3(sx * e, sy * seam, sz * e);
        const mYZ = new THREE.Vector3(sx * seam, sy * e, sz * e);

        const inApex = new THREE.Vector3(
          sx * innerTaper * half,
          sy * innerTaper * half,
          sz * innerTaper * half,
        );

        const cornerFaces: THREE.Vector3[][] = [
          [eX, eY, eZ],
          [eY, eZ, mXY, mXZ],
          [eZ, eX, mYZ, mXY],
          [eX, eY, mXZ, mYZ],
          [mXY, mXZ, inApex],
          [mYZ, mXY, inApex],
          [mXZ, mYZ, inApex],
        ];

        const interior = new THREE.Vector3(sx * half * 0.65, sy * half * 0.65, sz * half * 0.65);
        const solidGeo = buildFacetedSolidGeometry(interior, cornerFaces);
        geometriesToDispose.push(solidGeo);
        const solidMesh = new THREE.Mesh(solidGeo, bodyMat);
        solidMesh.castShadow = true;
        solidMesh.receiveShadow = true;
        grp.add(solidMesh);

        group.add(grp);
        cornerGroups.set(key, { grp, center: interior });
        movablePieces.push({
          mesh: grp,
          center: interior.clone(),
          homePosition: new THREE.Vector3(0, 0, 0),
          homeQuaternion: new THREE.Quaternion(),
        });
      }
    }
  }

  // Attach Skewb sticker tiles onto their corresponding solid chunk Group
  const tileOffset = chunkRadius + 0.002;
  let stickerIdx = 0;

  for (const frame of CUBE_FACE_FRAMES) {
    const polys = getSkewb5Regions2D(half - 0.07);
    const basis = makeBasisMatrix(frame.right, frame.up, frame.normal);
    const faceQuat = new THREE.Quaternion().setFromRotationMatrix(basis);

    for (let regionIdx = 0; regionIdx < polys.length; regionIdx++) {
      const poly = polys[regionIdx];
      const c2 = averageVec2(poly);
      const stickerCenter = frame.normal
        .clone()
        .multiplyScalar(tileOffset)
        .addScaledVector(frame.right, c2.x)
        .addScaledVector(frame.up, c2.y);

      const tileVerts = insetPolygon(poly, 0.06);
      const tileShape = createRoundedPolygonShape(tileVerts, 0.055);
      const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
        depth: 0.008,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.006,
        bevelSegments: 4,
        curveSegments: 8,
      });
      geometriesToDispose.push(tileGeo);

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeo, mat);
      mesh.position.copy(frame.normal).multiplyScalar(chunkRadius - 0.001);
      mesh.quaternion.copy(faceQuat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { stickerIndex: stickerIdx, faceId: frame.id };
      applyStickerStateToMesh(mesh, st);

      stickerMeta.push({
        index: stickerIdx,
        faceId: frame.id,
        center: stickerCenter.clone(),
        normal: frame.normal.clone(),
        right: frame.right.clone(),
        up: frame.up.clone(),
      });

      // Region 2 is the center diamond; others belong to corner chunks
      if (regionIdx === 2) {
        const owner = centerGroups.get(frame.id)!;
        owner.grp.add(mesh);
      } else {
        const sx = stickerCenter.x >= 0 ? 1 : -1;
        const sy = stickerCenter.y >= 0 ? 1 : -1;
        const sz = stickerCenter.z >= 0 ? 1 : -1;
        const owner = cornerGroups.get(`${sx},${sy},${sz}`)!;
        owner.grp.add(mesh);
      }

      stickerMeshes.push(mesh);
      stickerIdx++;
    }
  }

  return { group, stickerMeshes, stickerMeta, movablePieces };
}

function buildDinoCube(
  stickers: StickerState[],
  geometriesToDispose: THREE.BufferGeometry[],
  materialsToDispose: THREE.Material[],
): {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
} {
  const group = new THREE.Group();
  const stickerMeshes: THREE.Mesh[] = [];
  const stickerMeta: StickerGeoMeta[] = [];
  const movablePieces: MovablePiece[] = [];

  const size = 2.36;
  const half = size / 2;
  const bodyMat = createBodyMaterial();
  const coreMat = createCoreMaterial();
  materialsToDispose.push(bodyMat, coreMat);

  // Spherical core seals internal seams during 120° corner turns
  const coreGeo = new THREE.SphereGeometry(half * 0.68, 24, 18);
  geometriesToDispose.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  const edgeGroups = new Map<string, THREE.Group>();
  const h = half * 0.985;
  const seam = 0.022;
  const bevelPull = 0.036;
  const uEdge = h - bevelPull;
  const xSpan = Math.max(0.08, uEdge - seam * Math.SQRT2);
  const sOff = seam * Math.SQRT2;
  const rCore = half * 0.36;

  // Build 12 solid beveled edge chunks
  for (const ix of [-1, 0, 1] as const) {
    for (const iy of [-1, 0, 1] as const) {
      for (const iz of [-1, 0, 1] as const) {
        if (Math.abs(ix) + Math.abs(iy) + Math.abs(iz) !== 2) continue;
        const axes: THREE.Vector3[] = [];
        if (ix !== 0) axes.push(new THREE.Vector3(ix, 0, 0));
        if (iy !== 0) axes.push(new THREE.Vector3(0, iy, 0));
        if (iz !== 0) axes.push(new THREE.Vector3(0, 0, iz));
        const fA = axes[0];
        const fB = axes[1];
        const span = new THREE.Vector3().crossVectors(fA, fB).normalize();

        const aTip = fA.clone().multiplyScalar(h).addScaledVector(fB, sOff);
        const aL = fA
          .clone()
          .multiplyScalar(h)
          .addScaledVector(fB, uEdge)
          .addScaledVector(span, -xSpan);
        const aR = fA
          .clone()
          .multiplyScalar(h)
          .addScaledVector(fB, uEdge)
          .addScaledVector(span, xSpan);

        const bTip = fB.clone().multiplyScalar(h).addScaledVector(fA, sOff);
        const bL = fB
          .clone()
          .multiplyScalar(h)
          .addScaledVector(fA, uEdge)
          .addScaledVector(span, -xSpan);
        const bR = fB
          .clone()
          .multiplyScalar(h)
          .addScaledVector(fA, uEdge)
          .addScaledVector(span, xSpan);

        const inMid = fA.clone().add(fB).multiplyScalar(rCore);
        const interior = fA.clone().add(fB).multiplyScalar(half * 0.62);

        const chunkFaces: THREE.Vector3[][] = [
          [aTip, aL, aR],
          [aL, bL, bR, aR],
          [bTip, bR, bL],
          [aTip, aL, inMid],
          [aL, bL, inMid],
          [bL, bTip, inMid],
          [aTip, inMid, aR],
          [aR, inMid, bR],
          [bR, inMid, bTip],
          [aTip, bTip, inMid],
        ];

        const solidGeo = buildFacetedSolidGeometry(interior, chunkFaces);
        geometriesToDispose.push(solidGeo);
        const solidMesh = new THREE.Mesh(solidGeo, bodyMat);
        solidMesh.castShadow = true;
        solidMesh.receiveShadow = true;

        const grp = new THREE.Group();
        grp.add(solidMesh);
        group.add(grp);
        edgeGroups.set(`${ix},${iy},${iz}`, grp);
        movablePieces.push({
          mesh: grp,
          center: interior.clone(),
          homePosition: new THREE.Vector3(0, 0, 0),
          homeQuaternion: new THREE.Quaternion(),
        });
      }
    }
  }

  // Attach 24 triangular beveled sticker tiles onto their edge chunks
  const tileOffset = h + 0.002;
  const dirTable: [number, number][] = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ];
  let stickerIdx = 0;

  for (const frame of CUBE_FACE_FRAMES) {
    const polys = getDino4Regions2D(half - 0.068);
    const basis = makeBasisMatrix(frame.right, frame.up, frame.normal);
    const faceQuat = new THREE.Quaternion().setFromRotationMatrix(basis);

    for (let regionIdx = 0; regionIdx < polys.length; regionIdx++) {
      const poly = polys[regionIdx];
      const c2 = averageVec2(poly);
      const stickerCenter = frame.normal
        .clone()
        .multiplyScalar(tileOffset)
        .addScaledVector(frame.right, c2.x)
        .addScaledVector(frame.up, c2.y);

      const tileVerts = insetPolygon(poly, 0.055);
      const tileShape = createRoundedPolygonShape(tileVerts, 0.045);
      const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
        depth: 0.008,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.006,
        bevelSegments: 4,
        curveSegments: 8,
      });
      geometriesToDispose.push(tileGeo);

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeo, mat);
      mesh.position.copy(frame.normal).multiplyScalar(h - 0.001);
      mesh.quaternion.copy(faceQuat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { stickerIndex: stickerIdx, faceId: frame.id };
      applyStickerStateToMesh(mesh, st);

      stickerMeta.push({
        index: stickerIdx,
        faceId: frame.id,
        center: stickerCenter.clone(),
        normal: frame.normal.clone(),
        right: frame.right.clone(),
        up: frame.up.clone(),
      });

      const [dx, dy] = dirTable[regionIdx];
      const edgeVec = frame.normal
        .clone()
        .addScaledVector(frame.right, dx)
        .addScaledVector(frame.up, dy);
      const key = `${Math.round(edgeVec.x)},${Math.round(edgeVec.y)},${Math.round(edgeVec.z)}`;
      const owner = edgeGroups.get(key);
      if (owner) {
        owner.add(mesh);
      } else {
        group.add(mesh);
      }

      stickerMeshes.push(mesh);
      stickerIdx++;
    }
  }

  return { group, stickerMeshes, stickerMeta, movablePieces };
}

function buildFisherCube(
  stickers: StickerState[],
  geometriesToDispose: THREE.BufferGeometry[],
  materialsToDispose: THREE.Material[],
  initialPoses?: FisherPiecePose[],
): {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
  fisherPieceGroups: FisherPieceGroupRef[];
} {
  const group = new THREE.Group();
  const stickerMeshes: THREE.Mesh[] = [];
  const stickerMeta: StickerGeoMeta[] = [];
  const movablePieces: MovablePiece[] = [];
  const fisherPieceGroups: FisherPieceGroupRef[] = [];

  const size = 2.36;
  const half = size / 2;
  const cCut = 0.56 * half; // Diagonal cut offset in (x+z) and (-x+z)
  const yCut = half / 3;

  const bodyMat = createBodyMaterial();
  const coreMat = createCoreMaterial();
  materialsToDispose.push(bodyMat, coreMat);

  // Spherical core seals center during 90° diagonal shapeshift turns
  const coreGeo = new THREE.SphereGeometry(half * 0.68, 24, 18);
  geometriesToDispose.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  const pieceMap = new Map<string, FisherPieceGroupRef>();
  const outerBound = half * 0.985;
  const seamGapXZ = 0.028; // gap along diagonal cut planes
  const seamGapY = 0.018;  // gap along horizontal Y cuts
  const bevelT = 0.022;
  const bevelS = 0.018;

  const baseSquareUV: THREE.Vector2[] = [
    new THREE.Vector2(-outerBound, -outerBound),
    new THREE.Vector2(outerBound, -outerBound),
    new THREE.Vector2(outerBound, outerBound),
    new THREE.Vector2(-outerBound, outerBound),
  ];

  // Build all 26 solid extruded Fisher pieces in (a, y, b) lattice
  let poseIdx = 0;
  for (const a of [-1, 0, 1] as const) {
    for (const y of [-1, 0, 1] as const) {
      for (const b of [-1, 0, 1] as const) {
        if (a === 0 && y === 0 && b === 0) continue;

        // Recall u = x, v = -z -> x + z = u - v, -x + z = -u - v
        let poly = baseSquareUV.map((pt) => pt.clone());
        if (a === -1) {
          // u - v <= -cCut - gap => -(u - v) - cCut - gap >= 0
          poly = clipPolygonHalfPlane2D(poly, -1, 1, -cCut - seamGapXZ);
        } else if (a === 0) {
          poly = clipPolygonHalfPlane2D(poly, 1, -1, cCut - seamGapXZ);
          poly = clipPolygonHalfPlane2D(poly, -1, 1, cCut - seamGapXZ);
        } else {
          // u - v >= cCut + gap
          poly = clipPolygonHalfPlane2D(poly, 1, -1, -cCut - seamGapXZ);
        }

        if (b === -1) {
          // -u - v <= -cCut - gap => u + v - cCut - gap >= 0
          poly = clipPolygonHalfPlane2D(poly, 1, 1, -cCut - seamGapXZ);
        } else if (b === 0) {
          poly = clipPolygonHalfPlane2D(poly, -1, -1, cCut - seamGapXZ);
          poly = clipPolygonHalfPlane2D(poly, 1, 1, cCut - seamGapXZ);
        } else {
          // -u - v >= cCut + gap
          poly = clipPolygonHalfPlane2D(poly, -1, -1, -cCut - seamGapXZ);
        }

        if (poly.length < 3) continue;

        const yMin = y === -1 ? -outerBound : y === 0 ? -yCut + seamGapY : yCut + seamGapY;
        const yMax = y === 1 ? outerBound : y === 0 ? yCut - seamGapY : -yCut - seamGapY;
        const height = Math.max(0.08, yMax - yMin - 2 * bevelT);

        // Shrink inward slightly by bevelS so final beveled chunk fits inside [yMin, yMax] & footprint
        const chunkShapeVerts = insetPolygon(poly, bevelS);
        const chunkShape = createRoundedPolygonShape(chunkShapeVerts, 0.038);
        const chunkGeo = new THREE.ExtrudeGeometry(chunkShape, {
          depth: height,
          bevelEnabled: true,
          bevelThickness: bevelT,
          bevelSize: bevelS,
          bevelSegments: 3,
          curveSegments: 6,
        });
        chunkGeo.rotateX(-Math.PI / 2);
        geometriesToDispose.push(chunkGeo);

        const chunkMesh = new THREE.Mesh(chunkGeo, bodyMat);
        chunkMesh.position.y = yMin + bevelT;
        chunkMesh.castShadow = true;
        chunkMesh.receiveShadow = true;

        const pGrp = new THREE.Group();
        pGrp.add(chunkMesh);

        const pose = initialPoses?.[poseIdx];
        if (pose) {
          pGrp.quaternion.set(pose.quat[0], pose.quat[1], pose.quat[2], pose.quat[3]);
        }

        group.add(pGrp);
        const ref: FisherPieceGroupRef = {
          group: pGrp,
          initA: a,
          initY: y,
          initB: b,
        };
        pieceMap.set(`${a},${y},${b}`, ref);
        fisherPieceGroups.push(ref);
        poseIdx++;
      }
    }
  }

  // Classify each of the 54 stickers into its solved (a, y, b) piece group
  const tileOffset = outerBound + 0.004;
  const polyHalf = half - 0.068;
  let stickerIdx = 0;

  const classifyVal = (val: number, threshold: number): -1 | 0 | 1 => {
    if (val < -threshold) return -1;
    if (val > threshold) return 1;
    return 0;
  };

  for (const frame of CUBE_FACE_FRAMES) {
    const polys =
      frame.id === 'U' || frame.id === 'D'
        ? getFisherTop9Regions2D(polyHalf)
        : getFisherSide9Regions2D(polyHalf);
    const basis = makeBasisMatrix(frame.right, frame.up, frame.normal);
    const faceQuat = new THREE.Quaternion().setFromRotationMatrix(basis);

    for (const poly of polys) {
      const c2 = averageVec2(poly);
      const stickerCenter = frame.normal
        .clone()
        .multiplyScalar(tileOffset)
        .addScaledVector(frame.right, c2.x)
        .addScaledVector(frame.up, c2.y);

      const tileVerts = insetPolygon(poly, 0.052);
      const tileShape = createRoundedPolygonShape(tileVerts, 0.048);
      const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
        depth: 0.008,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.006,
        bevelSegments: 4,
        curveSegments: 8,
      });
      geometriesToDispose.push(tileGeo);

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeo, mat);
      mesh.position.copy(frame.normal).multiplyScalar(outerBound - 0.001);
      mesh.quaternion.copy(faceQuat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { stickerIndex: stickerIdx, faceId: frame.id };
      applyStickerStateToMesh(mesh, st);

      const pCoord = (stickerCenter.x + stickerCenter.z) / Math.SQRT2;
      const qCoord = (-stickerCenter.x + stickerCenter.z) / Math.SQRT2;
      const thresholdXZ = (0.56 * polyHalf) / Math.SQRT2;
      const la = classifyVal(pCoord, thresholdXZ);
      const ly = classifyVal(stickerCenter.y, yCut);
      const lb = classifyVal(qCoord, thresholdXZ);

      const owner = pieceMap.get(`${la},${ly},${lb}`);
      if (owner) {
        owner.group.add(mesh);
      } else {
        group.add(mesh);
      }

      stickerMeta.push({
        index: stickerIdx,
        faceId: frame.id,
        center: stickerCenter.clone(),
        normal: frame.normal.clone(),
        right: frame.right.clone(),
        up: frame.up.clone(),
      });

      stickerMeshes.push(mesh);
      stickerIdx++;
    }
  }

  return { group, stickerMeshes, stickerMeta, movablePieces, fisherPieceGroups };
}

const IVY_DIAG_MAPS: Record<IvyParity, Record<string, 'BL-TR' | 'TL-BR'>> = {
  // Parity 0: active tetrahedral corners are {UFL, UBR, DFR, DBL} (xyz = -1)
  0: {
    U: 'TL-BR',
    R: 'TL-BR',
    F: 'BL-TR',
    D: 'TL-BR',
    L: 'TL-BR',
    B: 'BL-TR',
  },
  // Parity 1 (after any 90° whole-cube rotation): active corners are {UFR, UBL, DFL, DBR} (xyz = +1)
  1: {
    U: 'BL-TR',
    R: 'BL-TR',
    F: 'TL-BR',
    D: 'BL-TR',
    L: 'BL-TR',
    B: 'TL-BR',
  },
};

export function applyIvyParityToBuilt(
  built: BuiltPuzzle,
  parity: IvyParity,
  stickers: StickerState[],
  puzzleOpacity = 1,
): void {
  const variants = built.ivyParityVariants;
  if (!variants) return;
  const active = variants[parity];
  const inactive = variants[parity === 0 ? 1 : 0];

  active.group.visible = true;
  inactive.group.visible = false;

  built.stickerMeshes = active.stickerMeshes;
  built.stickerMeta = active.stickerMeta;
  built.movablePieces = active.movablePieces;

  for (let i = 0; i < active.stickerMeshes.length; i++) {
    const st = stickers[i];
    if (st) {
      applyStickerStateToMesh(active.stickerMeshes[i], st, puzzleOpacity);
    }
  }
}

function buildIvyCube(
  stickers: StickerState[],
  geometriesToDispose: THREE.BufferGeometry[],
  materialsToDispose: THREE.Material[],
  initialParity: IvyParity = 0,
): {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
  ivyParityVariants: [IvyParityVariant, IvyParityVariant];
} {
  const group = new THREE.Group();

  const size = 2.36;
  const half = size / 2;
  const bodySize = size * 0.985;

  const bodyMat = createBodyMaterial();
  const coreMat = createCoreMaterial();
  materialsToDispose.push(bodyMat, coreMat);

  // Spherical inner core seals deep seam gaps during 120° corner turns without frozen cube corners
  const coreGeo = new THREE.SphereGeometry(half * 0.84, 28, 20);
  geometriesToDispose.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  const margin = 0.14;
  const gap = 0.11;
  const depth = 0.01;
  const bevelT = 0.005;
  const bevelS = 0.008;

  // Deep solid sculpted slabs so every corner wing and leaf carries its own full body during turns
  const shellMargin = 0.075;
  const shellGap = 0.045;
  const shellDepth = 0.34;

  const buildFaceShapes = (diag: 'BL-TR' | 'TL-BR') => {
    const shapes = createIvyFaceShapes(size, gap, margin, diag);
    const ordered = [shapes.wingA, shapes.leaf, shapes.wingB];
    const centroids2D = ordered.map((s) => computePolygonAreaCentroid2D(s.getPoints(24)));
    const tileGeos = ordered.map((s) => {
      const g = new THREE.ExtrudeGeometry(s, {
        depth,
        bevelEnabled: true,
        bevelThickness: bevelT,
        bevelSize: bevelS,
        bevelSegments: 4,
        curveSegments: 10,
      });
      geometriesToDispose.push(g);
      return g;
    });

    const shellShapes = createIvyFaceShapes(size, shellGap, shellMargin, diag);
    const shellOrdered = [shellShapes.wingA, shellShapes.leaf, shellShapes.wingB];
    const shellGeos = shellOrdered.map((s) => {
      const g = new THREE.ExtrudeGeometry(s, {
        depth: shellDepth,
        bevelEnabled: true,
        bevelThickness: 0.028,
        bevelSize: 0.022,
        bevelSegments: 3,
        curveSegments: 10,
      });
      geometriesToDispose.push(g);
      return g;
    });

    return { tileGeos, shellGeos, centroids2D };
  };

  const cache = {
    'BL-TR': buildFaceShapes('BL-TR'),
    'TL-BR': buildFaceShapes('TL-BR'),
  };

  const shellOffset = bodySize / 2 - shellDepth + 0.02;
  const tileOffset = bodySize / 2 + 0.045;
  const centerRadius = bodySize / 2 + 0.022;

  const buildVariant = (parity: IvyParity): IvyParityVariant => {
    const vGroup = new THREE.Group();
    const stickerMeshes: THREE.Mesh[] = [];
    const stickerMeta: StickerGeoMeta[] = [];
    const movablePieces: MovablePiece[] = [];
    const diagMap = IVY_DIAG_MAPS[parity];
    let stickerIdx = 0;

    for (const frame of CUBE_FACE_FRAMES) {
      const diag = diagMap[frame.id] ?? 'BL-TR';
      const { tileGeos, shellGeos, centroids2D } = cache[diag];
      const basis = makeBasisMatrix(frame.right, frame.up, frame.normal);
      const faceQuat = new THREE.Quaternion().setFromRotationMatrix(basis);

      for (let i = 0; i < 3; i++) {
        const c2 = centroids2D[i];
        const stickerCenter = frame.normal
          .clone()
          .multiplyScalar(centerRadius)
          .addScaledVector(frame.right, c2.x)
          .addScaledVector(frame.up, c2.y);

        const pieceGrp = new THREE.Group();
        vGroup.add(pieceGrp);

        const sMesh = new THREE.Mesh(shellGeos[i], bodyMat);
        sMesh.position.copy(frame.normal).multiplyScalar(shellOffset);
        sMesh.quaternion.copy(faceQuat);
        sMesh.castShadow = true;
        sMesh.receiveShadow = true;
        pieceGrp.add(sMesh);

        const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
        const mat = createStickerMaterial(st);
        materialsToDispose.push(mat);

        const mesh = new THREE.Mesh(tileGeos[i], mat);
        mesh.position.copy(frame.normal).multiplyScalar(tileOffset);
        mesh.quaternion.copy(faceQuat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = { stickerIndex: stickerIdx, faceId: frame.id };
        applyStickerStateToMesh(mesh, st);
        pieceGrp.add(mesh);

        stickerMeta.push({
          index: stickerIdx,
          faceId: frame.id,
          center: stickerCenter.clone(),
          normal: frame.normal.clone(),
          right: frame.right.clone(),
          up: frame.up.clone(),
        });
        movablePieces.push({
          mesh: pieceGrp,
          center: stickerCenter.clone(),
          homePosition: new THREE.Vector3(0, 0, 0),
          homeQuaternion: new THREE.Quaternion(),
        });

        stickerMeshes.push(mesh);
        stickerIdx++;
      }
    }

    vGroup.visible = parity === initialParity;
    group.add(vGroup);
    return { group: vGroup, stickerMeshes, stickerMeta, movablePieces };
  };

  const variant0 = buildVariant(0);
  const variant1 = buildVariant(1);
  const active = initialParity === 0 ? variant0 : variant1;

  return {
    group,
    stickerMeshes: active.stickerMeshes,
    stickerMeta: active.stickerMeta,
    movablePieces: active.movablePieces,
    ivyParityVariants: [variant0, variant1],
  };
}

function buildPyraminx(
  stickers: StickerState[],
  geometriesToDispose: THREE.BufferGeometry[],
  materialsToDispose: THREE.Material[],
): {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
} {
  const s = 3.25;
  const H = s * Math.sqrt(2 / 3);
  const center = new THREE.Vector3(0, -0.12, 0);
  const T = new THREE.Vector3(0, (3 * H) / 4 - 0.12, 0);
  const FL = new THREE.Vector3(-s / 2, -H / 4 - 0.12, s / (2 * Math.sqrt(3)));
  const FR = new THREE.Vector3(s / 2, -H / 4 - 0.12, s / (2 * Math.sqrt(3)));
  const BK = new THREE.Vector3(0, -H / 4 - 0.12, -s / Math.sqrt(3));

  const faces = [
    { id: 'F', vTop: T, vLeft: FL, vRight: FR },
    { id: 'L', vTop: T, vLeft: BK, vRight: FL },
    { id: 'R', vTop: T, vLeft: FR, vRight: BK },
    { id: 'D', vTop: BK, vLeft: FR, vRight: FL },
  ];

  const group = new THREE.Group();
  const stickerMeshes: THREE.Mesh[] = [];
  const stickerMeta: StickerGeoMeta[] = [];
  const movablePieces: MovablePiece[] = [];

  const bodyMat = createBodyMaterial();
  const coreMat = createCoreMaterial();
  materialsToDispose.push(bodyMat, coreMat);

  // Small dark spherical core strictly inside all 4 faces (inradius = H/4)
  const rTet = H / 4;
  const coreGeo = new THREE.SphereGeometry(rTet * 0.88, 24, 18);
  geometriesToDispose.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.position.copy(center);
  group.add(coreMesh);

  // Build 14 true solid convex polyhedron pieces (4 tips + 6 edges + 4 centers)
  const vAxes = [T, FR, FL, BK].map((v) => v.clone().sub(center).normalize());
  const bands: [number, number][] = [
    [-rTet, rTet / 3],
    [rTet / 3, (5 * rTet) / 3],
    [(5 * rTet) / 3, 3 * rTet],
  ];
  const seam = 0.018;
  const chunkEntries: { grp: THREE.Group; centroid: THREE.Vector3; bandKey: string }[] = [];

  for (const b0 of [0, 1, 2]) {
    for (const b1 of [0, 1, 2]) {
      for (const b2 of [0, 1, 2]) {
        for (const b3 of [0, 1, 2]) {
          // Skip hidden center octahedron cell (1, 1, 1, 1) — wait, check outer band:
          const bs = [b0, b1, b2, b3];
          const planes: HalfSpacePlane[] = [];
          for (let k = 0; k < 4; k++) {
            const [lo, hi] = bands[bs[k]];
            const loPull = bs[k] === 0 ? 0.008 : seam;
            const hiPull = bs[k] === 2 ? 0.008 : seam;
            planes.push({ n: vAxes[k].clone().negate(), d: -(lo + loPull) });
            planes.push({ n: vAxes[k].clone(), d: hi - hiPull });
          }
          const polyFaces = buildConvexFacesFromPlanes(planes);
          if (!polyFaces) continue;
          const localCentroid = computeConvexCentroid(polyFaces);
          const worldCentroid = localCentroid.clone().add(center);
          // Skip interior hidden cell not touching any outer face
          const touchesOuter = vAxes.some((ax) => localCentroid.dot(ax) < -rTet * 0.4 || localCentroid.dot(ax) > rTet * 1.4);
          if (!touchesOuter) {
            const nearAnyFace = vAxes.some((ax) =>
              polyFaces.some((pf) => pf.some((pt) => Math.abs(pt.dot(ax) - (-rTet + 0.008)) < 0.04)),
            );
            if (!nearAnyFace) continue;
          }

          const geo = buildFacetedSolidGeometry(localCentroid, polyFaces);
          geometriesToDispose.push(geo);
          const solidMesh = new THREE.Mesh(geo, bodyMat);
          solidMesh.position.copy(center);
          solidMesh.castShadow = true;
          solidMesh.receiveShadow = true;

          const chunkGrp = new THREE.Group();
          chunkGrp.add(solidMesh);
          group.add(chunkGrp);
          chunkEntries.push({
            grp: chunkGrp,
            centroid: worldCentroid,
            bandKey: bs.join(','),
          });
          movablePieces.push({
            mesh: chunkGrp,
            center: worldCentroid.clone(),
            homePosition: new THREE.Vector3(0, 0, 0),
            homeQuaternion: new THREE.Quaternion(),
          });
        }
      }
    }
  }

  // Place 36 beveled triangular stickers mounted onto their exact owner solid chunk
  const stickerScale = 1.0;
  let stickerIdx = 0;
  for (const face of faces) {
    const faceCenter = new THREE.Vector3()
      .add(face.vTop)
      .add(face.vLeft)
      .add(face.vRight)
      .divideScalar(3);
    const e1 = new THREE.Vector3().subVectors(face.vLeft, face.vTop);
    const e2 = new THREE.Vector3().subVectors(face.vRight, face.vTop);
    const normal = new THREE.Vector3().crossVectors(e1, e2).normalize();
    if (normal.dot(faceCenter.clone().sub(center)) < 0) normal.negate();

    const right = new THREE.Vector3().subVectors(face.vRight, face.vLeft).normalize();
    const up = new THREE.Vector3().crossVectors(normal, right).normalize();
    const to2D = (v: THREE.Vector3) => {
      const rel = new THREE.Vector3().subVectors(v, faceCenter);
      return new THREE.Vector2(rel.dot(right), rel.dot(up));
    };

    const subTris = getTriangle9SubFaces2D(to2D(face.vTop), to2D(face.vLeft), to2D(face.vRight));
    const faceQuat = new THREE.Quaternion().setFromRotationMatrix(makeBasisMatrix(right, up, normal));

    const tileInset = 0.068 * stickerScale;
    const tileCornerR = 0.065 * stickerScale;

    for (const tri of subTris) {
      const c2 = averageVec2(tri);
      const stickerCenter = faceCenter
        .clone()
        .addScaledVector(right, c2.x)
        .addScaledVector(up, c2.y)
        .addScaledVector(normal, 0.022);

      const tileVerts = insetPolygon(tri, tileInset);
      const tileShape = createRoundedPolygonShape(tileVerts, tileCornerR);
      const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
        depth: 0.009,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.006,
        bevelSegments: 4,
        curveSegments: 8,
      });
      geometriesToDispose.push(tileGeo);

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeo, mat);
      mesh.position.copy(faceCenter).addScaledVector(normal, -0.006);
      mesh.quaternion.copy(faceQuat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { stickerIndex: stickerIdx, faceId: face.id };
      applyStickerStateToMesh(mesh, st);

      // Attach sticker to its exact physical solid chunk so they rotate as one rigid piece
      const probePt = stickerCenter.clone().addScaledVector(normal, -0.09);
      let owner = chunkEntries[0];
      let bestDist = Infinity;
      for (const ce of chunkEntries) {
        const d = probePt.distanceToSquared(ce.centroid);
        if (d < bestDist) {
          bestDist = d;
          owner = ce;
        }
      }
      owner.grp.add(mesh);

      stickerMeta.push({
        index: stickerIdx,
        faceId: face.id,
        center: stickerCenter.clone(),
        normal: normal.clone(),
        right: right.clone(),
        up: up.clone(),
      });
      stickerMeshes.push(mesh);
      stickerIdx++;
    }
  }

  return { group, stickerMeshes, stickerMeta, movablePieces };
}

function buildFTO(
  stickers: StickerState[],
  geometriesToDispose: THREE.BufferGeometry[],
  materialsToDispose: THREE.Material[],
): {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
} {
  // Standard WCA / Bencisco FTO orientation: vertex pointing forward (+Z),
  // U (White) top-front, F (Green) bottom-front, R (Red) right-front, L (Purple) left-front.
  const a = 1.76;
  const s = a / Math.SQRT2;

  const V_F = new THREE.Vector3(0, 0, a);
  const V_B = new THREE.Vector3(0, 0, -a);
  const V_UL = new THREE.Vector3(-s, s, 0);
  const V_UR = new THREE.Vector3(s, s, 0);
  const V_DL = new THREE.Vector3(-s, -s, 0);
  const V_DR = new THREE.Vector3(s, -s, 0);

  const faces = [
    { id: 'U', vTop: V_F, vLeft: V_UR, vRight: V_UL },
    { id: 'F', vTop: V_F, vLeft: V_DL, vRight: V_DR },
    { id: 'R', vTop: V_UR, vLeft: V_F, vRight: V_DR },
    { id: 'L', vTop: V_UL, vLeft: V_DL, vRight: V_F },
    { id: 'BR', vTop: V_UR, vLeft: V_DR, vRight: V_B },
    { id: 'BL', vTop: V_UL, vLeft: V_B, vRight: V_DL },
    { id: 'B', vTop: V_B, vLeft: V_UL, vRight: V_UR },
    { id: 'D', vTop: V_B, vLeft: V_DR, vRight: V_DL },
  ];

  const group = new THREE.Group();
  const stickerMeshes: THREE.Mesh[] = [];
  const stickerMeta: StickerGeoMeta[] = [];
  const movablePieces: MovablePiece[] = [];

  const bodyMat = createBodyMaterial();
  const coreMat = createCoreMaterial();
  materialsToDispose.push(bodyMat, coreMat);

  // Dark spherical inner core strictly inside all 8 octahedral faces
  const rIn = a / Math.sqrt(3);
  const cCut = rIn / 3;
  const coreGeo = new THREE.SphereGeometry(rIn * 0.88, 28, 20);
  geometriesToDispose.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  // Derive cut axes directly from actual octahedron face normals (U/-D, F/-B, R/-BL, L/-BR)
  const faceNormalOf = (f: { vTop: THREE.Vector3; vLeft: THREE.Vector3; vRight: THREE.Vector3 }) => {
    const fc = new THREE.Vector3().add(f.vTop).add(f.vLeft).add(f.vRight).divideScalar(3);
    const e1 = new THREE.Vector3().subVectors(f.vLeft, f.vTop);
    const e2 = new THREE.Vector3().subVectors(f.vRight, f.vTop);
    const n = new THREE.Vector3().crossVectors(e1, e2).normalize();
    if (n.dot(fc) < 0) n.negate();
    return n;
  };
  const octAxes = [
    faceNormalOf(faces[0]), // U / -D
    faceNormalOf(faces[1]), // F / -B
    faceNormalOf(faces[2]), // R / -BL
    faceNormalOf(faces[3]), // L / -BR
  ];
  const seam = 0.015;
  const chunkCandidates: { polyFaces: THREE.Vector3[][]; centroid: THREE.Vector3; grp?: THREE.Group }[] = [];

  for (const s0 of [-1, 0, 1]) {
    for (const s1 of [-1, 0, 1]) {
      for (const s2 of [-1, 0, 1]) {
        for (const s3 of [-1, 0, 1]) {
          const ss = [s0, s1, s2, s3];
          const planes: HalfSpacePlane[] = [];
          for (let k = 0; k < 4; k++) {
            const n = octAxes[k];
            const sv = ss[k];
            if (sv === -1) {
              planes.push({ n: n.clone().negate(), d: rIn - 0.008 });
              planes.push({ n: n.clone(), d: -cCut - seam });
            } else if (sv === 0) {
              planes.push({ n: n.clone().negate(), d: cCut - seam });
              planes.push({ n: n.clone(), d: cCut - seam });
            } else {
              planes.push({ n: n.clone().negate(), d: -cCut - seam });
              planes.push({ n: n.clone(), d: rIn - 0.008 });
            }
          }
          const polyFaces = buildConvexFacesFromPlanes(planes);
          if (!polyFaces) continue;
          const centroid = computeConvexCentroid(polyFaces);
          chunkCandidates.push({ polyFaces, centroid });
        }
      }
    }
  }

  // Assign each of the 72 stickers to its closest solid outer chunk and create only owned chunks
  const scaleFactor = 0.85;
  let stickerIdx = 0;
  const tileInset = 0.068 * scaleFactor;
  const tileCornerR = 0.065 * scaleFactor;

  for (const face of faces) {
    const faceCenter = new THREE.Vector3()
      .add(face.vTop)
      .add(face.vLeft)
      .add(face.vRight)
      .divideScalar(3);
    const e1 = new THREE.Vector3().subVectors(face.vLeft, face.vTop);
    const e2 = new THREE.Vector3().subVectors(face.vRight, face.vTop);
    const normal = new THREE.Vector3().crossVectors(e1, e2).normalize();
    if (normal.dot(faceCenter) < 0) normal.negate();

    const right = new THREE.Vector3().subVectors(face.vRight, face.vLeft).normalize();
    const up = new THREE.Vector3().crossVectors(normal, right).normalize();
    const to2D = (v: THREE.Vector3) => {
      const rel = new THREE.Vector3().subVectors(v, faceCenter);
      return new THREE.Vector2(rel.dot(right), rel.dot(up));
    };

    const subTris = getTriangle9SubFaces2D(to2D(face.vTop), to2D(face.vLeft), to2D(face.vRight));
    const faceQuat = new THREE.Quaternion().setFromRotationMatrix(makeBasisMatrix(right, up, normal));

    for (const tri of subTris) {
      const c2 = averageVec2(tri);
      const stickerCenter = faceCenter
        .clone()
        .addScaledVector(right, c2.x)
        .addScaledVector(up, c2.y)
        .addScaledVector(normal, 0.024 * scaleFactor);

      const tileVerts = insetPolygon(tri, tileInset);
      const tileShape = createRoundedPolygonShape(tileVerts, tileCornerR);
      const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
        depth: 0.008 * scaleFactor,
        bevelEnabled: true,
        bevelThickness: 0.004 * scaleFactor,
        bevelSize: 0.006 * scaleFactor,
        bevelSegments: 4,
        curveSegments: 8,
      });
      geometriesToDispose.push(tileGeo);

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeo, mat);
      mesh.position
        .copy(faceCenter)
        .addScaledVector(normal, -0.007);
      mesh.quaternion.copy(faceQuat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { stickerIndex: stickerIdx, faceId: face.id };
      applyStickerStateToMesh(mesh, st);

      const probePt = stickerCenter.clone().addScaledVector(normal, -0.08);
      let owner = chunkCandidates[0];
      let bestDist = Infinity;
      for (const cand of chunkCandidates) {
        const d = probePt.distanceToSquared(cand.centroid);
        if (d < bestDist) {
          bestDist = d;
          owner = cand;
        }
      }
      if (!owner.grp) {
        const chunkGrp = new THREE.Group();
        const solidGeo = buildFacetedSolidGeometry(owner.centroid, owner.polyFaces);
        geometriesToDispose.push(solidGeo);
        const solidMesh = new THREE.Mesh(solidGeo, bodyMat);
        solidMesh.castShadow = true;
        solidMesh.receiveShadow = true;
        chunkGrp.add(solidMesh);
        group.add(chunkGrp);
        owner.grp = chunkGrp;
        movablePieces.push({
          mesh: chunkGrp,
          center: owner.centroid.clone(),
          homePosition: new THREE.Vector3(0, 0, 0),
          homeQuaternion: new THREE.Quaternion(),
        });
      }
      owner.grp.add(mesh);

      stickerMeta.push({
        index: stickerIdx,
        faceId: face.id,
        center: stickerCenter.clone(),
        normal: normal.clone(),
        right: right.clone(),
        up: up.clone(),
      });
      stickerMeshes.push(mesh);
      stickerIdx++;
    }
  }

  return { group, stickerMeshes, stickerMeta, movablePieces };
}

function buildMegaminx(
  stickers: StickerState[],
  geometriesToDispose: THREE.BufferGeometry[],
  materialsToDispose: THREE.Material[],
): {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
} {
  const group = new THREE.Group();
  const stickerMeshes: THREE.Mesh[] = [];
  const stickerMeta: StickerGeoMeta[] = [];
  const movablePieces: MovablePiece[] = [];

  const bodyMat = createBodyMaterial();
  const coreMat = createCoreMaterial();
  materialsToDispose.push(bodyMat, coreMat);

  // Exact dodecahedron parameters with inradius = 1.26
  const inradius = 1.26;
  const pentRadius = inradius * (3 - Math.sqrt(5)); // ~0.96255

  // Inner solid core sphere to seal every seam
  const coreGeo = new THREE.SphereGeometry(inradius * 0.96, 32, 24);
  geometriesToDispose.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  const sinA = 2 / Math.sqrt(5);
  const cosA = 1 / Math.sqrt(5);
  const worldUp = new THREE.Vector3(0, 1, 0);

  interface MegaFaceDef {
    id: string;
    normal: THREE.Vector3;
    upRef: THREE.Vector3;
    flip: boolean;
  }

  const faceDefs: MegaFaceDef[] = [
    {
      id: 'U',
      normal: new THREE.Vector3(0, 1, 0),
      upRef: new THREE.Vector3(0, 0, -1),
      flip: false,
    },
  ];

  const upperIds = ['F', 'R', 'BR', 'BL', 'L'];
  for (let k = 0; k < 5; k++) {
    const phi = (k * 2 * Math.PI) / 5;
    faceDefs.push({
      id: upperIds[k],
      normal: new THREE.Vector3(Math.sin(phi) * sinA, cosA, Math.cos(phi) * sinA),
      upRef: worldUp,
      flip: true,
    });
  }

  const lowerIds = ['DR', 'DBR', 'DB', 'DBL', 'DL'];
  for (let k = 0; k < 5; k++) {
    const psi = Math.PI / 5 + (k * 2 * Math.PI) / 5;
    faceDefs.push({
      id: lowerIds[k],
      normal: new THREE.Vector3(Math.sin(psi) * sinA, -cosA, Math.cos(psi) * sinA),
      upRef: worldUp,
      flip: false,
    });
  }

  faceDefs.push({
    id: 'D',
    normal: new THREE.Vector3(0, -1, 0),
    upRef: new THREE.Vector3(0, 0, 1),
    flip: false,
  });

  // Precompute 11 base geometries (reused across all 12 faces!)
  const regions = getMegaminx11Regions2D(pentRadius);
  const regionCentroids2D = regions.map(averageVec2);
  const baseGeos: THREE.BufferGeometry[] = [];
  const tileGeos: THREE.BufferGeometry[] = [];

  for (const poly of regions) {
    const basePoly = insetPolygon(poly, 0.016);
    const baseShape = createRoundedPolygonShape(basePoly, 0.036);
    const bg = new THREE.ExtrudeGeometry(baseShape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.018,
      bevelSegments: 3,
      curveSegments: 6,
    });
    geometriesToDispose.push(bg);
    baseGeos.push(bg);

    const tilePoly = insetPolygon(poly, 0.048);
    const tileShape = createRoundedPolygonShape(tilePoly, 0.045);
    const tg = new THREE.ExtrudeGeometry(tileShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.006,
      bevelSegments: 4,
      curveSegments: 8,
    });
    geometriesToDispose.push(tg);
    tileGeos.push(tg);
  }

  let stickerIdx = 0;

  for (const fDef of faceDefs) {
    const normal = fDef.normal.clone().normalize();
    const right = new THREE.Vector3().crossVectors(fDef.upRef, normal).normalize();
    const up = new THREE.Vector3().crossVectors(normal, right).normalize();

    if (fDef.flip) {
      right.negate();
      up.negate();
    }

    const basis = makeBasisMatrix(right, up, normal);
    const faceQuat = new THREE.Quaternion().setFromRotationMatrix(basis);

    for (let i = 0; i < 11; i++) {
      const c2 = regionCentroids2D[i];
      const stickerCenter = normal
        .clone()
        .multiplyScalar(inradius + 0.02)
        .addScaledVector(right, c2.x)
        .addScaledVector(up, c2.y);

      const bMesh = new THREE.Mesh(baseGeos[i], bodyMat);
      bMesh.position.copy(normal).multiplyScalar(inradius - 0.048);
      bMesh.quaternion.copy(faceQuat);
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;
      group.add(bMesh);
      movablePieces.push({
        mesh: bMesh,
        center: stickerCenter.clone(),
        homePosition: bMesh.position.clone(),
        homeQuaternion: bMesh.quaternion.clone(),
      });

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeos[i], mat);
      mesh.position.copy(normal).multiplyScalar(inradius + 0.034);
      mesh.quaternion.copy(faceQuat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { stickerIndex: stickerIdx, faceId: fDef.id };
      applyStickerStateToMesh(mesh, st);

      stickerMeta.push({
        index: stickerIdx,
        faceId: fDef.id,
        center: stickerCenter.clone(),
        normal: normal.clone(),
        right: right.clone(),
        up: up.clone(),
      });
      movablePieces.push({
        mesh,
        center: stickerCenter.clone(),
        homePosition: mesh.position.clone(),
        homeQuaternion: mesh.quaternion.clone(),
      });

      group.add(mesh);
      stickerMeshes.push(mesh);
      stickerIdx++;
    }
  }

  return { group, stickerMeshes, stickerMeta, movablePieces };
}

const _sq1SliceFlipQ = new THREE.Quaternion().setFromAxisAngle(SQ1_SLICE_AXIS, Math.PI);

export function applySq1StateToBuilt(
  sq1PieceGroups: Sq1PieceGroupRef[],
  state: Sq1State,
): void {
  const placedList = getSq1PlacedPieces(state);
  const byId = new Map<number, THREE.Group>();
  for (const ref of sq1PieceGroups) {
    byId.set(ref.pieceId, ref.group);
  }
  for (const placed of placedList) {
    const grp = byId.get(placed.def.id);
    if (!grp) continue;
    const t = getSq1PieceTransform(placed);
    grp.position.copy(t.position);
    grp.quaternion.copy(t.quaternion);
  }
  const eqLeft = byId.get(SQ1_EQ_LEFT_INDEX);
  if (eqLeft) {
    eqLeft.position.set(0, 0, 0);
    eqLeft.quaternion.identity();
  }
  const eqRight = byId.get(SQ1_EQ_RIGHT_INDEX);
  if (eqRight) {
    eqRight.position.set(0, 0, 0);
    if (state.eqFlipped) {
      eqRight.quaternion.copy(_sq1SliceFlipQ);
    } else {
      eqRight.quaternion.identity();
    }
  }
}

function buildSq1(
  stickers: StickerState[],
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
  initialState?: Sq1State,
): {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
  sq1PieceGroups: Sq1PieceGroupRef[];
} {
  const group = new THREE.Group();
  const stickerMeshes: THREE.Mesh[] = [];
  const stickerMeta: StickerGeoMeta[] = [];
  const movablePieces: MovablePiece[] = [];
  const sq1PieceGroups: Sq1PieceGroupRef[] = [];

  const bodyMat = createBodyMaterial();
  mats.push(bodyMat);

  const H = SQ1_HALF_SIZE;
  const h = SQ1_LAYER_HEIGHT;
  const halfH = h / 2;
  const gap = 0.014;
  const T = Math.tan(THREE.MathUtils.degToRad(15));
  const stickerInset = 0.068;
  const stickerDepth = 0.008;
  const stickerBevelT = 0.003;
  const stickerBevelS = 0.004;

  // Helper: extrude a horizontal XZ polygon vertically centered around y = 0
  const makeVerticalExtrude = (
    xzPts: THREE.Vector2[],
    thickness: number,
    bevel = 0.01,
  ): THREE.BufferGeometry => {
    // Shape uses (x, -z) so rotateX(-PI/2) maps (x, -z, +ext) -> (x, +ext, +z)
    const shapePts = xzPts.map((p) => new THREE.Vector2(p.x, -p.y));
    const shape = new THREE.Shape();
    shape.moveTo(shapePts[0].x, shapePts[0].y);
    for (let i = 1; i < shapePts.length; i++) {
      shape.lineTo(shapePts[i].x, shapePts[i].y);
    }
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: thickness - bevel * 2,
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -(thickness - bevel * 2) / 2, 0);
    g.computeVertexNormals();
    geos.push(g);
    return g;
  };

  // Helper: make a flat horizontal raised sticker on top (+halfH) or bottom (-halfH)
  const makeHorizSticker = (
    xzPts: THREE.Vector2[],
    isTop: boolean,
    stickerIdx: number,
    fallbackColor: string,
    parentGroup: THREE.Group,
    faceId: string,
  ) => {
    // insetPolygon expects CCW/CW 2D polygon; works cleanly in (x, -z) shape plane
    const shapePts = xzPts.map((p) => new THREE.Vector2(p.x, -p.y));
    const insetPts = insetPolygon(shapePts, stickerInset);
    const shape = createRoundedPolygonShape(insetPts, 0.032);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: stickerDepth,
      bevelEnabled: true,
      bevelThickness: stickerBevelT,
      bevelSize: stickerBevelS,
      bevelSegments: 2,
    });
    g.rotateX(-Math.PI / 2);
    // Position so bottom bevel seats flush on body top (+halfH) or bottom (-halfH)
    if (isTop) {
      g.translate(0, halfH - gap / 2, 0);
    } else {
      g.translate(0, -halfH + gap / 2 - stickerDepth, 0);
    }
    g.computeVertexNormals();
    geos.push(g);

    const st = stickers[stickerIdx] ?? { color: fallbackColor, opacity: 1 };
    const mat = createStickerMaterial(st);
    mats.push(mat);
    const mesh = new THREE.Mesh(g, mat);
    mesh.userData = { stickerIndex: stickerIdx, faceId, baseOpacity: st.opacity };
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    parentGroup.add(mesh);

    const center = new THREE.Vector3();
    for (const p of xzPts) center.x += p.x, center.z += p.y;
    center.divideScalar(xzPts.length);
    center.y = isTop ? halfH : -halfH;

    stickerMeshes[stickerIdx] = mesh;
    stickerMeta[stickerIdx] = {
      index: stickerIdx,
      faceId,
      center,
      normal: new THREE.Vector3(0, isTop ? 1 : -1, 0),
      right: new THREE.Vector3(1, 0, 0),
      up: new THREE.Vector3(0, 0, isTop ? -1 : 1),
    };
  };

  // Helper: make a vertical side sticker spanning segment A -> B in XZ plane
  const makeSideSticker = (
    a: THREE.Vector2,
    b: THREE.Vector2,
    stickerIdx: number,
    fallbackColor: string,
    parentGroup: THREE.Group,
    faceId: string,
    sideHeight = h - gap,
  ) => {
    const midX = (a.x + b.x) * 0.5;
    const midZ = (a.y + b.y) * 0.5;
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const segLen = Math.hypot(dx, dz);
    const w = Math.max(0.06, segLen - stickerInset * 1.9);
    const sh = Math.max(0.06, sideHeight - stickerInset * 1.7);

    // Outward unit normal in XZ plane perpendicular to A->B
    let nx = -dz / segLen;
    let nz = dx / segLen;
    if (nx * midX + nz * midZ < 0) {
      nx = -nx;
      nz = -nz;
    }

    const rw = w * 0.5;
    const rh = sh * 0.5;
    const rr = Math.min(0.032, rw * 0.35, rh * 0.35);
    const shape = new THREE.Shape();
    shape.moveTo(-rw + rr, -rh);
    shape.lineTo(rw - rr, -rh);
    shape.quadraticCurveTo(rw, -rh, rw, -rh + rr);
    shape.lineTo(rw, rh - rr);
    shape.quadraticCurveTo(rw, rh, rw - rr, rh);
    shape.lineTo(-rw + rr, rh);
    shape.quadraticCurveTo(-rw, rh, -rw, rh - rr);
    shape.lineTo(-rw, -rh + rr);
    shape.quadraticCurveTo(-rw, -rh, -rw + rr, -rh);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: stickerDepth,
      bevelEnabled: true,
      bevelThickness: stickerBevelT,
      bevelSize: stickerBevelS,
      bevelSegments: 2,
    });
    geos.push(g);

    const st = stickers[stickerIdx] ?? { color: fallbackColor, opacity: 1 };
    const mat = createStickerMaterial(st);
    mats.push(mat);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(midX + nx * 0.001, 0, midZ + nz * 0.001);
    const angleY = Math.atan2(nx, nz);
    mesh.rotation.y = angleY;
    mesh.userData = { stickerIndex: stickerIdx, faceId, baseOpacity: st.opacity };
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    parentGroup.add(mesh);

    stickerMeshes[stickerIdx] = mesh;
    stickerMeta[stickerIdx] = {
      index: stickerIdx,
      faceId,
      center: new THREE.Vector3(midX, 0, midZ),
      normal: new THREE.Vector3(nx, 0, nz),
      right: new THREE.Vector3(Math.cos(angleY), 0, -Math.sin(angleY)),
      up: new THREE.Vector3(0, 1, 0),
    };
  };

  // Helper: rotate a 2D XZ vector around +Y by rad (x = sin, z = cos)
  const rotXZ = (v: THREE.Vector2, rad: number) => {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return new THREE.Vector2(v.x * c + v.y * s, -v.x * s + v.y * c);
  };

  // Canonical Corner XZ vertices (centered at α = 0°, derived by rotating solved UFR by -45°)
  const cO = new THREE.Vector2(0, 0);
  const cP0 = rotXZ(new THREE.Vector2(H * T, H), THREE.MathUtils.degToRad(-45));
  const cTip = rotXZ(new THREE.Vector2(H, H), THREE.MathUtils.degToRad(-45));
  const cP1 = rotXZ(new THREE.Vector2(H, H * T), THREE.MathUtils.degToRad(-45));
  const cornerVerts = [cO, cP0, cTip, cP1];

  // Canonical Edge XZ vertices (centered at α = 0°, spanning -15°..+15°)
  const eO = new THREE.Vector2(0, 0);
  const eP0 = new THREE.Vector2(-H * T, H);
  const eP1 = new THREE.Vector2(H * T, H);
  const edgeVerts = [eO, eP0, eP1];

  const shrinkTowardOrigin = (pts: THREE.Vector2[], factor = 0.99, radialGap = 0.012) => {
    const c = new THREE.Vector2();
    for (const p of pts) c.add(p);
    c.divideScalar(pts.length);
    return pts.map((p) => {
      const dir = p.clone().sub(c);
      const len = dir.length();
      if (len < 1e-4) return p.clone();
      return c.clone().addScaledVector(dir, Math.max(0.2, (len - radialGap) / len) * factor);
    });
  };

  // Shared body geometries for Corner & Edge
  const cornerBodyGeo = makeVerticalExtrude(shrinkTowardOrigin(cornerVerts, 1, 0.018), h - gap, 0.012);
  const edgeBodyGeo = makeVerticalExtrude(shrinkTowardOrigin(edgeVerts, 1, 0.018), h - gap, 0.012);

  // Build 16 physical pieces (8 corners + 8 edges)
  for (const def of SQ1_PIECES) {
    const pGroup = new THREE.Group();
    const isTop = def.origLayer === 'U';
    const bodyMesh = new THREE.Mesh(
      def.type === 'C' ? cornerBodyGeo : edgeBodyGeo,
      bodyMat,
    );
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyMesh.userData.isBody = true;
    pGroup.add(bodyMesh);

    if (def.type === 'C') {
      makeHorizSticker(
        cornerVerts,
        isTop,
        def.topSticker,
        def.topColor,
        pGroup,
        isTop ? 'U' : 'D',
      );
      makeSideSticker(
        cP0,
        cTip,
        def.sideStickers[0],
        def.sideColors[0],
        pGroup,
        'F',
      );
      makeSideSticker(
        cTip,
        cP1,
        def.sideStickers[1],
        def.sideColors[1],
        pGroup,
        'R',
      );
    } else {
      makeHorizSticker(
        edgeVerts,
        isTop,
        def.topSticker,
        def.topColor,
        pGroup,
        isTop ? 'U' : 'D',
      );
      makeSideSticker(
        eP0,
        eP1,
        def.sideStickers[0],
        def.sideColors[0],
        pGroup,
        'F',
      );
    }

    group.add(pGroup);
    sq1PieceGroups.push({ pieceId: def.id, group: pGroup });
  }

  // Equator halves (exact cut along -15° / 165° slice plane)
  const P345 = new THREE.Vector2(-H * T, H);
  const P165 = new THREE.Vector2(H * T, -H);
  const FL = new THREE.Vector2(-H, H);
  const BL = new THREE.Vector2(-H, -H);
  const FR = new THREE.Vector2(H, H);
  const BR = new THREE.Vector2(H, -H);

  // Left Equator (fixed — SHORT edge on Red front face)
  const eqLeftVerts = [P165, BL, FL, P345];
  const eqLeftBodyGeo = makeVerticalExtrude(shrinkTowardOrigin(eqLeftVerts, 1, 0.018), h - gap, 0.012);
  const eqLeftGroup = new THREE.Group();
  const eqLeftBody = new THREE.Mesh(eqLeftBodyGeo, bodyMat);
  eqLeftBody.castShadow = true;
  eqLeftBody.receiveShadow = true;
  eqLeftBody.userData.isBody = true;
  eqLeftGroup.add(eqLeftBody);
  makeSideSticker(FL, P345, SQ1_EQUATOR_STICKERS.leftFront, SQ1_COLORS.F, eqLeftGroup, 'F');
  makeSideSticker(BL, FL, SQ1_EQUATOR_STICKERS.leftSide, SQ1_COLORS.L, eqLeftGroup, 'L');
  makeSideSticker(P165, BL, SQ1_EQUATOR_STICKERS.leftBack, SQ1_COLORS.B, eqLeftGroup, 'B');
  group.add(eqLeftGroup);
  sq1PieceGroups.push({ pieceId: SQ1_EQ_LEFT_INDEX, group: eqLeftGroup });

  // Right Equator (flips 180° around SQ1_SLICE_AXIS on odd `/` — LONG edge on Red front face)
  const eqRightVerts = [P345, FR, BR, P165];
  const eqRightBodyGeo = makeVerticalExtrude(shrinkTowardOrigin(eqRightVerts, 1, 0.018), h - gap, 0.012);
  const eqRightGroup = new THREE.Group();
  const eqRightBody = new THREE.Mesh(eqRightBodyGeo, bodyMat);
  eqRightBody.castShadow = true;
  eqRightBody.receiveShadow = true;
  eqRightBody.userData.isBody = true;
  eqRightGroup.add(eqRightBody);
  makeSideSticker(P345, FR, SQ1_EQUATOR_STICKERS.rightFront, SQ1_COLORS.F, eqRightGroup, 'F');
  makeSideSticker(FR, BR, SQ1_EQUATOR_STICKERS.rightSide, SQ1_COLORS.R, eqRightGroup, 'R');
  makeSideSticker(BR, P165, SQ1_EQUATOR_STICKERS.rightBack, SQ1_COLORS.B, eqRightGroup, 'B');
  group.add(eqRightGroup);
  sq1PieceGroups.push({ pieceId: SQ1_EQ_RIGHT_INDEX, group: eqRightGroup });

  // Apply initial or solved state
  applySq1StateToBuilt(sq1PieceGroups, initialState ?? createSolvedSq1State());

  return { group, stickerMeshes, stickerMeta, movablePieces, sq1PieceGroups };
}

/**
 * Build a true curved cylindrical-arc side sticker shell matching the exact Reuleaux
 * circular-arc surface of a SengSo 5-Axis 2x2 piece (either a Small Edge or one half
 * of a Big Corner), complete with rounded corners and beveled perimeter skirt.
 */
function makePenta2CurvedSideStickerGeo(
  kind: Penta2PieceKind,
  isTop: boolean,
  deltaMin: number,
  deltaMax: number,
): THREE.BufferGeometry {
  const H = PENTA2_LAYER_HEIGHT;
  const yPadTop = 0.088;
  const yPadMid = 0.086;
  const yMin = isTop ? yPadMid : -H + yPadTop;
  const yMax = isTop ? H - yPadTop : -yPadMid;
  const yCenter = (yMin + yMax) * 0.5;
  const yHalf = (yMax - yMin) * 0.5;
  const deltaCenter = (deltaMin + deltaMax) * 0.5;
  const deltaHalf = (deltaMax - deltaMin) * 0.5;
  const maxHalfRad = getPenta2PieceHalfRad(kind);

  const uSteps = kind === 'edge' ? 18 : 16;
  const vSteps = 8;
  const cornerR = 0.2;

  const evalSurface = (uRaw: number, vRaw: number, radialExtra: number) => {
    const ax = Math.abs(uRaw);
    const ay = Math.abs(vRaw);
    const b = 1 - cornerR;
    let u = uRaw;
    let v = vRaw;
    if (ax > b && ay > b) {
      const dx = ax - b;
      const dy = ay - b;
      const hyp = Math.hypot(dx, dy);
      if (hyp > 1e-6) {
        const scale = Math.max(dx, dy) / hyp;
        u = Math.sign(uRaw) * (b + dx * scale);
        v = Math.sign(vRaw) * (b + dy * scale);
      }
    }

    const delta = deltaCenter + u * deltaHalf;
    const y = yCenter + v * yHalf;
    const rBase = evalPenta2PieceRadius(kind, delta) - 0.008;
    const r = rBase + radialExtra;

    const eps = 1e-4;
    const dP = Math.min(maxHalfRad, Math.max(-maxHalfRad, delta + eps));
    const dM = Math.min(maxHalfRad, Math.max(-maxHalfRad, delta - eps));
    const drdDelta =
      (evalPenta2PieceRadius(kind, dP) - evalPenta2PieceRadius(kind, dM)) /
      Math.max(1e-6, dP - dM);

    const sinD = Math.sin(delta);
    const cosD = Math.cos(delta);
    const x = r * sinD;
    const z = r * cosD;

    // Outward normal: T_delta x T_y = (r sin δ - r' cos δ, 0, r cos δ + r' sin δ)
    let nx = r * sinD - drdDelta * cosD;
    let nz = r * cosD + drdDelta * sinD;
    const nLen = Math.hypot(nx, nz) || 1;
    nx /= nLen;
    nz /= nLen;

    return { x, y, z, nx, nz };
  };

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const cols = uSteps + 1;
  const rows = vSteps + 1;
  for (let j = 0; j < rows; j++) {
    const v = -1 + (2 * j) / vSteps;
    for (let i = 0; i < cols; i++) {
      const u = -1 + (2 * i) / uSteps;
      const isPerimeter = i === 0 || i === uSteps || j === 0 || j === vSteps;
      const extra = isPerimeter ? 0.008 : 0.015;
      const pt = evalSurface(u, v, extra);
      positions.push(pt.x, pt.y, pt.z);
      normals.push(pt.nx, 0, pt.nz);
    }
  }

  for (let j = 0; j < vSteps; j++) {
    for (let i = 0; i < uSteps; i++) {
      const p00 = j * cols + i;
      const p10 = p00 + 1;
      const p01 = p00 + cols;
      const p11 = p01 + 1;
      indices.push(p00, p10, p11, p00, p11, p01);
    }
  }

  // Closed beveled perimeter skirt
  const ringUV: [number, number][] = [];
  for (let i = 0; i <= uSteps; i++) ringUV.push([-1 + (2 * i) / uSteps, -1]);
  for (let j = 1; j <= vSteps; j++) ringUV.push([1, -1 + (2 * j) / vSteps]);
  for (let i = uSteps - 1; i >= 0; i--) ringUV.push([-1 + (2 * i) / uSteps, 1]);
  for (let j = vSteps - 1; j >= 1; j--) ringUV.push([-1, -1 + (2 * j) / vSteps]);

  const skirtStart = positions.length / 3;
  const ringLen = ringUV.length;
  for (let k = 0; k < ringLen; k++) {
    const [u, v] = ringUV[k];
    const outerPt = evalSurface(u, v, 0.008);
    const innerPt = evalSurface(u, v, -0.006);
    positions.push(outerPt.x, outerPt.y, outerPt.z);
    normals.push(outerPt.nx, 0, outerPt.nz);
    positions.push(innerPt.x, innerPt.y, innerPt.z);
    normals.push(innerPt.nx, 0, innerPt.nz);
  }

  for (let k = 0; k < ringLen; k++) {
    const nextK = (k + 1) % ringLen;
    const o0 = skirtStart + k * 2;
    const i0 = o0 + 1;
    const o1 = skirtStart + nextK * 2;
    const i1 = o1 + 1;
    indices.push(o0, i0, i1, o0, i1, o1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildPenta2(
  stickers: StickerState[],
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
} {
  const group = new THREE.Group();
  const stickerMeshes: THREE.Mesh[] = [];
  const stickerMeta: StickerGeoMeta[] = [];
  const movablePieces: MovablePiece[] = [];

  const bodyMat = createBodyMaterial();
  const coreMat = createCoreMaterial();
  mats.push(bodyMat, coreMat);

  // Dark spherical inner core seals wider seams during 120° and 180° turns
  const coreGeo = new THREE.SphereGeometry(0.88, 28, 20);
  geos.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  const H = PENTA2_LAYER_HEIGHT;
  const layerGap = 0.064;
  const halfSeamGap = 0.028; // visible seam = 0.056 between adjacent piece bodies
  const bodyBevel = 0.022;

  // Build exact parallel-inset wedge/kite polygon points in Extrude shape coordinates (x, -z)
  const makeParallelInsetShapePts = (
    kind: Penta2PieceKind,
    outerRadiusOffset: number,
    rInner: number,
    sideInsetDist: number,
    steps = 24,
  ): THREE.Vector2[] => {
    const halfRad = getPenta2PieceHalfRad(kind);
    const outerArc = samplePenta2PieceArcXZ(kind, steps, outerRadiusOffset, sideInsetDist);
    const innerAngInset = Math.asin(Math.min(0.92, sideInsetDist / rInner));
    const startDelta = -halfRad + innerAngInset;
    const endDelta = halfRad - innerAngInset;
    return [
      new THREE.Vector2(rInner * Math.sin(startDelta), -rInner * Math.cos(startDelta)),
      ...outerArc.map((p) => new THREE.Vector2(p.x, -p.y)),
      new THREE.Vector2(rInner * Math.sin(endDelta), -rInner * Math.cos(endDelta)),
    ];
  };

  // Curved body geometry for Big Corner (大角) or Small Edge (小邊) in canonical frame (+Z).
  // ExtrudeGeometry expands the 2D profile outward by bodyBevel, so we pre-subtract bodyBevel
  // to maintain exact uniform seam gaps (2 * halfSeamGap = 0.056) and flush outer faces.
  const makePieceBodyGeo = (kind: Penta2PieceKind, isTop: boolean): THREE.BufferGeometry => {
    const bodyInsetDist = halfSeamGap + bodyBevel;
    const rInner = kind === 'edge' ? 0.24 : 0.22;
    const pts = makeParallelInsetShapePts(kind, -bodyBevel - 0.008, rInner, bodyInsetDist, 24);
    const shape = new THREE.Shape();
    shape.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i].x, pts[i].y);
    }
    shape.closePath();

    const bodyHeight = H - layerGap;
    const extrudeDepth = Math.max(0.05, bodyHeight - bodyBevel * 2);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: extrudeDepth,
      bevelEnabled: true,
      bevelThickness: bodyBevel,
      bevelSize: bodyBevel,
      bevelSegments: 4,
      curveSegments: 12,
    });
    g.rotateX(-Math.PI / 2);
    if (isTop) {
      g.translate(0, layerGap * 0.5 + bodyBevel, 0);
    } else {
      g.translate(0, -H + layerGap * 0.5 + bodyBevel, 0);
    }
    g.computeVertexNormals();
    geos.push(g);
    return g;
  };

  // Curved cap sticker for Big Corner (large kite) or Small Edge (compact wedge)
  const makeCapStickerGeo = (kind: Penta2PieceKind, isTop: boolean): THREE.BufferGeometry => {
    const capBevelSize = 0.005;
    const capInsetDist = halfSeamGap + 0.026 + capBevelSize;
    const rInner = kind === 'edge' ? 0.30 : 0.26;
    const rawPts = makeParallelInsetShapePts(kind, -0.058, rInner, capInsetDist, 24);
    const shape = createRoundedPolygonShape(rawPts, kind === 'edge' ? 0.032 : 0.044);
    const stickerDepth = 0.009;
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: stickerDepth,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: capBevelSize,
      bevelSegments: 3,
      curveSegments: 8,
    });
    g.rotateX(-Math.PI / 2);
    if (isTop) {
      g.translate(0, H - layerGap * 0.5 + 0.001, 0);
    } else {
      g.translate(0, -H + layerGap * 0.5 - stickerDepth - 0.001, 0);
    }
    g.computeVertexNormals();
    geos.push(g);
    return g;
  };

  const bodyGeos = {
    edge_U: makePieceBodyGeo('edge', true),
    corner_U: makePieceBodyGeo('corner', true),
    edge_D: makePieceBodyGeo('edge', false),
    corner_D: makePieceBodyGeo('corner', false),
  };
  const capGeos = {
    edge_U: makeCapStickerGeo('edge', true),
    corner_U: makeCapStickerGeo('corner', true),
    edge_D: makeCapStickerGeo('edge', false),
    corner_D: makeCapStickerGeo('corner', false),
  };

  const edgeHalf = getPenta2PieceHalfRad('edge');
  const cornerHalf = getPenta2PieceHalfRad('corner');
  const edgeSeamR = evalPenta2PieceRadius('edge', edgeHalf);
  const cornerSeamR = evalPenta2PieceRadius('corner', cornerHalf);
  const sideMarginDist = halfSeamGap + 0.024;
  const edgeSideInset = Math.asin(Math.min(0.9, sideMarginDist / edgeSeamR));
  const cornerSideInset = Math.asin(Math.min(0.9, sideMarginDist / cornerSeamR));
  const cornerSplit = 0.036;

  const sideGeos = {
    edge_U: makePenta2CurvedSideStickerGeo('edge', true, -edgeHalf + edgeSideInset, edgeHalf - edgeSideInset),
    edge_D: makePenta2CurvedSideStickerGeo('edge', false, -edgeHalf + edgeSideInset, edgeHalf - edgeSideInset),
    cornerL_U: makePenta2CurvedSideStickerGeo('corner', true, -cornerHalf + cornerSideInset, -cornerSplit),
    cornerR_U: makePenta2CurvedSideStickerGeo('corner', true, cornerSplit, cornerHalf - cornerSideInset),
    cornerL_D: makePenta2CurvedSideStickerGeo('corner', false, -cornerHalf + cornerSideInset, -cornerSplit),
    cornerR_D: makePenta2CurvedSideStickerGeo('corner', false, cornerSplit, cornerHalf - cornerSideInset),
  };
  geos.push(
    sideGeos.edge_U,
    sideGeos.edge_D,
    sideGeos.cornerL_U,
    sideGeos.cornerR_U,
    sideGeos.cornerL_D,
    sideGeos.cornerR_D,
  );

  const yAxis = new THREE.Vector3(0, 1, 0);

  for (const def of PENTA2_PIECES) {
    const isTop = def.layer === 'U';
    const alphaRad = THREE.MathUtils.degToRad(def.azimuthDeg);
    const pieceQuat = new THREE.Quaternion().setFromAxisAngle(yAxis, alphaRad);
    const key = `${def.kind}_${def.layer}` as keyof typeof bodyGeos;

    const pGroup = new THREE.Group();
    pGroup.quaternion.copy(pieceQuat);

    const bodyMesh = new THREE.Mesh(bodyGeos[key], bodyMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyMesh.userData.isBody = true;
    pGroup.add(bodyMesh);

    // 1. Cap sticker (U or D)
    const capSt = stickers[def.capSticker] ?? { color: def.capColor, opacity: 1 };
    const capMat = createStickerMaterial(capSt);
    mats.push(capMat);
    const capMesh = new THREE.Mesh(capGeos[key], capMat);
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    capMesh.renderOrder = 1;
    capMesh.userData = {
      stickerIndex: def.capSticker,
      faceId: def.capFaceId,
      baseOpacity: capSt.opacity,
    };
    applyStickerStateToMesh(capMesh, capSt);
    pGroup.add(capMesh);

    const rCap = def.kind === 'corner' ? 0.82 : 0.62;
    stickerMeshes[def.capSticker] = capMesh;
    stickerMeta[def.capSticker] = {
      index: def.capSticker,
      faceId: def.capFaceId,
      center: new THREE.Vector3(
        rCap * Math.sin(alphaRad),
        isTop ? H : -H,
        rCap * Math.cos(alphaRad),
      ),
      normal: new THREE.Vector3(0, isTop ? 1 : -1, 0),
      right: new THREE.Vector3(Math.cos(alphaRad), 0, -Math.sin(alphaRad)),
      up: new THREE.Vector3(
        (isTop ? -1 : 1) * Math.sin(alphaRad),
        0,
        (isTop ? -1 : 1) * Math.cos(alphaRad),
      ),
    };

    const ySide = isTop ? H * 0.5 : -H * 0.5;

    if (def.kind === 'edge') {
      // 2a. Small Edge: single curved side sticker
      const idx = def.sideSticker!;
      const faceId = def.sideFaceId!;
      const sideSt = stickers[idx] ?? { color: def.sideColor!, opacity: 1 };
      const sideMat = createStickerMaterial(sideSt);
      mats.push(sideMat);
      const sideMesh = new THREE.Mesh(
        isTop ? sideGeos.edge_U : sideGeos.edge_D,
        sideMat,
      );
      sideMesh.castShadow = true;
      sideMesh.receiveShadow = true;
      sideMesh.renderOrder = 1;
      sideMesh.userData = {
        stickerIndex: idx,
        faceId,
        baseOpacity: sideSt.opacity,
      };
      applyStickerStateToMesh(sideMesh, sideSt);
      pGroup.add(sideMesh);

      const rSide = evalPenta2PieceRadius('edge', 0);
      const nVec = PENTA2_SIDE_NORMALS[faceId].clone();
      stickerMeshes[idx] = sideMesh;
      stickerMeta[idx] = {
        index: idx,
        faceId,
        center: new THREE.Vector3(
          rSide * Math.sin(alphaRad),
          ySide,
          rSide * Math.cos(alphaRad),
        ),
        normal: nVec,
        right: new THREE.Vector3(nVec.z, 0, -nVec.x),
        up: new THREE.Vector3(0, 1, 0),
      };
    } else {
      // 2b. Big Corner: two adjacent curved side stickers meeting at the rounded corner apex
      const leftIdx = def.leftSideSticker!;
      const leftFace = def.leftSideFaceId!;
      const leftSt = stickers[leftIdx] ?? { color: def.leftSideColor!, opacity: 1 };
      const leftMat = createStickerMaterial(leftSt);
      mats.push(leftMat);
      const leftMesh = new THREE.Mesh(
        isTop ? sideGeos.cornerL_U : sideGeos.cornerL_D,
        leftMat,
      );
      leftMesh.castShadow = true;
      leftMesh.receiveShadow = true;
      leftMesh.renderOrder = 1;
      leftMesh.userData = {
        stickerIndex: leftIdx,
        faceId: leftFace,
        baseOpacity: leftSt.opacity,
      };
      applyStickerStateToMesh(leftMesh, leftSt);
      pGroup.add(leftMesh);

      const halfAngle = cornerHalf * 0.5;
      const aLeft = alphaRad - halfAngle;
      const rLeft = evalPenta2PieceRadius('corner', -halfAngle);
      const nLeft = PENTA2_SIDE_NORMALS[leftFace].clone();
      stickerMeshes[leftIdx] = leftMesh;
      stickerMeta[leftIdx] = {
        index: leftIdx,
        faceId: leftFace,
        center: new THREE.Vector3(
          rLeft * Math.sin(aLeft),
          ySide,
          rLeft * Math.cos(aLeft),
        ),
        normal: nLeft,
        right: new THREE.Vector3(nLeft.z, 0, -nLeft.x),
        up: new THREE.Vector3(0, 1, 0),
      };

      const rightIdx = def.rightSideSticker!;
      const rightFace = def.rightSideFaceId!;
      const rightSt = stickers[rightIdx] ?? { color: def.rightSideColor!, opacity: 1 };
      const rightMat = createStickerMaterial(rightSt);
      mats.push(rightMat);
      const rightMesh = new THREE.Mesh(
        isTop ? sideGeos.cornerR_U : sideGeos.cornerR_D,
        rightMat,
      );
      rightMesh.castShadow = true;
      rightMesh.receiveShadow = true;
      rightMesh.renderOrder = 1;
      rightMesh.userData = {
        stickerIndex: rightIdx,
        faceId: rightFace,
        baseOpacity: rightSt.opacity,
      };
      applyStickerStateToMesh(rightMesh, rightSt);
      pGroup.add(rightMesh);

      const aRight = alphaRad + halfAngle;
      const rRight = evalPenta2PieceRadius('corner', halfAngle);
      const nRight = PENTA2_SIDE_NORMALS[rightFace].clone();
      stickerMeshes[rightIdx] = rightMesh;
      stickerMeta[rightIdx] = {
        index: rightIdx,
        faceId: rightFace,
        center: new THREE.Vector3(
          rRight * Math.sin(aRight),
          ySide,
          rRight * Math.cos(aRight),
        ),
        normal: nRight,
        right: new THREE.Vector3(nRight.z, 0, -nRight.x),
        up: new THREE.Vector3(0, 1, 0),
      };
    }

    const rPiece = def.kind === 'corner' ? 0.85 : 0.68;
    group.add(pGroup);
    movablePieces.push({
      mesh: pGroup,
      center: new THREE.Vector3(
        rPiece * Math.sin(alphaRad),
        ySide,
        rPiece * Math.cos(alphaRad),
      ),
      homePosition: new THREE.Vector3(0, 0, 0),
      homeQuaternion: pieceQuat.clone(),
    });
  }

  return { group, stickerMeshes, stickerMeta, movablePieces };
}

export function buildPuzzleModel(
  puzzleType: PuzzleType,
  stickers: StickerState[],
  fisherPoses?: FisherPiecePose[],
  sq1State?: Sq1State,
  ivyParity: IvyParity = 0,
): BuiltPuzzle {
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];

  let built: {
    group: THREE.Group;
    stickerMeshes: THREE.Mesh[];
    stickerMeta: StickerGeoMeta[];
    movablePieces: MovablePiece[];
    fisherPieceGroups?: FisherPieceGroupRef[];
    sq1PieceGroups?: Sq1PieceGroupRef[];
    ivyParityVariants?: [IvyParityVariant, IvyParityVariant];
  };

  switch (puzzleType) {
    case '2x2':
      built = buildCuboid(2, 2, 2, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '3x3':
      built = buildCuboid(3, 3, 3, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '4x4':
      built = buildCuboid(4, 4, 4, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '5x5':
      built = buildCuboid(5, 5, 5, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '6x6':
      built = buildCuboid(6, 6, 6, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '7x7':
      built = buildCuboid(7, 7, 7, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '2x2x3':
      built = buildCuboid(2, 3, 2, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '3x3x2':
      built = buildCuboid(3, 2, 3, stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'arrow3x3':
      built = buildCuboid(3, 3, 3, stickers, geometriesToDispose, materialsToDispose, true);
      break;
    case 'skewb':
      built = buildSkewb(stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'fisher':
      built = buildFisherCube(
        stickers,
        geometriesToDispose,
        materialsToDispose,
        fisherPoses,
      );
      break;
    case 'ivy':
      built = buildIvyCube(stickers, geometriesToDispose, materialsToDispose, ivyParity);
      break;
    case 'pyraminx':
      built = buildPyraminx(stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'fto':
      built = buildFTO(stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'dino':
      built = buildDinoCube(stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'megaminx':
      built = buildMegaminx(stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'sq1':
      built = buildSq1(stickers, geometriesToDispose, materialsToDispose, sq1State);
      break;
    case 'penta2':
      built = buildPenta2(stickers, geometriesToDispose, materialsToDispose);
      break;
  }

  const dispose = () => {
    for (const g of geometriesToDispose) g.dispose();
    for (const m of materialsToDispose) m.dispose();
    const flatCache = built.group.userData.flatMatCache as
      | Map<THREE.Material, THREE.MeshBasicMaterial>
      | undefined;
    if (flatCache) {
      for (const fm of flatCache.values()) fm.dispose();
      flatCache.clear();
    }
  };

  return {
    group: built.group,
    stickerMeshes: built.stickerMeshes,
    stickerMeta: built.stickerMeta,
    movablePieces: built.movablePieces,
    fisherPieceGroups: built.fisherPieceGroups,
    sq1PieceGroups: built.sq1PieceGroups,
    ivyParityVariants: built.ivyParityVariants,
    dispose,
  };
}

const stickerMetaCache = new Map<PuzzleType, StickerGeoMeta[]>();
const ivyStickerMetaCache = new Map<IvyParity, StickerGeoMeta[]>();

export function getIvyStickerMeta(parity: IvyParity): StickerGeoMeta[] {
  const cached = ivyStickerMetaCache.get(parity);
  if (cached) return cached;
  const built = buildPuzzleModel('ivy', [], undefined, undefined, parity);
  const cloned = built.stickerMeta.map((m) => ({
    index: m.index,
    faceId: m.faceId,
    center: m.center.clone(),
    normal: m.normal.clone(),
    right: m.right.clone(),
    up: m.up.clone(),
  }));
  built.dispose();
  ivyStickerMetaCache.set(parity, cloned);
  return cloned;
}

export function getPuzzleStickerMeta(puzzleType: PuzzleType): StickerGeoMeta[] {
  const cached = stickerMetaCache.get(puzzleType);
  if (cached) return cached;
  const built = buildPuzzleModel(puzzleType, []);
  const cloned = built.stickerMeta.map((m) => ({
    index: m.index,
    faceId: m.faceId,
    center: m.center.clone(),
    normal: m.normal.clone(),
    right: m.right.clone(),
    up: m.up.clone(),
  }));
  built.dispose();
  stickerMetaCache.set(puzzleType, cloned);
  return cloned;
}
