export type PuzzleType =
  | '3x3'
  | '2x2'
  | '4x4'
  | '5x5'
  | '6x6'
  | '7x7'
  | '2x2x3'
  | '3x3x2'
  | 'skewb'
  | 'pyraminx'
  | 'fto'
  | 'ivy'
  | 'fisher'
  | 'arrow3x3'
  | 'dino'
  | 'megaminx';

export type Lang = 'zh' | 'en';

export type ViewMode = '3d' | 'top' | 'net';

export type BodyStyle = 'black' | 'white' | 'stickerless';

export type BackdropMode = 'studio-dark' | 'studio-light' | 'checker-dark' | 'checker-light';

export type CameraPreset = 'iso-ufr' | 'iso-ubl' | 'top-oll' | 'front' | 'bottom' | 'reset';

export interface CameraAngles {
  x: number; // pitch (-89..89)
  y: number; // yaw (-180..180)
  z: number; // roll (-180..180)
}

export type ToolMode = 'view' | 'turn' | 'paint' | 'eyedropper' | 'eraser';

export type ArrowDirection = 0 | 1 | 2 | 3; // 0: Up, 1: Right, 2: Down, 3: Left

export interface StickerState {
  color: string;
  opacity: number; // 0 to 1
  arrow?: ArrowDirection | null;
}

export interface PaletteColor {
  id: string;
  code: string; // single char used in text notation
  label: string;
  hex: string;
}

export interface FaceMeta {
  id: string;
  label: string;
  defaultColorCode: string;
  stickerCount: number;
}

export interface PuzzlePreset {
  id: string;
  label: string;
  description: string;
  buildStickers: () => StickerState[];
}

export type PuzzleCategory = 'nxn' | 'cuboid' | 'shape-mod';

export interface FisherPiecePose {
  a: -1 | 0 | 1;
  y: -1 | 0 | 1;
  b: -1 | 0 | 1;
  quat: [number, number, number, number];
}

export interface PuzzleDefinition {
  id: PuzzleType;
  category: PuzzleCategory;
  name: string;
  shortName: string;
  englishName: string;
  stickerCount: number;
  hasArrows?: boolean;
  faces: FaceMeta[];
  officialPalette: PaletteColor[];
  presets: PuzzlePreset[];
}
