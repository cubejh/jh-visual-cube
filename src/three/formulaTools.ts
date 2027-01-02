import * as THREE from 'three';
import { FtoOrientationMode, PuzzleType } from '../types/puzzle';
import { getPuzzleMoves, TurnMoveSpec } from './puzzleMoves';

export type FormulaMirrorAxis = 'lr' | 'fb';

const TAU = Math.PI * 2;

function normalizeAngleRad(angle: number): number {
  let a = angle % TAU;
  if (a > Math.PI + 1e-6) a -= TAU;
  if (a <= -Math.PI + 1e-6) a += TAU;
  return a;
}

function normalizeSq1Step(n: number): number {
  const r = ((n % 12) + 12) % 12;
  return r > 6 ? r - 12 : r;
}

function normalizeAlgText(text: string): string {
  return text
    .replace(/[’‘′`]/g, "'")
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[［【]/g, '[')
    .replace(/[］】]/g, ']')
    .replace(/[｛]/g, '{')
    .replace(/[｝]/g, '}')
    .replace(/[，]/g, ',')
    .replace(/[／]/g, '/')
    .replace(/[−–—－]/g, '-');
}

interface MoveLookup {
  all: TurnMoveSpec[];
  byExact: Map<string, TurnMoveSpec>;
  byLower: Map<string, TurnMoveSpec>;
}

function buildMoveLookup(
  puzzleType: PuzzleType,
  ftoMode: FtoOrientationMode,
): MoveLookup {
  const all = getPuzzleMoves(puzzleType, ftoMode).filter(
    (m) => !m.targetFtoMode,
  );
  const byExact = new Map<string, TurnMoveSpec>();
  const byLower = new Map<string, TurnMoveSpec>();
  for (const m of all) {
    byExact.set(m.id, m);
    if (!byLower.has(m.id.toLowerCase())) {
      byLower.set(m.id.toLowerCase(), m);
    }
  }
  return { all, byExact, byLower };
}

function resolveSingleMoveSpec(
  lookup: MoveLookup,
  token: string,
): { spec: TurnMoveSpec; modifier: '' | "'" | '2' | "2'"; explicitDouble: boolean } | null {
  const direct = lookup.byExact.get(token) ?? lookup.byLower.get(token.toLowerCase());
  if (direct) {
    const isDouble = direct.id.endsWith("2'") || direct.id.endsWith('2');
    const mod: '' | "'" | '2' | "2'" = direct.id.endsWith("2'")
      ? "2'"
      : direct.id.endsWith('2')
        ? '2'
        : direct.id.endsWith("'")
          ? "'"
          : '';
    return { spec: direct, modifier: mod, explicitDouble: isDouble };
  }
  if (token.length > 2 && token.endsWith("2'")) {
    const base = token.slice(0, -2);
    const basePrime =
      lookup.byExact.get(`${base}'`) ?? lookup.byLower.get(`${base}'`.toLowerCase());
    if (basePrime) {
      return {
        spec: {
          ...basePrime,
          angle: basePrime.angle * 2,
          axis: basePrime.axis.clone(),
          pivot: basePrime.pivot.clone(),
        },
        modifier: "2'",
        explicitDouble: true,
      };
    }
    const baseMove =
      lookup.byExact.get(base) ?? lookup.byLower.get(base.toLowerCase());
    if (baseMove) {
      return {
        spec: {
          ...baseMove,
          angle: baseMove.angle * 2,
          axis: baseMove.axis.clone(),
          pivot: baseMove.pivot.clone(),
        },
        modifier: "2'",
        explicitDouble: true,
      };
    }
  }
  if (token.length > 1 && token.endsWith('2')) {
    const base = token.slice(0, -1);
    const baseMove =
      lookup.byExact.get(base) ?? lookup.byLower.get(base.toLowerCase());
    if (baseMove) {
      return {
        spec: {
          ...baseMove,
          angle: baseMove.angle * 2,
          axis: baseMove.axis.clone(),
          pivot: baseMove.pivot.clone(),
        },
        modifier: '2',
        explicitDouble: true,
      };
    }
  }
  return null;
}

function sameSliceRange(
  a: TurnMoveSpec,
  b: TurnMoveSpec,
  axisSign: 1 | -1,
): boolean {
  const minA = axisSign === 1 ? a.minDot : -a.maxDot;
  const maxA = axisSign === 1 ? a.maxDot : -a.minDot;
  return Math.abs(minA - b.minDot) < 0.08 && Math.abs(maxA - b.maxDot) < 0.08;
}

function isSameIsRotation(a: TurnMoveSpec, b: TurnMoveSpec): boolean {
  return Boolean(a.isRotation) === Boolean(b.isRotation);
}

/**
 * Find the canonical move token in `lookup` matching a transformed axis, angle, and slice range.
 */
function findMatchingMoveId(
  lookup: MoveLookup,
  targetAxis: THREE.Vector3,
  targetAngle: number,
  sourceSpec: TurnMoveSpec,
  preferDouble: boolean,
  preferPrimeDouble: boolean,
): string | null {
  const normAxis = targetAxis.clone().normalize();
  const normAngle = normalizeAngleRad(targetAngle);
  const isHalfTurn = Math.abs(Math.abs(normAngle) - Math.PI) < 0.05;

  // Prefer matching exact move specs first (including exact 2 / 2' moves like Megaminx or 3x3 R2)
  let bestId: string | null = null;
  let bestScore = Infinity;

  for (const cand of lookup.all) {
    if (!isSameIsRotation(sourceSpec, cand)) continue;
    const dot = normAxis.dot(cand.axis);
    if (Math.abs(Math.abs(dot) - 1) > 1e-3) continue;
    const axisSign: 1 | -1 = dot >= 0 ? 1 : -1;
    if (!sameSliceRange(sourceSpec, cand, axisSign)) continue;

    const candAngle = normalizeAngleRad(cand.angle * axisSign);
    const angleDiff = Math.abs(normalizeAngleRad(candAngle - normAngle));
    if (angleDiff > 0.05) continue;

    const candIs2p = cand.id.endsWith("2'");
    const candIs2 = !candIs2p && cand.id.endsWith('2');
    const candIsPrime = cand.id.endsWith("'");
    const candIsLower = /^[a-z]/.test(cand.id) && !cand.isRotation;
    const srcIsLower = /^[a-z]/.test(sourceSpec.id) && !sourceSpec.isRotation;
    const srcIsWideW = /w['2]*$/.test(sourceSpec.id);
    const candIsWideW = /w['2]*$/.test(cand.id);

    let score = angleDiff * 100;
    if (candIsLower !== srcIsLower) score += 2;
    if (candIsWideW !== srcIsWideW) score += 2;
    if (preferDouble && isHalfTurn) {
      if (preferPrimeDouble && candIs2p) score -= 1;
      else if (!preferPrimeDouble && candIs2) score -= 1;
      else if (candIs2p) score += 0.3;
    } else if (candIs2p) {
      score += 0.4;
    } else if (candIsPrime && isHalfTurn) {
      score += 0.5;
    }

    if (score < bestScore) {
      bestScore = score;
      bestId = cand.id;
    }
  }

  if (bestId) return bestId;

  // If no explicit double move exists in lookup (e.g. a puzzle where `R2` is expanded from `R`),
  // match the half-angle base move and append `2` or `2'`.
  if (isHalfTurn || preferDouble) {
    const halfAngle = targetAngle / 2;
    const baseMatch = findMatchingMoveId(
      lookup,
      normAxis,
      halfAngle,
      sourceSpec,
      false,
      false,
    );
    if (baseMatch) {
      const stripped = baseMatch.replace(/'$/, '');
      if (preferPrimeDouble && baseMatch.endsWith("'")) {
        return `${stripped}2'`;
      }
      return `${stripped}2`;
    }
  }

  return null;
}

type TokenNode =
  | { type: 'move'; raw: string }
  | { type: 'slash' }
  | { type: 'group'; open: string; close: string; repeat: string; children: TokenNode[] };

function parseTokenTree(
  normalized: string,
  isolateSlash: boolean,
): TokenNode[] {
  const regex = isolateSlash
    ? /\/|[()[\]{}]|[^\s,()[\]{}/]+/g
    : /[()[\]{}]|[^\s,()[\]{}]+/g;
  const frames: { open: string; close: string; children: TokenNode[] }[] = [
    { open: '', close: '', children: [] },
  ];

  const matchingClose = (open: string) =>
    open === '(' ? ')' : open === '[' ? ']' : '}';

  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalized)) !== null) {
    const raw = match[0];
    if (isolateSlash && raw === '/') {
      frames[frames.length - 1].children.push({ type: 'slash' });
      continue;
    }
    if (raw === '(' || raw === '[' || raw === '{') {
      frames.push({ open: raw, close: matchingClose(raw), children: [] });
      continue;
    }
    if (raw === ')' || raw === ']' || raw === '}') {
      let repeat = '';
      const tail = normalized.slice(regex.lastIndex);
      const repMatch = tail.match(/^([×*]?\d+)(?=[\s,()[\]{}/]|$)/);
      if (repMatch) {
        repeat = repMatch[1];
        regex.lastIndex += repMatch[0].length;
      }
      if (frames.length > 1) {
        const frame = frames.pop()!;
        frames[frames.length - 1].children.push({
          type: 'group',
          open: frame.open,
          close: frame.close,
          repeat,
          children: frame.children,
        });
      }
      continue;
    }
    frames[frames.length - 1].children.push({ type: 'move', raw });
  }

  while (frames.length > 1) {
    const leftover = frames.pop()!;
    frames[frames.length - 1].children.push(...leftover.children);
  }

  return frames[0].children;
}

