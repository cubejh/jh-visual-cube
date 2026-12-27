import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  ArrowDirection,
  BodyStyle,
  FisherPiecePose,
  PuzzleType,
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

export interface BuiltPuzzle {
  group: THREE.Group;
  stickerMeshes: THREE.Mesh[];
  stickerMeta: StickerGeoMeta[];
  movablePieces: MovablePiece[];
  fisherPieceGroups?: FisherPieceGroupRef[];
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

function createBodyMaterial(bodyStyle: BodyStyle): THREE.MeshPhysicalMaterial {
  if (bodyStyle === 'white') {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#eef2f6'),
      roughness: 0.28,
      metalness: 0.02,
      clearcoat: 0.45,
      clearcoatRoughness: 0.18,
    });
  }
  if (bodyStyle === 'stickerless') {
    // Deep recessed primary/graphite seam shadow between colored caps
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#1a1d24'),
      roughness: 0.5,
      metalness: 0.05,
      clearcoat: 0.1,
    });
  }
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

function createStickerMaterial(state: StickerState, bodyStyle: BodyStyle): THREE.MeshPhysicalMaterial {
  const isStickerless = bodyStyle === 'stickerless';
  const hasArrow = state.arrow !== undefined && state.arrow !== null;
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hasArrow ? '#ffffff' : state.color),
    map: hasArrow ? getArrowCanvasTexture(state.color, state.arrow!) : null,
    roughness: isStickerless ? 0.18 : 0.15,
    metalness: 0.0,
    clearcoat: isStickerless ? 0.85 : 0.75,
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
): void {
  const mat = mesh.material as THREE.MeshPhysicalMaterial | THREE.MeshBasicMaterial;
  const hasArrow = state.arrow !== undefined && state.arrow !== null;
  const nextMap = hasArrow ? getArrowCanvasTexture(state.color, state.arrow!) : null;

  const isHidden = state.opacity <= 0.005;
  const isTransparent = state.opacity < 0.999;

  mesh.visible = true;
  mesh.castShadow = state.opacity > 0.35;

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
    m.opacity = isHidden ? 0 : state.opacity;
    m.depthWrite = !isTransparent;
  };

  syncMat(mat);
  const litPair = mat.userData?.litPair as THREE.MeshPhysicalMaterial | undefined;
  const flatPair = mat.userData?.flatPair as THREE.MeshBasicMaterial | undefined;
  if (litPair) syncMat(litPair);
  if (flatPair) syncMat(flatPair);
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
}

function makeBasisMatrix(right: THREE.Vector3, up: THREE.Vector3, normal: THREE.Vector3): THREE.Matrix4 {
  return new THREE.Matrix4().makeBasis(right, up, normal);
}

