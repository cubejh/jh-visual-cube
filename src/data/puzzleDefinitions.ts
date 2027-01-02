import {
  PaletteColor,
  PuzzleDefinition,
  PuzzleType,
  StickerState,
} from '../types/puzzle';
import {
  buildSolvedSq1Stickers,
  SQ1_TOTAL_STICKERS,
} from '../three/sq1Model';
import {
  buildSolvedPenta2Stickers,
  PENTA2_TOTAL_STICKERS,
} from '../three/penta2Model';

export const GRAY_MASK_COLOR: PaletteColor = {
  id: 'gray',
  code: 'X',
  label: '遮罩灰',
  hex: '#5E6673',
};

export const DARK_GRAY_COLOR: PaletteColor = {
  id: 'dark-gray',
  code: 'K',
  label: '深炭灰',
  hex: '#2C323D',
};

export const STANDARD_6_PALETTE: PaletteColor[] = [
  { id: 'white', code: 'W', label: '白 (U)', hex: '#F8FAFC' },
  { id: 'yellow', code: 'Y', label: '黃 (D)', hex: '#FFD500' },
  { id: 'green', code: 'G', label: '綠 (F)', hex: '#009E60' },
  { id: 'blue', code: 'B', label: '藍 (B)', hex: '#0051BA' },
  { id: 'red', code: 'R', label: '紅 (R)', hex: '#E61C1C' },
  { id: 'orange', code: 'O', label: '橙 (L)', hex: '#FF6B00' },
];

export const PYRAMINX_PALETTE: PaletteColor[] = [
  { id: 'green', code: 'G', label: '綠 (F)', hex: '#009E60' },
  { id: 'red', code: 'R', label: '紅 (L)', hex: '#E61C1C' },
  { id: 'blue', code: 'B', label: '藍 (R)', hex: '#0051BA' },
  { id: 'yellow', code: 'Y', label: '黃 (D)', hex: '#FFD500' },
];

export const PENTA2_PALETTE: PaletteColor[] = [
  { id: 'yellow', code: 'Y', label: '黃 (U)', hex: '#FFD500' },
  { id: 'green', code: 'G', label: '綠 (F)', hex: '#009E60' },
  { id: 'red', code: 'R', label: '紅 (R)', hex: '#E61C1C' },
  { id: 'blue', code: 'B', label: '藍 (L)', hex: '#0051BA' },
  { id: 'white', code: 'W', label: '白 (D)', hex: '#F8FAFC' },
];

export const FTO_PALETTE: PaletteColor[] = [
  { id: 'white', code: 'W', label: '白 (U)', hex: '#F8FAFC' },
  { id: 'green', code: 'G', label: '綠 (F)', hex: '#009E60' },
  { id: 'red', code: 'R', label: '紅 (R)', hex: '#E61C1C' },
  { id: 'purple', code: 'P', label: '紫 (L)', hex: '#9333EA' },
  { id: 'gray', code: 'S', label: '灰 (BR)', hex: '#525A68' },
  { id: 'orange', code: 'O', label: '橘 (BL)', hex: '#FF6B00' },
  { id: 'blue', code: 'B', label: '藍 (B)', hex: '#0051BA' },
  { id: 'yellow', code: 'Y', label: '黃 (D)', hex: '#FFD500' },
];

export const MEGAMINX_PALETTE: PaletteColor[] = [
  { id: 'white', code: 'W', label: '白 (U)', hex: '#FFFFFF' },
  { id: 'green', code: 'G', label: '深綠 (F)', hex: '#009E60' },
  { id: 'red', code: 'R', label: '紅 (R)', hex: '#D61F1F' },
  { id: 'blue', code: 'B', label: '深藍 (BR)', hex: '#0051BA' },
  { id: 'yellow', code: 'Y', label: '黃 (BL)', hex: '#FFD500' },
  { id: 'purple', code: 'P', label: '紫 (L)', hex: '#8B5CF6' },
  { id: 'cream', code: 'C', label: '淺黃 (DR)', hex: '#E5CE73' },
  { id: 'pink', code: 'M', label: '粉紅 (DBR)', hex: '#EC4899' },
  { id: 'lime', code: 'L', label: '淺綠 (DB)', hex: '#84CC16' },
  { id: 'light-orange', code: 'O', label: '淺橘 (DBL)', hex: '#FF9933' },
  { id: 'sky', code: 'A', label: '淺藍 (DL)', hex: '#38BDF8' },
  { id: 'gray', code: 'S', label: '灰 (D)', hex: '#525B6B' },
];