function formatTokenTree(nodes: TokenNode[]): string {
  const parts: string[] = [];
  for (const node of nodes) {
    if (node.type === 'slash') {
      parts.push('/');
    } else if (node.type === 'move') {
      parts.push(node.raw);
    } else {
      const inner = formatTokenTree(node.children);
      if (inner) {
        parts.push(`${node.open}${inner}${node.close}${node.repeat}`);
      }
    }
  }
  return parts.join(' ');
}

function invertSq1Text(text: string): string {
  const normalized = normalizeAlgText(text);
  const regex =
    /\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)|(-?\d+)\s*,\s*(-?\d+)|\/|[^\s/()[\]{}]+/g;
  const items: { kind: 'slash' | 'twist' | 'other'; u?: number; d?: number; raw: string }[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalized)) !== null) {
    const raw = match[0].trim();
    if (!raw) continue;
    if (raw === '/') {
      items.push({ kind: 'slash', raw: '/' });
      continue;
    }
    const uStr = match[1] ?? match[3];
    const dStr = match[2] ?? match[4];
    if (uStr !== undefined && dStr !== undefined) {
      const u = normalizeSq1Step(parseInt(uStr, 10));
      const d = normalizeSq1Step(parseInt(dStr, 10));
      items.push({ kind: 'twist', u, d, raw });
      continue;
    }
    items.push({ kind: 'other', raw });
  }
  return items
    .reverse()
    .map((item) => {
      if (item.kind === 'slash') return '/';
      if (item.kind === 'twist') {
        const u = normalizeSq1Step(-(item.u ?? 0));
        const d = normalizeSq1Step(-(item.d ?? 0));
        return `(${u},${d})`;
      }
      return item.raw;
    })
    .join(' ');
}