function buildCuboid(
  nx: number,
  ny: number,
  nz: number,
  bodyStyle: BodyStyle,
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

  const isStickerless = bodyStyle === 'stickerless';
  const cubieSize = isStickerless ? pitch * 0.92 : pitch * 0.962;
  const cubieRadius = isStickerless ? pitch * 0.11 : pitch * 0.115;

  const boxSegs = maxDim >= 5 ? 3 : 4;
  const cubieGeo = new RoundedBoxGeometry(cubieSize, cubieSize, cubieSize, boxSegs, cubieRadius);
  geometriesToDispose.push(cubieGeo);

  const bodyMat = createBodyMaterial(bodyStyle);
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

  const tileSize = isStickerless ? pitch * 0.875 : pitch * 0.77;
  const tileRadius = isStickerless ? pitch * 0.135 : pitch * 0.105;
  const tileShape = createRoundedSquareShape(tileSize, tileRadius);
  const tileDepth = isStickerless ? pitch * 0.042 : pitch * 0.02;
  const bevelT = isStickerless ? pitch * 0.032 : pitch * 0.015;
  const bevelS = isStickerless ? pitch * 0.028 : pitch * 0.014;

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

  const insetOffset = isStickerless ? pitch * 0.042 : pitch * 0.018;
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
        const mat = createStickerMaterial(st, bodyStyle);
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
  bodyStyle: BodyStyle,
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
  const isStickerless = bodyStyle === 'stickerless';

  const bodyMat = createBodyMaterial(bodyStyle);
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

  const chunkRadius = isStickerless ? half * 0.96 : half * 0.985;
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
  const tileOffset = chunkRadius + (isStickerless ? -0.015 : 0.002);
  let stickerIdx = 0;

  for (const frame of CUBE_FACE_FRAMES) {
    const polys = getSkewb5Regions2D(half - (isStickerless ? 0.045 : 0.07));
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

      const tileVerts = insetPolygon(poly, isStickerless ? 0.032 : 0.06);
      const tileShape = createRoundedPolygonShape(tileVerts, isStickerless ? 0.065 : 0.055);
      const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
        depth: isStickerless ? 0.042 : 0.022,
        bevelEnabled: true,
        bevelThickness: isStickerless ? 0.024 : 0.014,
        bevelSize: isStickerless ? 0.018 : 0.012,
        bevelSegments: 4,
        curveSegments: 8,
      });
      geometriesToDispose.push(tileGeo);

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st, bodyStyle);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeo, mat);
      mesh.position.copy(frame.normal).multiplyScalar(tileOffset - (isStickerless ? 0.025 : 0));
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
  bodyStyle: BodyStyle,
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
  const bodyMat = createBodyMaterial(bodyStyle);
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
        depth: 0.022,
        bevelEnabled: true,
        bevelThickness: 0.013,
        bevelSize: 0.011,
        bevelSegments: 4,
        curveSegments: 8,
      });
      geometriesToDispose.push(tileGeo);

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st, bodyStyle);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeo, mat);
      mesh.position.copy(frame.normal).multiplyScalar(tileOffset);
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
  bodyStyle: BodyStyle,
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
  const isStickerless = bodyStyle === 'stickerless';

  const bodyMat = createBodyMaterial(bodyStyle);
  const coreMat = createCoreMaterial();
  materialsToDispose.push(bodyMat, coreMat);

  // Spherical core seals center during 90° diagonal shapeshift turns
  const coreGeo = new THREE.SphereGeometry(half * 0.68, 24, 18);
  geometriesToDispose.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  const pieceMap = new Map<string, FisherPieceGroupRef>();
  const outerBound = isStickerless ? half * 0.96 : half * 0.985;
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
  const tileOffset = outerBound + (isStickerless ? -0.015 : 0.004);
  const polyHalf = half - (isStickerless ? 0.04 : 0.068);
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

      const tileVerts = insetPolygon(poly, isStickerless ? 0.028 : 0.052);
      const tileShape = createRoundedPolygonShape(tileVerts, isStickerless ? 0.06 : 0.048);
      const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
        depth: isStickerless ? 0.042 : 0.022,
        bevelEnabled: true,
        bevelThickness: isStickerless ? 0.022 : 0.014,
        bevelSize: isStickerless ? 0.016 : 0.012,
        bevelSegments: 4,
        curveSegments: 8,
      });
      geometriesToDispose.push(tileGeo);

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st, bodyStyle);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeo, mat);
      mesh.position.copy(frame.normal).multiplyScalar(tileOffset - (isStickerless ? 0.024 : 0));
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

function buildIvyCube(
  bodyStyle: BodyStyle,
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
  const isStickerless = bodyStyle === 'stickerless';
  const bodySize = isStickerless ? size * 0.945 : size * 0.985;

  const bodyMat = createBodyMaterial(bodyStyle);
  const coreMat = createCoreMaterial();
  materialsToDispose.push(bodyMat, coreMat);

  // Spherical inner core seals deep seam gaps during 120° corner turns without frozen cube corners
  const coreGeo = new THREE.SphereGeometry(half * 0.84, 28, 20);
  geometriesToDispose.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  // Diagonal orientation per face so 4 tetrahedral corners (UFL, UBR, DFR, DBL) are rotating wing corners
  const diagMap: Record<string, 'BL-TR' | 'TL-BR'> = {
    U: 'TL-BR',
    R: 'TL-BR',
    F: 'BL-TR',
    D: 'TL-BR',
    L: 'TL-BR',
    B: 'BL-TR',
  };

  const margin = isStickerless ? 0.08 : 0.14;
  const gap = isStickerless ? 0.055 : 0.11;
  const depth = isStickerless ? 0.34 : 0.032;
  const bevelT = isStickerless ? 0.04 : 0.02;
  const bevelS = isStickerless ? 0.028 : 0.016;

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
  const tileOffset = isStickerless ? bodySize / 2 - depth + 0.025 : bodySize / 2 + 0.022;
  const centerRadius = bodySize / 2 + 0.022;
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
      group.add(pieceGrp);

      if (!isStickerless) {
        const sMesh = new THREE.Mesh(shellGeos[i], bodyMat);
        sMesh.position.copy(frame.normal).multiplyScalar(shellOffset);
        sMesh.quaternion.copy(faceQuat);
        sMesh.castShadow = true;
        sMesh.receiveShadow = true;
        pieceGrp.add(sMesh);
      }

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st, bodyStyle);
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

  return { group, stickerMeshes, stickerMeta, movablePieces };
}

