import * as THREE from 'three';

/**
 * Create a 2D THREE.Shape from convex polygon vertices (CCW) with smooth rounded corners.
 */
export function createRoundedPolygonShape(
  vertices: THREE.Vector2[],
  cornerRadius: number,
): THREE.Shape {
  const shape = new THREE.Shape();
  const n = vertices.length;
  if (n < 3) return shape;

  // Compute safe corner radius per vertex so adjacent fillets never overlap
  const starts: THREE.Vector2[] = [];
  const ends: THREE.Vector2[] = [];

  for (let i = 0; i < n; i++) {
    const prev = vertices[(i - 1 + n) % n];
    const curr = vertices[i];
    const next = vertices[(i + 1) % n];

    const vPrev = new THREE.Vector2().subVectors(prev, curr);
    const vNext = new THREE.Vector2().subVectors(next, curr);
    const lenPrev = vPrev.length();
    const lenNext = vNext.length();

    const maxR = Math.min(lenPrev, lenNext) * 0.42;
    const r = Math.min(cornerRadius, maxR);

    vPrev.normalize().multiplyScalar(r);
    vNext.normalize().multiplyScalar(r);

    starts.push(new THREE.Vector2().addVectors(curr, vPrev));
    ends.push(new THREE.Vector2().addVectors(curr, vNext));
  }

  shape.moveTo(starts[0].x, starts[0].y);
  for (let i = 0; i < n; i++) {
    const curr = vertices[i];
    const end = ends[i];
    const nextStart = starts[(i + 1) % n];
    shape.quadraticCurveTo(curr.x, curr.y, end.x, end.y);
    shape.lineTo(nextStart.x, nextStart.y);
  }
  shape.closePath();
  return shape;
}

/**
 * Create a rounded square centered at (0, 0).
 */
export function createRoundedSquareShape(
  size: number,
  cornerRadius: number,
): THREE.Shape {
  const h = size / 2;
  return createRoundedPolygonShape(
    [
      new THREE.Vector2(-h, -h),
      new THREE.Vector2(h, -h),
      new THREE.Vector2(h, h),
      new THREE.Vector2(-h, h),
    ],
    cornerRadius,
  );
}

/**
 * Evaluate quadratic bezier and unit normal at t in [0, 1].
 */
function evalQuadBezier(
  p0: THREE.Vector2,
  p1: THREE.Vector2,
  p2: THREE.Vector2,
  t: number,
): { pos: THREE.Vector2; normal: THREE.Vector2 } {
  const u = 1 - t;
  const x = u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x;
  const y = u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y;

  const dx = 2 * u * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
  const dy = 2 * u * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
  const len = Math.hypot(dx, dy) || 1;
  // Left-hand normal
  const normal = new THREE.Vector2(-dy / len, dx / len);
  return { pos: new THREE.Vector2(x, y), normal };
}

/**
 * Build the 3 curved shapes (wingA, leaf, wingB) of an Ivy Cube face
 * within [-half, half]^2.
 */