function makeSolvedStickers(
  faces: { defaultColorCode: string; stickerCount: number }[],
  palette: PaletteColor[],
  defaultArrow?: 0 | 1 | 2 | 3 | null,
): StickerState[] {
  const colorByCode = new Map(palette.map((p) => [p.code, p.hex]));
  const result: StickerState[] = [];
  for (const face of faces) {
    const hex = colorByCode.get(face.defaultColorCode) ?? '#F8FAFC';
    for (let i = 0; i < face.stickerCount; i++) {
      result.push(
        defaultArrow !== undefined
          ? { color: hex, opacity: 1, arrow: defaultArrow }
          : { color: hex, opacity: 1 },
      );
    }
  }
  return result;
}

function makeAllGrayStickers(
  total: number,
  hex = GRAY_MASK_COLOR.hex,
  defaultArrow?: 0 | 1 | 2 | 3 | null,
): StickerState[] {
  return Array.from({ length: total }, () =>
    defaultArrow !== undefined
      ? { color: hex, opacity: 1, arrow: defaultArrow }
      : { color: hex, opacity: 1 },
  );
}

function buildNxNSolved(n: number): StickerState[] {
  const count = n * n;
  return makeSolvedStickers(
    [
      { defaultColorCode: 'W', stickerCount: count },
      { defaultColorCode: 'R', stickerCount: count },
      { defaultColorCode: 'G', stickerCount: count },
      { defaultColorCode: 'Y', stickerCount: count },
      { defaultColorCode: 'O', stickerCount: count },
      { defaultColorCode: 'B', stickerCount: count },
    ],
    STANDARD_6_PALETTE,
  );
}

function buildNxNOLL(n: number): StickerState[] {
  const count = n * n;
  const stickers = makeAllGrayStickers(count * 6);
  for (let i = 0; i < count; i++) {
    stickers[i] = { color: '#FFD500', opacity: 1 };
  }
  return stickers;
}

function buildNxNF2L(n: number): StickerState[] {
  const count = n * n;
  const stickers = buildNxNSolved(n);
  for (let i = 0; i < count; i++) {
    stickers[i] = { color: GRAY_MASK_COLOR.hex, opacity: 1 };
  }
  for (const faceOffset of [1, 2, 4, 5]) {
    const base = faceOffset * count;
    for (let col = 0; col < n; col++) {
      stickers[base + col] = { color: GRAY_MASK_COLOR.hex, opacity: 1 };
    }
  }
  return stickers;
}

function buildNxNCentersOnly(n: number): StickerState[] {
  const count = n * n;
  const solved = buildNxNSolved(n);
  return solved.map((st, idx) => {
    const local = idx % count;
    const r = Math.floor(local / n);
    const c = local % n;
    const isCenter = r > 0 && r < n - 1 && c > 0 && c < n - 1;
    return isCenter ? st : { color: GRAY_MASK_COLOR.hex, opacity: 1 };
  });
}

function buildNxNCheckerboard(n: number): StickerState[] {
  const solved = buildNxNSolved(n);
  const oppositeMap: Record<string, string> = {
    '#F8FAFC': '#FFD500',
    '#FFD500': '#F8FAFC',
    '#009E60': '#0051BA',
    '#0051BA': '#009E60',
    '#E61C1C': '#FF6B00',
    '#FF6B00': '#E61C1C',
  };
  const count = n * n;
  return solved.map((s, idx) => {
    const local = idx % count;
    const r = Math.floor(local / n);
    const c = local % n;
    if ((r + c) % 2 === 1) {
      return { color: oppositeMap[s.color] ?? s.color, opacity: 1 };
    }
    return s;
  });
}

function makeNxNFaces(n: number) {
  const count = n * n;
  return [
    { id: 'U', label: '頂面 U', defaultColorCode: 'W', stickerCount: count },
    { id: 'R', label: '右面 R', defaultColorCode: 'R', stickerCount: count },
    { id: 'F', label: '前面 F', defaultColorCode: 'G', stickerCount: count },
    { id: 'D', label: '底面 D', defaultColorCode: 'Y', stickerCount: count },
    { id: 'L', label: '左面 L', defaultColorCode: 'O', stickerCount: count },
    { id: 'B', label: '背面 B', defaultColorCode: 'B', stickerCount: count },
  ];
}