function transformSq1Twists(
  text: string,
  fn: (u: number, d: number) => [number, number],
): string {
  const normalized = normalizeAlgText(text);
  const regex =
    /\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)|(-?\d+)\s*,\s*(-?\d+)|\/|[^\s/()[\]{}]+/g;
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalized)) !== null) {
    const raw = match[0].trim();
    if (!raw) continue;
    if (raw === '/') {
      out.push('/');
      continue;
    }
    const uStr = match[1] ?? match[3];
    const dStr = match[2] ?? match[4];
    if (uStr !== undefined && dStr !== undefined) {
      const u = normalizeSq1Step(parseInt(uStr, 10));
      const d = normalizeSq1Step(parseInt(dStr, 10));
      const [nu, nd] = fn(u, d);
      out.push(`(${normalizeSq1Step(nu)},${normalizeSq1Step(nd)})`);
      continue;
    }
    out.push(raw);
  }
  return out.join(' ');
}

function buildRotationQuaternion(
  puzzleType: PuzzleType,
  rotationText: string,
  ftoMode: FtoOrientationMode,
): { quat: THREE.Quaternion; valid: boolean; invalidTokens: string[] } {
  const normalized = normalizeAlgText(rotationText).trim();
  if (!normalized) {
    return { quat: new THREE.Quaternion(), valid: false, invalidTokens: [] };
  }
  const rotLookup = buildMoveLookup(
    puzzleType === 'sq1' ? '3x3' : puzzleType,
    ftoMode,
  );
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const q = new THREE.Quaternion();
  const invalidTokens: string[] = [];
  let count = 0;

  for (const tok of tokens) {
    // Match exact rotation move (`x`, `y`, `z`, `x'`, `y2`, etc.)
    const resolved = resolveSingleMoveSpec(rotLookup, tok);
    if (resolved && resolved.spec.isRotation) {
      const stepQ = new THREE.Quaternion().setFromAxisAngle(
        resolved.spec.axis,
        resolved.spec.angle,
      );
      q.premultiply(stepQ).normalize();
      count += 1;
      continue;
    }
    // Fallback: allow standard cubic x/y/z rotations even on puzzles with fewer rot buttons (e.g. 2x2x3, sq1)
    const lower = tok.toLowerCase();
    const axisMatch = lower.match(/^([xyz])('|2'|2)?$/);
    if (axisMatch) {
      const axisVec =
        axisMatch[1] === 'x'
          ? new THREE.Vector3(1, 0, 0)
          : axisMatch[1] === 'y'
            ? new THREE.Vector3(0, 1, 0)
            : new THREE.Vector3(0, 0, 1);
      const mod = axisMatch[2] ?? '';
      const angle =
        mod === "'"
          ? Math.PI / 2
          : mod === '2'
            ? -Math.PI
            : mod === "2'"
              ? Math.PI
              : -Math.PI / 2;
      const stepQ = new THREE.Quaternion().setFromAxisAngle(axisVec, angle);
      q.premultiply(stepQ).normalize();
      count += 1;
      continue;
    }
    invalidTokens.push(tok);
  }

  return { quat: q, valid: count > 0, invalidTokens };
}