export function createIvyFaceShapes(
  faceSize: number,
  gap: number,
  margin: number,
  diag: 'BL-TR' | 'TL-BR',
): { wingA: THREE.Shape; leaf: THREE.Shape; wingB: THREE.Shape } {
  const h = faceSize / 2 - margin;
  const bulge = faceSize * 0.37;
  const steps = 18;
  const halfGap = gap / 2;

  // Base diagonal runs from (-h, -h) to (+h, +h) for BL-TR
  const pStart = new THREE.Vector2(-h, -h);
  const pEnd = new THREE.Vector2(h, h);
  const ctrlUpper = new THREE.Vector2(-bulge, bulge);
  const ctrlLower = new THREE.Vector2(bulge, -bulge);

  const transformPt = (v: THREE.Vector2): THREE.Vector2 => {
    if (diag === 'BL-TR') return v;
    // Mirror X to get TL-BR
    return new THREE.Vector2(-v.x, v.y);
  };

  // Sample upper arc (from pStart -> pEnd, normal points toward (-h, +h))
  // and lower arc (from pStart -> pEnd, normal points toward (-h, +h) too, so flip for lower)
  const leafTopPts: THREE.Vector2[] = [];
  const leafBotPts: THREE.Vector2[] = [];
  const wingTopPts: THREE.Vector2[] = [];
  const wingBotPts: THREE.Vector2[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = 0.04 + (i / steps) * 0.92; // slight trim at sharp tips for realistic rounded leaf ends
    const u = evalQuadBezier(pStart, ctrlUpper, pEnd, t);
    // For pStart=(-h,-h)->pEnd=(h,h), left-hand normal points toward (-h, +h)
    leafTopPts.push(
      u.pos.clone().addScaledVector(u.normal, -halfGap).clampScalar(-h, h),
    );
    wingTopPts.push(
      u.pos.clone().addScaledVector(u.normal, halfGap).clampScalar(-h, h),
    );

    const l = evalQuadBezier(pStart, ctrlLower, pEnd, t);
    leafBotPts.push(
      l.pos.clone().addScaledVector(l.normal, halfGap).clampScalar(-h, h),
    );
    wingBotPts.push(
      l.pos.clone().addScaledVector(l.normal, -halfGap).clampScalar(-h, h),
    );
  }

  // Leaf shape (CCW)
  const leafRaw: THREE.Vector2[] = [
    ...leafBotPts,
    ...leafTopPts.slice().reverse(),
  ].map(transformPt);
  if (diag === 'TL-BR') leafRaw.reverse();
  const leaf = new THREE.Shape(leafRaw);
  leaf.closePath();

  // Wing A: corner (-h, +h) for BL-TR, or (+h, +h) for TL-BR
  const cornerA = new THREE.Vector2(-h, h);
  const wingARaw = [cornerA, ...wingTopPts].map(transformPt);
  if (diag === 'TL-BR') wingARaw.reverse();
  const wingA = new THREE.Shape(wingARaw);
  wingA.closePath();

  // Wing B: corner (+h, -h) for BL-TR, or (-h, -h) for TL-BR
  const cornerB = new THREE.Vector2(h, -h);
  const wingBRaw = [cornerB, ...wingBotPts.slice().reverse()].map(transformPt);
  if (diag === 'TL-BR') wingBRaw.reverse();
  const wingB = new THREE.Shape(wingBRaw);
  wingB.closePath();

  return { wingA, leaf, wingB };
}

/**
 * Subdivide an equilateral triangle (vTop, vLeft, vRight in 2D local space)
 * into 9 sub-triangles (1 + 3 + 5), matching standard Pyraminx / FTO indexing.
 */
export function getTriangle9SubFaces2D(
  vTop: THREE.Vector2,
  vLeft: THREE.Vector2,
  vRight: THREE.Vector2,
): [THREE.Vector2, THREE.Vector2, THREE.Vector2][] {
  const n = 3;
  const grid: THREE.Vector2[][] = [];
  for (let r = 0; r <= n; r++) {
    const row: THREE.Vector2[] = [];
    for (let c = 0; c <= r; c++) {
      // Barycentric coordinates
      const wTop = (n - r) / n;
      const wRight = c / n;
      const wLeft = (r - c) / n;
      row.push(
        new THREE.Vector2(
          vTop.x * wTop + vLeft.x * wLeft + vRight.x * wRight,
          vTop.y * wTop + vLeft.y * wLeft + vRight.y * wRight,
        ),
      );
    }
    grid.push(row);
  }

  const tris: [THREE.Vector2, THREE.Vector2, THREE.Vector2][] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c <= r; c++) {
      // Upward sub-triangle
      tris.push([grid[r][c], grid[r + 1][c], grid[r + 1][c + 1]]);
      // Downward sub-triangle between this and next
      if (c < r) {
        tris.push([grid[r][c], grid[r + 1][c + 1], grid[r][c + 1]]);
      }
    }
  }
  return tris;
}

/**
 * Shrink a 2D polygon radially toward its centroid by `inset` distance.
 */