function makeNxNDefinition(
  n: 2 | 3 | 4 | 5 | 6 | 7,
  zhLabel: string,
): PuzzleDefinition {
  const id = `${n}x${n}` as PuzzleType;
  const total = 6 * n * n;
  const presets = [
    {
      id: 'solved',
      label: '還原狀態',
      description: '標準六色還原配色',
      buildStickers: () => buildNxNSolved(n),
    },
    {
      id: 'oll',
      label: 'OLL 頂層',
      description: '頂面黃色、其餘遮罩灰',
      buildStickers: () => buildNxNOLL(n),
    },
    ...(n >= 3
      ? [
          {
            id: 'f2l',
            label: n === 3 ? 'F2L 前兩層' : '排除頂層著色',
            description: '下層著色、頂層遮罩灰',
            buildStickers: () => buildNxNF2L(n),
          },
        ]
      : []),
    ...(n >= 4
      ? [
          {
            id: 'centers',
            label: '中心塊凸顯',
            description: '僅保留各面中心塊著色',
            buildStickers: () => buildNxNCentersOnly(n),
          },
        ]
      : []),
    {
      id: 'checker',
      label: '棋盤花式',
      description: '對面交替棋盤配色',
      buildStickers: () => buildNxNCheckerboard(n),
    },
    {
      id: 'gray',
      label: '全灰畫布',
      description: '全部填滿中性遮罩灰',
      buildStickers: () => makeAllGrayStickers(total),
    },
  ];

  return {
    id,
    category: 'nxn',
    name: `${zhLabel}魔術方塊`,
    shortName: `${n}×${n}`,
    englishName: `${n}×${n}×${n} Cube`,
    stickerCount: total,
    faces: makeNxNFaces(n),
    officialPalette: STANDARD_6_PALETTE,
    presets,
  };
}

const CUBOID_223_FACES = [
  { id: 'U', label: '頂面 U', defaultColorCode: 'W', stickerCount: 4 },
  { id: 'R', label: '右面 R', defaultColorCode: 'R', stickerCount: 6 },
  { id: 'F', label: '前面 F', defaultColorCode: 'G', stickerCount: 6 },
  { id: 'D', label: '底面 D', defaultColorCode: 'Y', stickerCount: 4 },
  { id: 'L', label: '左面 L', defaultColorCode: 'O', stickerCount: 6 },
  { id: 'B', label: '背面 B', defaultColorCode: 'B', stickerCount: 6 },
];

const CUBOID_332_FACES = [
  { id: 'U', label: '頂面 U', defaultColorCode: 'W', stickerCount: 9 },
  { id: 'R', label: '右面 R', defaultColorCode: 'R', stickerCount: 6 },
  { id: 'F', label: '前面 F', defaultColorCode: 'G', stickerCount: 6 },
  { id: 'D', label: '底面 D', defaultColorCode: 'Y', stickerCount: 9 },
  { id: 'L', label: '左面 L', defaultColorCode: 'O', stickerCount: 6 },
  { id: 'B', label: '背面 B', defaultColorCode: 'B', stickerCount: 6 },
];

const SKEWB_FACES = makeNxNFaces(1).map((f) => ({ ...f, stickerCount: 5 }));
const FISHER_FACES = makeNxNFaces(3);
const ARROW_FACES = makeNxNFaces(3);
const IVY_FACES = makeNxNFaces(1).map((f) => ({ ...f, stickerCount: 3 }));

const PYRAMINX_FACES = [
  { id: 'F', label: '前面 F', defaultColorCode: 'G', stickerCount: 9 },
  { id: 'L', label: '左面 L', defaultColorCode: 'R', stickerCount: 9 },
  { id: 'R', label: '右面 R', defaultColorCode: 'B', stickerCount: 9 },
  { id: 'D', label: '底面 D', defaultColorCode: 'Y', stickerCount: 9 },
];

const DINO_FACES = makeNxNFaces(1).map((f) => ({ ...f, stickerCount: 4 }));

const FTO_FACES = [
  { id: 'U', label: '頂面 U', defaultColorCode: 'W', stickerCount: 9 },
  { id: 'F', label: '前面 F', defaultColorCode: 'G', stickerCount: 9 },
  { id: 'R', label: '右面 R', defaultColorCode: 'R', stickerCount: 9 },
  { id: 'L', label: '左面 L', defaultColorCode: 'P', stickerCount: 9 },
  { id: 'BR', label: '後右 BR', defaultColorCode: 'S', stickerCount: 9 },
  { id: 'BL', label: '後左 BL', defaultColorCode: 'O', stickerCount: 9 },
  { id: 'B', label: '背面 B', defaultColorCode: 'B', stickerCount: 9 },
  { id: 'D', label: '底面 D', defaultColorCode: 'Y', stickerCount: 9 },
];