export interface FormulaTransformResult {
  text: string;
  changedCount: number;
  unmappedTokens: string[];
}

/**
 * Invert an algorithm formula string while preserving grouping parentheses and repeat counts.
 */
export function invertAlgorithmText(
  puzzleType: PuzzleType,
  text: string,
  ftoMode: FtoOrientationMode = 'corner',
): FormulaTransformResult {
  const normalized = normalizeAlgText(text).trim();
  if (!normalized) return { text: '', changedCount: 0, unmappedTokens: [] };

  if (puzzleType === 'sq1') {
    const out = invertSq1Text(normalized);
    return { text: out, changedCount: out ? 1 : 0, unmappedTokens: [] };
  }

  const state = {
    lookup: buildMoveLookup(puzzleType, ftoMode),
    changedCount: 0,
    unmappedTokens: [] as string[],
  };

  const invertNodeList = (nodes: TokenNode[]): TokenNode[] => {
    const out: TokenNode[] = [];
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      if (node.type === 'slash') {
        out.push({ type: 'slash' });
        continue;
      }
      if (node.type === 'group') {
        out.push({
          type: 'group',
          open: node.open,
          close: node.close,
          repeat: node.repeat,
          children: invertNodeList(node.children),
        });
        continue;
      }
      const resolved = resolveSingleMoveSpec(state.lookup, node.raw);
      if (!resolved) {
        state.unmappedTokens.push(node.raw);
        out.push(node);
        continue;
      }
      const matched = findMatchingMoveId(
        state.lookup,
        resolved.spec.axis,
        -resolved.spec.angle,
        resolved.spec,
        resolved.explicitDouble,
        resolved.modifier === '2',
      );
      if (matched) {
        state.changedCount += 1;
        out.push({ type: 'move', raw: matched });
      } else {
        state.unmappedTokens.push(node.raw);
        out.push(node);
      }
    }
    return out;
  };

  // For FTO sequences containing `/`, resolve active lookup per token first so each token is
  // inverted against the exact mode in which it was written.
  if (puzzleType === 'fto' && normalized.includes('/')) {
    const tokens = parseTokenTree(normalized, true);
    let curMode: FtoOrientationMode = ftoMode;
    let curLookup = buildMoveLookup('fto', curMode);

    const resolveAnnotated = (nodes: TokenNode[]): TokenNode[] => {
      const out: TokenNode[] = [];
      for (const node of nodes) {
        if (node.type === 'slash') {
          curMode = curMode === 'corner' ? 'face' : 'corner';
          curLookup = buildMoveLookup('fto', curMode);
          out.push({ type: 'slash' });
        } else if (node.type === 'group') {
          out.push({
            type: 'group',
            open: node.open,
            close: node.close,
            repeat: node.repeat,
            children: resolveAnnotated(node.children),
          });
        } else {
          const resolved = resolveSingleMoveSpec(curLookup, node.raw);
          if (!resolved) {
            state.unmappedTokens.push(node.raw);
            out.push(node);
            continue;
          }
          const matched = findMatchingMoveId(
            curLookup,
            resolved.spec.axis,
            -resolved.spec.angle,
            resolved.spec,
            resolved.explicitDouble,
            resolved.modifier === '2',
          );
          if (matched) {
            state.changedCount += 1;
            out.push({ type: 'move', raw: matched });
          } else {
            state.unmappedTokens.push(node.raw);
            out.push(node);
          }
        }
      }
      return out.reverse();
    };

    const inverted = resolveAnnotated(tokens);
    return {
      text: formatTokenTree(inverted),
      changedCount: state.changedCount,
      unmappedTokens: state.unmappedTokens,
    };
  }

  const tree = parseTokenTree(normalized, puzzleType === 'fto');
  return {
    text: formatTokenTree(invertNodeList(tree)),
    changedCount: state.changedCount,
    unmappedTokens: state.unmappedTokens,
  };
}