export function insetPolygon(
  verts: THREE.Vector2[],
  inset: number,
): THREE.Vector2[] {
  const cx = verts.reduce((s, v) => s + v.x, 0) / verts.length;
  const cy = verts.reduce((s, v) => s + v.y, 0) / verts.length;
  const center = new THREE.Vector2(cx, cy);

  // Use edge-normal offset for uniform gap width around all edges
  const n = verts.length;
  const offsetLines: { p: THREE.Vector2; d: THREE.Vector2 }[] = [];
  for (let i = 0; i < n; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % n];
    const edge = new THREE.Vector2().subVectors(b, a).normalize();
    // Inward normal for CCW polygon
    const inward = new THREE.Vector2(-edge.y, edge.x);
    // Verify inward points toward centroid
    if (inward.dot(new THREE.Vector2().subVectors(center, a)) < 0) {
      inward.negate();
    }
    offsetLines.push({
      p: a.clone().addScaledVector(inward, inset),
      d: edge,
    });
  }

  const out: THREE.Vector2[] = [];
  for (let i = 0; i < n; i++) {
    const l1 = offsetLines[(i - 1 + n) % n];
    const l2 = offsetLines[i];
    const denom = l1.d.x * l2.d.y - l1.d.y * l2.d.x;
    if (Math.abs(denom) < 1e-6) {
      out.push(verts[i].clone());
      continue;
    }
    const diff = new THREE.Vector2().subVectors(l2.p, l1.p);
    const t = (diff.x * l2.d.y - diff.y * l2.d.x) / denom;
    out.push(l1.p.clone().addScaledVector(l1.d, t));
  }
  return out;
}

/**
 * Partition a regular pentagon of circumradius `R` into 11 2D polygons:
 * [0]: Center pentagon
 * [1..5]: 5 edge trapezoids
 * [6..10]: 5 corner kites
 */
export function getMegaminx11Regions2D(R: number): THREE.Vector2[][] {
  // Vertices at angles 90° + k * 72°? Let's put flat edge at bottom (-Y) so vertex 0 is top (+Y = 90°)!
  // Wait: if flat edge is at bottom (-Y), angle to vertices are 90° + k*72° -> k=0 is top (0, R),
  // k=2 and k=3 form flat bottom edge!
  const outerVerts: THREE.Vector2[] = [];
  for (let k = 0; k < 5; k++) {
    const a = Math.PI / 2 - (k * 2 * Math.PI) / 5; // clockwise from top; let's make CCW:
    outerVerts.push(new THREE.Vector2(Math.cos(a) * R, Math.sin(a) * R));
  }
  // Reverse to make CCW (except index 0 stays top)
  const vCCW = [outerVerts[0], outerVerts[4], outerVerts[3], outerVerts[2], outerVerts[1]];

  const rInner = R * 0.44;
  const innerVerts = vCCW.map((v) => v.clone().multiplyScalar(rInner / R));

  // Cut points along each outer edge at fraction `cutFrac` from each vertex
  const cutFrac = 0.34;
  const edgePtsA: THREE.Vector2[] = []; // near vCCW[i]
  const edgePtsB: THREE.Vector2[] = []; // near vCCW[(i+1)%5]
  for (let i = 0; i < 5; i++) {
    const a = vCCW[i];
    const b = vCCW[(i + 1) % 5];
    edgePtsA.push(new THREE.Vector2().lerpVectors(a, b, cutFrac));
    edgePtsB.push(new THREE.Vector2().lerpVectors(a, b, 1 - cutFrac));
  }

  const regions: THREE.Vector2[][] = [];
  // 0: Center pentagon
  regions.push(innerVerts);

  // 1..5: 5 Edge trapezoids (on edges 0..4)
  for (let i = 0; i < 5; i++) {
    const next = (i + 1) % 5;
    regions.push([
      innerVerts[i],
      edgePtsA[i],
      edgePtsB[i],
      innerVerts[next],
    ]);
  }

  // 6..10: 5 Corner kites (at vertices 0..4)
  for (let i = 0; i < 5; i++) {
    const prev = (i - 1 + 5) % 5;
    regions.push([
      vCCW[i],
      edgePtsB[prev],
      innerVerts[i],
      edgePtsA[i],
    ]);
  }

  return regions;
}