const MEGAMINX_FACES = [
  { id: 'U', label: '頂面 U', defaultColorCode: 'W', stickerCount: 11 },
  { id: 'F', label: '前面 F', defaultColorCode: 'G', stickerCount: 11 },
  { id: 'R', label: '前右 R', defaultColorCode: 'R', stickerCount: 11 },
  { id: 'BR', label: '後右 BR', defaultColorCode: 'B', stickerCount: 11 },
  { id: 'BL', label: '後左 BL', defaultColorCode: 'Y', stickerCount: 11 },
  { id: 'L', label: '前左 L', defaultColorCode: 'P', stickerCount: 11 },
  { id: 'DR', label: '下右 DR', defaultColorCode: 'C', stickerCount: 11 },
  { id: 'DBR', label: '下後右 DBR', defaultColorCode: 'M', stickerCount: 11 },
  { id: 'DB', label: '下後 DB', defaultColorCode: 'L', stickerCount: 11 },
  { id: 'DBL', label: '下後左 DBL', defaultColorCode: 'O', stickerCount: 11 },
  { id: 'DL', label: '下左 DL', defaultColorCode: 'A', stickerCount: 11 },
  { id: 'D', label: '底面 D', defaultColorCode: 'S', stickerCount: 11 },
];

export const PUZZLE_DEFINITIONS: Record<PuzzleType, PuzzleDefinition> = {
  '3x3': makeNxNDefinition(3, '三階'),
  '2x2': makeNxNDefinition(2, '二階'),
  '4x4': makeNxNDefinition(4, '四階'),
  '5x5': makeNxNDefinition(5, '五階'),
  '6x6': makeNxNDefinition(6, '六階'),
  '7x7': makeNxNDefinition(7, '七階'),
  '2x2x3': {
    id: '2x2x3',
    category: 'cuboid',
    name: '2×2×3',
    shortName: '2×2×3',
    englishName: '2×2×3 Cuboid',
    stickerCount: 32,
    faces: CUBOID_223_FACES,
    officialPalette: STANDARD_6_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '還原狀態',
        description: '標準六色還原配色',
        buildStickers: () => makeSolvedStickers(CUBOID_223_FACES, STANDARD_6_PALETTE),
      },
      {
        id: 'top-layer',
        label: '頂層教學遮罩',
        description: '高亮頂面與頂層側面塊',
        buildStickers: () => {
          const solved = makeSolvedStickers(CUBOID_223_FACES, STANDARD_6_PALETTE);
          return solved.map((st, idx) => {
            if (idx < 4) return { color: '#FFD500', opacity: 1 };
            // Top row of R(4..9), F(10..15), L(20..25), B(26..31)
            const sideIndices = [4, 5, 10, 11, 20, 21, 26, 27];
            return sideIndices.includes(idx)
              ? st
              : { color: GRAY_MASK_COLOR.hex, opacity: 1 };
          });
        },
      },
      {
        id: 'gray',
        label: '全灰畫布',
        description: '全部填滿中性遮罩灰',
        buildStickers: () => makeAllGrayStickers(32),
      },
    ],
  },
  '3x3x2': {
    id: '3x3x2',
    category: 'cuboid',
    name: '3×3×2',
    shortName: '3×3×2',
    englishName: '3×3×2 Domino Cuboid',
    stickerCount: 42,
    faces: CUBOID_332_FACES,
    officialPalette: STANDARD_6_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '還原狀態',
        description: '標準六色還原配色',
        buildStickers: () => makeSolvedStickers(CUBOID_332_FACES, STANDARD_6_PALETTE),
      },
      {
        id: 'top-layer',
        label: '頂層教學遮罩',
        description: '高亮頂面 U 與頂層側邊',
        buildStickers: () => {
          const solved = makeSolvedStickers(CUBOID_332_FACES, STANDARD_6_PALETTE);
          return solved.map((st, idx) => {
            if (idx < 9) return { color: '#FFD500', opacity: 1 };
            // Top row of R(9..14), F(15..20), L(30..35), B(36..41)
            const inTopRow =
              (idx >= 9 && idx <= 11) ||
              (idx >= 15 && idx <= 17) ||
              (idx >= 30 && idx <= 32) ||
              (idx >= 36 && idx <= 38);
            return inTopRow ? st : { color: GRAY_MASK_COLOR.hex, opacity: 1 };
          });
        },
      },
      {
        id: 'gray',
        label: '全灰畫布',
        description: '全部填滿中性遮罩灰',
        buildStickers: () => makeAllGrayStickers(42),
      },
    ],
  },
  skewb: {
    id: 'skewb',
    category: 'shape-mod',
    name: '斜轉方塊',
    shortName: '斜轉',
    englishName: 'Skewb',
    stickerCount: 30,
    faces: SKEWB_FACES,
    officialPalette: STANDARD_6_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '還原狀態',
        description: '標準六色還原配色',
        buildStickers: () => makeSolvedStickers(SKEWB_FACES, STANDARD_6_PALETTE),
      },
      {
        id: 'centers-only',
        label: '中心塊凸顯',
        description: '僅中心稜形著色、四角遮罩灰',
        buildStickers: () => {
          const solved = makeSolvedStickers(SKEWB_FACES, STANDARD_6_PALETTE);
          return solved.map((st, idx) =>
            idx % 5 === 2 ? st : { color: GRAY_MASK_COLOR.hex, opacity: 1 },
          );
        },
      },
      {
        id: 'gray',
        label: '全灰畫布',
        description: '全部填滿中性遮罩灰',
        buildStickers: () => makeAllGrayStickers(30),
      },
    ],
  },
  pyraminx: {
    id: 'pyraminx',
    category: 'shape-mod',
    name: '金字塔方塊',
    shortName: '金字塔',
    englishName: 'Pyraminx',
    stickerCount: 36,
    faces: PYRAMINX_FACES,
    officialPalette: PYRAMINX_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '還原狀態',
        description: '標準四色還原配色',
        buildStickers: () => makeSolvedStickers(PYRAMINX_FACES, PYRAMINX_PALETTE),
      },
      {
        id: 'l3e',
        label: 'L3E 頂層邊塊',
        description: '底層著色、頂端三邊保留教學示範',
        buildStickers: () => {
          const s = makeAllGrayStickers(36);
          for (let i = 27; i < 36; i++) s[i] = { color: '#FFD500', opacity: 1 };
          const faceColors = ['#009E60', '#E61C1C', '#0051BA'];
          for (let f = 0; f < 3; f++) {
            for (let k = 4; k < 9; k++) {
              s[f * 9 + k] = { color: faceColors[f], opacity: 1 };
            }
          }
          return s;
        },
      },
      {
        id: 'gray',
        label: '全灰畫布',
        description: '全部填滿中性遮罩灰',
        buildStickers: () => makeAllGrayStickers(36),
      },
    ],
  },
  fto: {
    id: 'fto',
    category: 'shape-mod',
    name: '八面體方塊',
    shortName: 'FTO',
    englishName: 'FTO',
    stickerCount: 72,
    faces: FTO_FACES,
    officialPalette: FTO_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '還原狀態',
        description: '標準八色還原配色',
        buildStickers: () => makeSolvedStickers(FTO_FACES, FTO_PALETTE),
      },
      {
        id: 'top-layer',
        label: '頂面教學遮罩',
        description: '高亮頂面 U',
        buildStickers: () => {
          const s = makeAllGrayStickers(72);
          for (let i = 0; i < 9; i++) s[i] = { color: '#F8FAFC', opacity: 1 };
          return s;
        },
      },
      {
        id: 'gray',
        label: '全灰畫布',
        description: '全部填滿中性遮罩灰',
        buildStickers: () => makeAllGrayStickers(72),
      },
    ],
  },
  ivy: {
    id: 'ivy',
    category: 'shape-mod',
    name: '楓葉方塊',
    shortName: '楓葉',
    englishName: 'Ivy Cube',
    stickerCount: 18,
    faces: IVY_FACES,
    officialPalette: STANDARD_6_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '還原狀態',
        description: '標準六色楓葉還原配色',
        buildStickers: () => makeSolvedStickers(IVY_FACES, STANDARD_6_PALETTE),
      },
      {
        id: 'leaves-only',
        label: '楓葉瓣凸顯',
        description: '中間葉瓣著色、角翼遮罩灰',
        buildStickers: () => {
          const solved = makeSolvedStickers(IVY_FACES, STANDARD_6_PALETTE);
          return solved.map((st, i) =>
            i % 3 === 1 ? st : { color: GRAY_MASK_COLOR.hex, opacity: 1 },
          );
        },
      },
      {
        id: 'gray',
        label: '全灰畫布',
        description: '全部填滿中性遮罩灰',
        buildStickers: () => makeAllGrayStickers(18),
      },
    ],
  },
  fisher: {
    id: 'fisher',
    category: 'shape-mod',
    name: '費雪方塊',
    shortName: '費雪',
    englishName: 'Fisher Cube',
    stickerCount: 54,
    faces: FISHER_FACES,
    officialPalette: STANDARD_6_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '還原狀態',
        description: '標準六色費雪還原配色',
        buildStickers: () => makeSolvedStickers(FISHER_FACES, STANDARD_6_PALETTE),
      },
      {
        id: 'oll',
        label: '頂層教學遮罩',
        description: '頂面黃色、下兩層遮罩灰',
        buildStickers: () => buildNxNOLL(3),
      },
      {
        id: 'gray',
        label: '全灰畫布',
        description: '全部填滿中性遮罩灰',
        buildStickers: () => makeAllGrayStickers(54),
      },
    ],
  },
  arrow3x3: {
    id: 'arrow3x3',
    category: 'shape-mod',
    name: '六面箭頭方塊',
    shortName: '六面箭頭',
    englishName: 'Arrow 3×3',
    stickerCount: 54,
    hasArrows: true,
    faces: ARROW_FACES,
    officialPalette: STANDARD_6_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '還原狀態',
        description: '標準六色配同向箭頭',
        buildStickers: () => makeSolvedStickers(ARROW_FACES, STANDARD_6_PALETTE, 0),
      },
      {
        id: 'shepherd',
        label: '經典黑白箭頭',
        description: '全白貼紙搭配深黑方向箭頭',
        buildStickers: () => makeAllGrayStickers(54, '#F8FAFC', 0),
      },
      {
        id: 'centers-arrow',
        label: '中心方向教學',
        description: '僅中心塊顯示箭頭，方便標註中心旋轉',
        buildStickers: () => {
          const solved = makeSolvedStickers(ARROW_FACES, STANDARD_6_PALETTE, null);
          return solved.map((st, idx) =>
            idx % 9 === 4 ? { ...st, arrow: 0 } : st,
          );
        },
      },
      {
        id: 'gray',
        label: '全灰箭頭畫布',
        description: '中性遮罩灰搭配方向箭頭',
        buildStickers: () => makeAllGrayStickers(54, GRAY_MASK_COLOR.hex, 0),
      },
    ],
  },
  dino: {
    id: 'dino',
    category: 'shape-mod',
    name: 'X方塊',
    shortName: 'X方塊',
    englishName: 'Dino Cube',
    stickerCount: 24,
    faces: DINO_FACES,
    officialPalette: STANDARD_6_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '還原狀態',
        description: '標準六色還原配色',
        buildStickers: () => makeSolvedStickers(DINO_FACES, STANDARD_6_PALETTE),
      },
      {
        id: 'gray',
        label: '全灰畫布',
        description: '全部填滿中性遮罩灰',
        buildStickers: () => makeAllGrayStickers(24),
      },
    ],
  },
  megaminx: {
    id: 'megaminx',
    category: 'shape-mod',
    name: '五魔',
    shortName: '五魔',
    englishName: 'Megaminx',
    stickerCount: 132,
    faces: MEGAMINX_FACES,
    officialPalette: MEGAMINX_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '還原狀態',
        description: '標準十二色還原配色',
        buildStickers: () => makeSolvedStickers(MEGAMINX_FACES, MEGAMINX_PALETTE),
      },
      {
        id: 'last-layer',
        label: 'LL 頂層示範',
        description: '高亮頂面 U 與相鄰邊角',
        buildStickers: () => {
          const s = makeAllGrayStickers(132);
          for (let i = 0; i < 11; i++) s[i] = { color: '#F8FAFC', opacity: 1 };
          return s;
        },
      },
      {
        id: 'gray',
        label: '全灰畫布',
        description: '全部填滿中性遮罩灰',
        buildStickers: () => makeAllGrayStickers(132),
      },
    ],
  },
  sq1: {
    id: 'sq1',
    category: 'shape-mod',
    name: 'SQ1',
    shortName: 'SQ1',
    englishName: 'SQ1',
    stickerCount: SQ1_TOTAL_STICKERS,
    faces: [
      { id: 'U', label: 'U', defaultColorCode: 'Y', stickerCount: 8 },
      { id: 'F', label: 'F', defaultColorCode: 'R', stickerCount: 8 },
      { id: 'R', label: 'R', defaultColorCode: 'G', stickerCount: 8 },
      { id: 'B', label: 'B', defaultColorCode: 'O', stickerCount: 8 },
      { id: 'L', label: 'L', defaultColorCode: 'B', stickerCount: 8 },
      { id: 'D', label: 'D', defaultColorCode: 'W', stickerCount: 6 },
    ],
    officialPalette: STANDARD_6_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '已還原',
        description: '標準六色立方體狀態',
        buildStickers: () => buildSolvedSq1Stickers(),
      },
      {
        id: 'gray',
        label: '全灰畫布',
        description: '全部填滿中性遮罩灰',
        buildStickers: () => makeAllGrayStickers(SQ1_TOTAL_STICKERS),
      },
    ],
  },
  penta2: {
    id: 'penta2',
    category: 'shape-mod',
    name: '五軸二階',
    shortName: '五軸二階',
    englishName: '5-Axis 2×2',
    stickerCount: PENTA2_TOTAL_STICKERS,
    faces: [
      { id: 'U', label: '頂面 U', defaultColorCode: 'Y', stickerCount: 6 },
      { id: 'F', label: '前面 F', defaultColorCode: 'G', stickerCount: 6 },
      { id: 'R', label: '右面 R', defaultColorCode: 'R', stickerCount: 6 },
      { id: 'L', label: '左面 L', defaultColorCode: 'B', stickerCount: 6 },
      { id: 'D', label: '底面 D', defaultColorCode: 'W', stickerCount: 6 },
    ],
    officialPalette: PENTA2_PALETTE,
    presets: [
      {
        id: 'solved',
        label: '還原狀態',
        description: '標準聖手五軸二階五色配色',
        buildStickers: () => buildSolvedPenta2Stickers(),
      },
      {
        id: 'top-layer',
        label: '頂層教學遮罩',
        description: '高亮頂層（大角＋小邊）、下層遮罩灰',
        buildStickers: () => {
          const solved = buildSolvedPenta2Stickers();
          const topSideIndices = new Set([6, 7, 8, 12, 13, 14, 18, 19, 20]);
          return solved.map((st, idx) =>
            idx < 6 || topSideIndices.has(idx)
              ? st
              : { color: GRAY_MASK_COLOR.hex, opacity: 1 },
          );
        },
      },
      {
        id: 'corners-only',
        label: '只看大角',
        description: '僅保留六個大角配色、小邊遮罩灰',
        buildStickers: () => {
          const solved = buildSolvedPenta2Stickers();
          const edgeStickers = new Set([
            0, 2, 4, 7, 10, 13, 16, 19, 22, 24, 26, 28,
          ]);
          return solved.map((st, idx) =>
            edgeStickers.has(idx)
              ? { color: GRAY_MASK_COLOR.hex, opacity: 1 }
              : st,
          );
        },
      },
      {
        id: 'gray',
        label: '全灰畫布',
        description: '全部填滿中性遮罩灰',
        buildStickers: () => makeAllGrayStickers(PENTA2_TOTAL_STICKERS),
      },
    ],
  },
};