function buildPyraminx(
  bodyStyle: BodyStyle,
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
  const isStickerless = bodyStyle === 'stickerless';

  const bodyMat = createBodyMaterial(bodyStyle);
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

    const tileInset = (isStickerless ? 0.036 : 0.068) * stickerScale;
    const tileCornerR = (isStickerless ? 0.075 : 0.065) * stickerScale;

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
        depth: isStickerless ? 0.045 : 0.024,
        bevelEnabled: true,
        bevelThickness: isStickerless ? 0.026 : 0.015,
        bevelSize: isStickerless ? 0.02 : 0.013,
        bevelSegments: 4,
        curveSegments: 8,
      });
      geometriesToDispose.push(tileGeo);

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st, bodyStyle);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeo, mat);
      mesh.position.copy(faceCenter).addScaledVector(normal, isStickerless ? -0.02 : 0.008);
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
  bodyStyle: BodyStyle,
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
  const isStickerless = bodyStyle === 'stickerless';

  const bodyMat = createBodyMaterial(bodyStyle);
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
  const tileInset = (isStickerless ? 0.032 : 0.068) * scaleFactor;
  const tileCornerR = (isStickerless ? 0.075 : 0.065) * scaleFactor;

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
        depth: (isStickerless ? 0.042 : 0.024) * scaleFactor,
        bevelEnabled: true,
        bevelThickness: (isStickerless ? 0.024 : 0.015) * scaleFactor,
        bevelSize: (isStickerless ? 0.018 : 0.013) * scaleFactor,
        bevelSegments: 4,
        curveSegments: 8,
      });
      geometriesToDispose.push(tileGeo);

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st, bodyStyle);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeo, mat);
      mesh.position
        .copy(faceCenter)
        .addScaledVector(normal, (isStickerless ? -0.02 : 0.002) * scaleFactor);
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
  bodyStyle: BodyStyle,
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
  const isStickerless = bodyStyle === 'stickerless';

  const bodyMat = createBodyMaterial(bodyStyle);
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
    if (!isStickerless) {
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
    }

    const tilePoly = insetPolygon(poly, isStickerless ? 0.022 : 0.048);
    const tileShape = createRoundedPolygonShape(tilePoly, isStickerless ? 0.055 : 0.045);
    const tg = new THREE.ExtrudeGeometry(tileShape, {
      depth: isStickerless ? 0.075 : 0.022,
      bevelEnabled: true,
      bevelThickness: isStickerless ? 0.04 : 0.015,
      bevelSize: isStickerless ? 0.024 : 0.012,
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

      if (!isStickerless) {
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
      }

      const st = stickers[stickerIdx] ?? { color: '#F8FAFC', opacity: 1 };
      const mat = createStickerMaterial(st, bodyStyle);
      materialsToDispose.push(mat);

      const mesh = new THREE.Mesh(tileGeos[i], mat);
      mesh.position.copy(normal).multiplyScalar(isStickerless ? inradius - 0.045 : inradius + 0.022);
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

export function buildPuzzleModel(
  puzzleType: PuzzleType,
  bodyStyle: BodyStyle,
  stickers: StickerState[],
  fisherPoses?: FisherPiecePose[],
): BuiltPuzzle {
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];

  let built: {
    group: THREE.Group;
    stickerMeshes: THREE.Mesh[];
    stickerMeta: StickerGeoMeta[];
    movablePieces: MovablePiece[];
    fisherPieceGroups?: FisherPieceGroupRef[];
  };

  switch (puzzleType) {
    case '2x2':
      built = buildCuboid(2, 2, 2, bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '3x3':
      built = buildCuboid(3, 3, 3, bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '4x4':
      built = buildCuboid(4, 4, 4, bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '5x5':
      built = buildCuboid(5, 5, 5, bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '6x6':
      built = buildCuboid(6, 6, 6, bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '7x7':
      built = buildCuboid(7, 7, 7, bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '2x2x3':
      built = buildCuboid(2, 3, 2, bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case '3x3x2':
      built = buildCuboid(3, 2, 3, bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'arrow3x3':
      built = buildCuboid(3, 3, 3, bodyStyle, stickers, geometriesToDispose, materialsToDispose, true);
      break;
    case 'skewb':
      built = buildSkewb(bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'fisher':
      built = buildFisherCube(
        bodyStyle,
        stickers,
        geometriesToDispose,
        materialsToDispose,
        fisherPoses,
      );
      break;
    case 'ivy':
      built = buildIvyCube(bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'pyraminx':
      built = buildPyraminx(bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'fto':
      built = buildFTO(bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'dino':
      built = buildDinoCube(bodyStyle, stickers, geometriesToDispose, materialsToDispose);
      break;
    case 'megaminx':
      built = buildMegaminx(bodyStyle, stickers, geometriesToDispose, materialsToDispose);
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
    dispose,
  };
}

const stickerMetaCache = new Map<PuzzleType, StickerGeoMeta[]>();

export function getPuzzleStickerMeta(puzzleType: PuzzleType): StickerGeoMeta[] {
  const cached = stickerMetaCache.get(puzzleType);
  if (cached) return cached;
  const built = buildPuzzleModel(puzzleType, 'black', []);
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