/**
 * Partition a Skewb face [-h, h]^2 into 5 CCW polygons:
 * [0: TL, 1: TR, 2: Center Diamond, 3: BL, 4: BR]
 */
export function getSkewb5Regions2D(h: number): THREE.Vector2[][] {
  return [
    [new THREE.Vector2(-h, h), new THREE.Vector2(-h, 0), new THREE.Vector2(0, h)],
    [new THREE.Vector2(h, h), new THREE.Vector2(0, h), new THREE.Vector2(h, 0)],
    [
      new THREE.Vector2(0, h),
      new THREE.Vector2(-h, 0),
      new THREE.Vector2(0, -h),
      new THREE.Vector2(h, 0),
    ],
    [new THREE.Vector2(-h, -h), new THREE.Vector2(0, -h), new THREE.Vector2(-h, 0)],
    [new THREE.Vector2(h, -h), new THREE.Vector2(h, 0), new THREE.Vector2(0, -h)],
  ];
}

/**
 * Partition Fisher Cube Top/Bottom face [-h, h]^2 by 45° cuts u+v=±c, u-v=±c.
 * Returns 9 CCW polygons [0..8] in top-to-bottom, left-to-right layout.
 */
export function getFisherTop9Regions2D(h: number): THREE.Vector2[][] {
  const c = 0.56 * h;
  const s = h - c;

  const Td = new THREE.Vector2(0, c);
  const Ld = new THREE.Vector2(-c, 0);
  const Bd = new THREE.Vector2(0, -c);
  const Rd = new THREE.Vector2(c, 0);

  const TL = new THREE.Vector2(-s, h);
  const TR = new THREE.Vector2(s, h);
  const RT = new THREE.Vector2(h, s);
  const RB = new THREE.Vector2(h, -s);
  const BR = new THREE.Vector2(s, -h);
  const BL = new THREE.Vector2(-s, -h);
  const LB = new THREE.Vector2(-h, -s);
  const LT = new THREE.Vector2(-h, s);

  return [
    [new THREE.Vector2(-h, h), LT, Ld, Td, TL],
    [TL, Td, TR],
    [new THREE.Vector2(h, h), TR, Td, Rd, RT],
    [LT, LB, Ld],
    [Td, Ld, Bd, Rd],
    [RT, Rd, RB],
    [new THREE.Vector2(-h, -h), BL, Bd, Ld, LB],
    [BL, BR, Bd],
    [new THREE.Vector2(h, -h), RB, Rd, Bd, BR],
  ];
}

/**
 * Partition Fisher Cube Side face [-h, h]^2 into 3 rows x 3 asymmetric columns
 * matching the top/bottom edge cuts at ±s.
 */
export function getFisherSide9Regions2D(h: number): THREE.Vector2[][] {
  const c = 0.56 * h;
  const s = h - c;
  const xs = [-h, -s, s, h];
  const ys = [h, h / 3, -h / 3, -h];
  const regions: THREE.Vector2[][] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      regions.push([
        new THREE.Vector2(xs[col], ys[row + 1]),
        new THREE.Vector2(xs[col + 1], ys[row + 1]),
        new THREE.Vector2(xs[col + 1], ys[row]),
        new THREE.Vector2(xs[col], ys[row]),
      ]);
    }
  }
  return regions;
}

/**
 * Partition a Dino Cube (X-Cube) face [-h, h]^2 along both diagonals into 4 CCW triangles:
 * [0: Top (+Y), 1: Right (+X), 2: Bottom (-Y), 3: Left (-X)]
 */
export function getDino4Regions2D(h: number): THREE.Vector2[][] {
  const c = new THREE.Vector2(0, 0);
  const tl = new THREE.Vector2(-h, h);
  const tr = new THREE.Vector2(halfOr(h), h);
  const br = new THREE.Vector2(h, -h);
  const bl = new THREE.Vector2(-h, -h);
  return [
    [c, tr, tl],
    [c, br, tr],
    [c, bl, br],
    [c, tl, bl],
  ];
}

function halfOr(v: number): number {
  return v;
}