/**
 * Mirror an algorithm left-right (`x -> -x`) or front-back (`z -> -z`).
 */
export function mirrorAlgorithmText(
  puzzleType: PuzzleType,
  text: string,
  axis: FormulaMirrorAxis = 'lr',
  ftoMode: FtoOrientationMode = 'corner',
): FormulaTransformResult {
  const normalized = normalizeAlgText(text).trim();
  if (!normalized) return { text: '', changedCount: 0, unmappedTokens: [] };

  if (puzzleType === 'sq1') {
    const out = transformSq1Twists(normalized, (u, d) =>
      axis === 'lr' ? [-u, -d] : [-u, -d],
    );
    return { text: out, changedCount: out ? 1 : 0, unmappedTokens: [] };
  }

  const reflect = (v: THREE.Vector3): THREE.Vector3 =>
    axis === 'lr'
      ? new THREE.Vector3(-v.x, v.y, v.z)
      : new THREE.Vector3(v.x, v.y, -v.z);

  let curMode: FtoOrientationMode = ftoMode;
  let curLookup = buildMoveLookup(puzzleType, ftoMode);
  let changedCount = 0;
  const unmappedTokens: string[] = [];

  const transformNodes = (nodes: TokenNode[]): TokenNode[] => {
    const out: TokenNode[] = [];
    for (const node of nodes) {
      if (node.type === 'slash') {
        if (puzzleType === 'fto') {
          curMode = curMode === 'corner' ? 'face' : 'corner';
          curLookup = buildMoveLookup('fto', curMode);
        }
        out.push({ type: 'slash' });
        continue;
      }
      if (node.type === 'group') {
        out.push({
          type: 'group',
          open: node.open,
          close: node.close,
          repeat: node.repeat,
          children: transformNodes(node.children),
        });
        continue;
      }
      const resolved = resolveSingleMoveSpec(curLookup, node.raw);
      if (!resolved) {
        unmappedTokens.push(node.raw);
        out.push(node);
        continue;
      }
      // Reflection reverses orientation (det = -1), so angle flips sign while slice dot range is preserved.
      const matched = findMatchingMoveId(
        curLookup,
        reflect(resolved.spec.axis),
        -resolved.spec.angle,
        resolved.spec,
        resolved.explicitDouble,
        resolved.modifier === '2',
      );
      if (matched) {
        changedCount += 1;
        out.push({ type: 'move', raw: matched });
      } else {
        unmappedTokens.push(node.raw);
        out.push(node);
      }
    }
    return out;
  };

  const tree = parseTokenTree(normalized, puzzleType === 'fto');
  return {
    text: formatTokenTree(transformNodes(tree)),
    changedCount,
    unmappedTokens,
  };
}