export const PUZZLE_ORDER: PuzzleType[] = [
  '2x2',
  '3x3',
  '4x4',
  '5x5',
  '6x6',
  '7x7',
  'pyraminx',
  'skewb',
  'fto',
  'megaminx',
  'sq1',
  '2x2x3',
  '3x3x2',
  'ivy',
  'fisher',
  'arrow3x3',
  'dino',
  'penta2',
];

export const PUZZLE_GROUPS: {
  label: string;
  enLabel: string;
  items: PuzzleType[];
}[] = [
  {
    label: 'WCA 官方項目',
    enLabel: 'WCA Events',
    items: ['2x2', '3x3', '4x4', '5x5', '6x6', '7x7', 'pyraminx', 'skewb', 'fto', 'megaminx', 'sq1'],
  },
  {
    label: '其他異形',
    enLabel: 'Other Puzzles',
    items: ['2x2x3', '3x3x2', 'ivy', 'fisher', 'arrow3x3', 'dino', 'penta2'],
  },
];

export function buildCharLookup(def: PuzzleDefinition): Map<string, StickerState> {
  const map = new Map<string, StickerState>();
  for (const c of def.officialPalette) {
    map.set(c.code.toUpperCase(), { color: c.hex, opacity: 1 });
  }
  if (def.officialPalette === STANDARD_6_PALETTE) {
    map.set('U', { color: '#F8FAFC', opacity: 1 });
    map.set('D', { color: '#FFD500', opacity: 1 });
    map.set('F', { color: '#009E60', opacity: 1 });
    map.set('B', { color: '#0051BA', opacity: 1 });
    map.set('R', { color: '#E61C1C', opacity: 1 });
    map.set('L', { color: '#FF6B00', opacity: 1 });
  }
  map.set('X', { color: GRAY_MASK_COLOR.hex, opacity: 1 });
  map.set('N', { color: GRAY_MASK_COLOR.hex, opacity: 1 });
  map.set('K', { color: DARK_GRAY_COLOR.hex, opacity: 1 });
  map.set('.', { color: GRAY_MASK_COLOR.hex, opacity: 0 });
  map.set('_', { color: GRAY_MASK_COLOR.hex, opacity: 0 });
  map.set('-', { color: GRAY_MASK_COLOR.hex, opacity: 0.35 });
  return map;
}