/**
 * Rewrite an algorithm for a rotated viewing angle (e.g. `y2`, `y`, `x'`, `x y2`).
 * Each move axis is rotated by the cube rotation quaternion so executing the returned
 * formula from the rotated viewpoint performs the exact same physical turns.
 */
export function rotateAlgorithmText(
  puzzleType: PuzzleType,
  text: string,
  rotationText: string,
  ftoMode: FtoOrientationMode = 'corner',
): FormulaTransformResult & { invalidRotations: string[] } {
  const normalized = normalizeAlgText(text).trim();
  if (!normalized) {
    return { text: '', changedCount: 0, unmappedTokens: [], invalidRotations: [] };
  }

  const { quat, valid, invalidTokens } = buildRotationQuaternion(
    puzzleType,
    rotationText,
    ftoMode,
  );
  if (!valid) {
    return {
      text: normalized,
      changedCount: 0,
      unmappedTokens: [],
      invalidRotations: invalidTokens,
    };
  }

  if (puzzleType === 'sq1') {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
    const flipped = up.y < -0.5;
    const out = flipped
      ? transformSq1Twists(normalized, (u, d) => [d, u])
      : transformSq1Twists(normalized, (u, d) => [u, d]);
    return {
      text: out,
      changedCount: out ? 1 : 0,
      unmappedTokens: [],
      invalidRotations: invalidTokens,
    };
  }

  let curMode: FtoOrientationMode = ftoMode;
  let curLookup = buildMoveLookup(puzzleType, ftoMode);
  let changedCount = 0;
  const unmappedTokens: string[] = [];

  const transformNodes = (nodes: TokenNode[]): TokenNode[] => {
    const out: TokenNode[] = [];
    for (const node of nodes) {
      if (node.type === 'slash') {
        if (puzzleType === 'fto') {
          curMode = curMode === 'corner' ? 'face' : 'corner';
          curLookup = buildMoveLookup('fto', curMode);
        }
        out.push({ type: 'slash' });
        continue;
      }
      if (node.type === 'group') {
        out.push({
          type: 'group',
          open: node.open,
          close: node.close,
          repeat: node.repeat,
          children: transformNodes(node.children),
        });
        continue;
      }
      const resolved = resolveSingleMoveSpec(curLookup, node.raw);
      if (!resolved) {
        unmappedTokens.push(node.raw);
        out.push(node);
        continue;
      }
      const rotatedAxis = resolved.spec.axis.clone().applyQuaternion(quat);
      const matched = findMatchingMoveId(
        curLookup,
        rotatedAxis,
        resolved.spec.angle,
        resolved.spec,
        resolved.explicitDouble,
        resolved.modifier === "2'",
      );
      if (matched) {
        changedCount += 1;
        out.push({ type: 'move', raw: matched });
      } else {
        unmappedTokens.push(node.raw);
        out.push(node);
      }
    }
    return out;
  };

  const tree = parseTokenTree(normalized, puzzleType === 'fto');
  return {
    text: formatTokenTree(transformNodes(tree)),
    changedCount,
    unmappedTokens,
    invalidRotations: invalidTokens,
  };
}