export function serializeStickersToText(
  def: PuzzleDefinition,
  stickers: StickerState[],
): string {
  const hexToCode = new Map<string, string>();
  for (const c of def.officialPalette) {
    hexToCode.set(c.hex.toUpperCase(), c.code);
  }
  hexToCode.set(GRAY_MASK_COLOR.hex.toUpperCase(), 'X');
  hexToCode.set(DARK_GRAY_COLOR.hex.toUpperCase(), 'K');

  const lines: string[] = [];
  let cursor = 0;
  for (const face of def.faces) {
    let chunk = '';
    for (let i = 0; i < face.stickerCount; i++) {
      const st = stickers[cursor + i];
      if (!st) {
        chunk += 'X';
        continue;
      }
      if (st.opacity <= 0.02) {
        chunk += '.';
      } else if (
        st.opacity <= 0.45 &&
        st.color.toUpperCase() === GRAY_MASK_COLOR.hex.toUpperCase()
      ) {
        chunk += '-';
      } else {
        const code = hexToCode.get(st.color.toUpperCase());
        chunk += code ?? '?';
      }
    }
    lines.push(`${face.id}:${chunk}`);
    cursor += face.stickerCount;
  }
  return lines.join(' ');
}

export function parseTextToStickers(
  text: string,
  def: PuzzleDefinition,
  currentStickers: StickerState[],
): { stickers: StickerState[]; parsedCount: number; valid: boolean } {
  const lookup = buildCharLookup(def);
  const next = currentStickers.map((s) => ({ ...s }));

  const faceMap = new Map<string, { start: number; count: number }>();
  let offset = 0;
  for (const face of def.faces) {
    faceMap.set(face.id.toUpperCase(), { start: offset, count: face.stickerCount });
    offset += face.stickerCount;
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return { stickers: next, parsedCount: 0, valid: false };
  }

  const hasFaceTags = /\b[A-Za-z]{1,3}:/.test(trimmed);
  if (hasFaceTags) {
    const tokens = trimmed.split(/[\s,/;|]+/);
    let totalParsed = 0;
    for (const token of tokens) {
      const colonIdx = token.indexOf(':');
      if (colonIdx <= 0) continue;
      const faceId = token.slice(0, colonIdx).toUpperCase();
      const chars = token.slice(colonIdx + 1).toUpperCase();
      const meta = faceMap.get(faceId);
      if (!meta) continue;
      for (let i = 0; i < Math.min(chars.length, meta.count); i++) {
        const ch = chars[i];
        const mapped = lookup.get(ch);
        if (mapped) {
          next[meta.start + i] = { ...next[meta.start + i], ...mapped };
          totalParsed++;
        }
      }
    }
    return { stickers: next, parsedCount: totalParsed, valid: totalParsed > 0 };
  }

  const clean = trimmed.replace(/[\s,/|;:]+/g, '').toUpperCase();
  let parsedCount = 0;
  for (let i = 0; i < Math.min(clean.length, def.stickerCount); i++) {
    const ch = clean[i];
    const mapped = lookup.get(ch);
    if (mapped) {
      next[i] = { ...next[i], ...mapped };
      parsedCount++;
    }
  }
  return { stickers: next, parsedCount, valid: parsedCount > 0 };
}
