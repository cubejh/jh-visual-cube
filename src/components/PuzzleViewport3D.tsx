import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  canEncodeVideo,
} from 'mediabunny';
import { PUZZLE_DEFINITIONS } from '../data/puzzleDefinitions';
import {
  applyIvyParityToBuilt,
  applyLightingModeToBuiltPuzzle,
  applyPuzzleOpacityToBuiltPuzzle,
  applySq1StateToBuilt,
  applyStickerStateToMesh,
  buildPuzzleModel,
  BuiltPuzzle,
  MovablePiece,
} from '../three/puzzleBuilder';
import {
  applyTurnMoveToFisherPoses,
  applyTurnMoveToStickers,
  createInitialFisherPoses,
  doesIvyMoveFlipParity,
  findClosestOrientationMoves,
  findFisherSwipeTurnMove,
  findSwipeTurnMove,
  getPuzzleMoves,
  isFisherPoseInMoveSlice,
  resolveIvyMoveForParity,
  TurnMoveSpec,
} from '../three/puzzleMoves';
import {
  applySq1MoveId,
  canSliceSq1,
  createSolvedSq1State,
  SQ1_EQ_RIGHT_INDEX,
} from '../three/sq1Model';
import {
  AnimationExportFormat,
  CameraAngles,
  CameraPreset,
  FisherPiecePose,
  FtoOrientationMode,
  GifExportOptions,
  IvyParity,
  PuzzleType,
  Sq1State,
  StickerState,
  ToolMode,
} from '../types/puzzle';

export interface PuzzleViewport3DHandle {
  exportPng: (resolution: number) => string | null;
  exportAlgorithmGif: (
    moves: TurnMoveSpec[],
    options: GifExportOptions,
  ) => Promise<Blob | null>;
  setCameraPreset: (preset: CameraPreset) => void;
  setCameraAngles: (angles: CameraAngles) => void;
  orientToCurrentCamera: () => { moves: TurnMoveSpec[]; changed: boolean } | null;
  enqueueTurn: (move: TurnMoveSpec, durationMs?: number) => void;
  clearTurnQueue: () => void;
}

interface PuzzleViewport3DProps {
  puzzleType: PuzzleType;
  stickers: StickerState[];
  fisherPoses?: FisherPiecePose[];
  sq1State?: Sq1State;
  ivyParity?: IvyParity;
  toolMode: ToolMode;
  dragPaintMode: boolean;
  lightIntensity?: number;
  puzzleOpacity?: number;
  ftoMode?: FtoOrientationMode;
  initialCameraAngles?: CameraAngles;
  onStickerClick: (stickerIndex: number, isSecondaryAction?: boolean) => void;
  onTurnCommit: (move: TurnMoveSpec) => void;
  onSq1StateChange?: (nextState: Sq1State) => void;
  onSq1SliceBlocked?: () => void;
  onIvyParityChange?: (nextParity: IvyParity) => void;
  onFtoModeChange?: (nextMode: FtoOrientationMode) => void;
  onHoverSticker?: (info: { index: number; faceId: string } | null) => void;
  onCameraAnglesChange?: (angles: CameraAngles) => void;
}

const CAMERA_PRESET_POSITIONS: Record<
  CameraPreset,
  { pos: [number, number, number]; up: [number, number, number] }
> = {
  'iso-ufr': { pos: [4.2, 3.6, 4.6], up: [0, 1, 0] },
  'iso-ubl': { pos: [-4.2, 3.6, -4.6], up: [0, 1, 0] },
  'top-oll': { pos: [0, 6.6, 0.08], up: [0, 1, 0] },
  front: { pos: [0, 0.15, 6.6], up: [0, 1, 0] },
  bottom: { pos: [0, -6.5, 0.25], up: [0, 1, 0] },
  reset: { pos: [4.2, 3.6, 4.6], up: [0, 1, 0] },
};

const FTO_CAMERA_PRESET_POSITIONS: Record<
  CameraPreset,
  { pos: [number, number, number]; up: [number, number, number] }
> = {
  'iso-ufr': { pos: [2.35, 1.2, 6.7], up: [0, 1, 0] },
  'iso-ubl': { pos: [-2.35, 1.2, -6.7], up: [0, 1, 0] },
  'top-oll': { pos: [0, 5.4, 3.8], up: [0, 1, 0] },
  front: { pos: [0, 0.05, 6.8], up: [0, 1, 0] },
  bottom: { pos: [0, -5.4, -3.8], up: [0, 1, 0] },
  reset: { pos: [2.35, 1.2, 6.7], up: [0, 1, 0] },
};

const FTO_FACE_CAMERA_PRESET_POSITIONS: Record<
  CameraPreset,
  { pos: [number, number, number]; up: [number, number, number] }
> = {
  'iso-ufr': { pos: [2.1, 5.95, 2.8], up: [0, 1, 0] },
  'iso-ubl': { pos: [-2.1, 5.95, -2.8], up: [0, 1, 0] },
  'top-oll': { pos: [0, 5.55, -3.92], up: [0, 1, 0] },
  front: { pos: [0, 5.55, 3.92], up: [0, 1, 0] },
  bottom: { pos: [0, -5.55, 3.92], up: [0, 1, 0] },
  reset: { pos: [2.1, 5.95, 2.8], up: [0, 1, 0] },
};

function getCameraPresetConfig(
  puzzleType: PuzzleType,
  preset: CameraPreset,
  ftoMode: FtoOrientationMode = 'corner',
) {
  if (puzzleType === 'fto') {
    return ftoMode === 'face'
      ? FTO_FACE_CAMERA_PRESET_POSITIONS[preset]
      : FTO_CAMERA_PRESET_POSITIONS[preset];
  }
  return CAMERA_PRESET_POSITIONS[preset];
}

// Reusable math objects outside render loop
const _pointerNdc = new THREE.Vector2();
const BASE_CAMERA_FOV = 36;

function computeCameraFov(aspect: number): number {
  if (aspect >= 1) return BASE_CAMERA_FOV;
  const baseHalfTan = Math.tan(THREE.MathUtils.degToRad(BASE_CAMERA_FOV) / 2);
  const adapted = THREE.MathUtils.radToDeg(
    2 * Math.atan(baseHalfTan / Math.max(0.25, aspect)),
  );
  return Math.min(adapted, 75);
}
const _targetPos = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _dragVec3 = new THREE.Vector3();
const _relVec3 = new THREE.Vector3();
const _qYaw = new THREE.Quaternion();
const _qPitch = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _lookMat = new THREE.Matrix4();
const _lookUp = new THREE.Vector3();
const _zeroVec = new THREE.Vector3(0, 0, 0);
const _readEuler = new THREE.Euler(0, 0, 0, 'YXZ');

export const PuzzleViewport3D = forwardRef<
  PuzzleViewport3DHandle,
  PuzzleViewport3DProps
>(function PuzzleViewport3D(
  {
    puzzleType,
    stickers,
    fisherPoses,
    sq1State,
    ivyParity,
    toolMode,
    dragPaintMode,
    lightIntensity = 0,
    puzzleOpacity = 1,
    ftoMode = 'corner',
    initialCameraAngles,
    onStickerClick,
    onTurnCommit,
    onSq1StateChange,
    onSq1SliceBlocked,
    onIvyParityChange,
    onFtoModeChange,
    onHoverSticker,
    onCameraAnglesChange,
  },
  ref,
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  // Latest callbacks & interactive state refs so Three.js mount effect runs once
  const onStickerClickRef = useRef(onStickerClick);
  const onTurnCommitRef = useRef(onTurnCommit);
  const onSq1StateChangeRef = useRef(onSq1StateChange);
  const onSq1SliceBlockedRef = useRef(onSq1SliceBlocked);
  const onIvyParityChangeRef = useRef(onIvyParityChange);
  const onFtoModeChangeRef = useRef(onFtoModeChange);
  const onHoverStickerRef = useRef(onHoverSticker);
  const lightIntensityRef = useRef(lightIntensity);
  lightIntensityRef.current = lightIntensity;
  const puzzleOpacityRef = useRef(puzzleOpacity);
  puzzleOpacityRef.current = puzzleOpacity;
  const ftoModeRef = useRef<FtoOrientationMode>(ftoMode);
  ftoModeRef.current = ftoMode;
  const initialCameraAnglesRef = useRef(initialCameraAngles);
  const onCameraAnglesChangeRef = useRef(onCameraAnglesChange);
  const dragPaintModeRef = useRef(dragPaintMode);
  const stickersRef = useRef(stickers);
  const fisherPosesRef = useRef<FisherPiecePose[]>(
    fisherPoses ?? createInitialFisherPoses(),
  );
  const sq1StateRef = useRef<Sq1State>(sq1State ?? createSolvedSq1State());
  const ivyParityRef = useRef<IvyParity>(ivyParity ?? 0);
  const toolModeRef = useRef(toolMode);
  const puzzleTypeRef = useRef(puzzleType);
  const prevPuzzleTypeRef = useRef(puzzleType);

  onStickerClickRef.current = onStickerClick;
  onTurnCommitRef.current = onTurnCommit;
  onSq1StateChangeRef.current = onSq1StateChange;
  onSq1SliceBlockedRef.current = onSq1SliceBlocked;
  onIvyParityChangeRef.current = onIvyParityChange;
  onFtoModeChangeRef.current = onFtoModeChange;
  onHoverStickerRef.current = onHoverSticker;
  onCameraAnglesChangeRef.current = onCameraAnglesChange;
  dragPaintModeRef.current = dragPaintMode;
  stickersRef.current = stickers;
  if (fisherPoses) fisherPosesRef.current = fisherPoses;
  if (sq1State) sq1StateRef.current = sq1State;
  if (ivyParity !== undefined) ivyParityRef.current = ivyParity;
  toolModeRef.current = toolMode;
  puzzleTypeRef.current = puzzleType;

  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    puzzleRoot: THREE.Group;
    turnPivot: THREE.Group;
    builtPuzzle: BuiltPuzzle | null;
    requestRender: () => void;
    setCameraGoal: (preset: CameraPreset, immediate?: boolean) => void;
    setCameraAngles: (angles: CameraAngles) => void;
    setCameraQuat: (nextQuat: THREE.Quaternion) => void;
    enqueueTurn: (move: TurnMoveSpec, durationMs?: number) => void;
    clearTurnQueue: () => void;
    syncFisherPoses: (poses: FisherPiecePose[]) => void;
    syncSq1State: (state: Sq1State) => void;
    syncIvyParity: (parity: IvyParity) => void;
    applyFisherPosesToBuilt: (poses: FisherPiecePose[]) => void;
    hoveredMesh: THREE.Mesh | null;
    isSoftwareGl: boolean;
    applyLighting: (intensity: number) => void;
  } | null>(null);

  useImperativeHandle(ref, () => ({
    exportPng: (resolution: number) => {
      const eng = engineRef.current;
      if (!eng) return null;
      const { renderer, scene, camera, hoveredMesh } = eng;
      const container = mountRef.current;
      if (!container) return null;

      // Temporarily clear hover highlight so export is pristine
      let prevEmissiveHex: number | null = null;
      if (hoveredMesh) {
        const mat = hoveredMesh.material as THREE.MeshPhysicalMaterial;
        if (mat.emissive) {
          prevEmissiveHex = mat.emissive.getHex();
          mat.emissive.setHex(0x000000);
        }
      }

      const prevW = container.clientWidth || 800;
      const prevH = container.clientHeight || 600;
      const prevPr = renderer.getPixelRatio();

      renderer.setPixelRatio(1);
      renderer.setSize(resolution, resolution, false);
      camera.fov = BASE_CAMERA_FOV;
      camera.aspect = 1;
      camera.updateProjectionMatrix();

      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      const dataUrl = renderer.domElement.toDataURL('image/png');

      // Restore display dimensions
      const restoredAspect = prevW / prevH;
      renderer.setPixelRatio(prevPr);
      renderer.setSize(prevW, prevH, false);
      camera.aspect = restoredAspect;
      camera.fov = computeCameraFov(restoredAspect);
      camera.updateProjectionMatrix();

      if (hoveredMesh && prevEmissiveHex !== null) {
        const mat = hoveredMesh.material as THREE.MeshPhysicalMaterial;
        if (mat.emissive) mat.emissive.setHex(prevEmissiveHex);
      }

      eng.requestRender();
      return dataUrl;
    },
    exportAlgorithmGif: async (
      moves: TurnMoveSpec[],
      options: GifExportOptions,
    ) => {
      const eng = engineRef.current;
      const container = mountRef.current;
      if (!eng || !container || !eng.builtPuzzle || moves.length === 0) {
        return null;
      }

      const { renderer, scene, camera, turnPivot, builtPuzzle: built, hoveredMesh } = eng;
      const pType = puzzleTypeRef.current;
      const format: AnimationExportFormat = options.format ?? 'gif';
      const isMp4 = format === 'mp4';
      const rawRes = Math.round(options.resolution);
      const maxRes = isMp4 ? 1080 : 800;
      const clampedRes = Math.max(160, Math.min(maxRes, rawRes));
      const res = isMp4 ? clampedRes - (clampedRes % 2) : clampedRes;
      const fps = Math.max(8, Math.min(30, Math.round(options.fps)));

      if (isMp4) {
        let supported = false;
        try {
          supported = await canEncodeVideo('avc', { width: res, height: res });
        } catch {
          supported = false;
        }
        if (!supported) {
          throw new Error('MP4_UNSUPPORTED');
        }
      }

      eng.clearTurnQueue();

      // Snapshot live puzzle state (prefer explicitly passed stickers so colors are always exact)
      const liveStickers = options.stickers ?? stickersRef.current;
      const savedStickers = liveStickers.map((s) => ({ ...s }));
      const savedFisher = fisherPosesRef.current.map((p) => ({
        ...p,
        quat: [...p.quat] as [number, number, number, number],
      }));
      const savedSq1: Sq1State = {
        u: [...sq1StateRef.current.u],
        d: [...sq1StateRef.current.d],
        eqFlipped: sq1StateRef.current.eqFlipped,
      };
      const savedIvyParity: IvyParity = ivyParityRef.current;
      const savedCamQuat = camera.quaternion.clone();
      const savedCamPos = camera.position.clone();
      const savedCamUp = camera.up.clone();
      const exportCamDist = savedCamPos.length() || 7.2;

      let prevEmissiveHex: number | null = null;
      if (hoveredMesh) {
        const mat = hoveredMesh.material as THREE.MeshPhysicalMaterial;
        if (mat.emissive) {
          prevEmissiveHex = mat.emissive.getHex();
          mat.emissive.setHex(0x000000);
        }
      }

      const prevW = container.clientWidth || 800;
      const prevH = container.clientHeight || 600;
      const prevPr = renderer.getPixelRatio();

      const offCanvas = document.createElement('canvas');
      offCanvas.width = res;
      offCanvas.height = res;
      const ctx = offCanvas.getContext('2d', { willReadFrequently: !isMp4 });
      if (!ctx) return null;

      let tempStickers = options.startFromSolved
        ? PUZZLE_DEFINITIONS[pType].presets[0].buildStickers()
        : savedStickers.map((s) => ({ ...s }));
      let tempFisher = options.startFromSolved
        ? createInitialFisherPoses()
        : savedFisher.map((p) => ({
            ...p,
            quat: [...p.quat] as [number, number, number, number],
          }));
      let tempSq1: Sq1State = options.startFromSolved
        ? createSolvedSq1State()
        : {
            u: [...savedSq1.u],
            d: [...savedSq1.d],
            eqFlipped: savedSq1.eqFlipped,
          };
      let tempIvyParity: IvyParity = options.startFromSolved ? 0 : savedIvyParity;

      const applyStickersToBuilt = (stickerList: StickerState[]) => {
        for (let i = 0; i < built.stickerMeshes.length; i++) {
          if (stickerList[i]) {
            applyStickerStateToMesh(
              built.stickerMeshes[i],
              stickerList[i],
              puzzleOpacityRef.current,
            );
          }
        }
      };

      const syncTempToBuilt = () => {
        if (pType === 'sq1' && built.sq1PieceGroups) {
          applySq1StateToBuilt(built.sq1PieceGroups, tempSq1);
          applyStickersToBuilt(tempStickers);
        } else if (pType === 'fisher' && built.fisherPieceGroups) {
          eng.applyFisherPosesToBuilt(tempFisher);
          applyStickersToBuilt(tempStickers);
        } else if (pType === 'ivy' && built.ivyParityVariants) {
          applyIvyParityToBuilt(
            built,
            tempIvyParity,
            tempStickers,
            puzzleOpacityRef.current,
          );
        } else {
          applyStickersToBuilt(tempStickers);
        }
      };

      // MP4 never supports alpha transparency; always render on a solid backdrop
      const isTransparent = !isMp4 && options.background === 'transparent';
      const bgHex = options.background === 'light' ? 0xe5e7eb : 0x121417;
      const bgCss = options.background === 'light' ? '#e5e7eb' : '#121417';

      const gif = isMp4 ? null : GIFEncoder();
      let mp4Target: BufferTarget | null = null;
      let mp4Output: Output | null = null;
      let videoSource: CanvasSource | null = null;
      let mp4CursorSec = 0;
      let mp4Started = false;
      let mp4Finalized = false;

      const renderToOffCanvas = () => {
        renderer.clear();
        renderer.render(scene, camera);

        if (isTransparent) {
          ctx.clearRect(0, 0, res, res);
        } else {
          ctx.fillStyle = bgCss;
          ctx.fillRect(0, 0, res, res);
        }
        ctx.drawImage(renderer.domElement, 0, 0, res, res);
      };

      const emitMp4Hold = async (durationMs: number) => {
        if (!videoSource) return;
        const totalSec = Math.max(1 / fps, durationMs / 1000);
        const maxSliceSec = 0.25;
        let remaining = totalSec;
        while (remaining > 1e-4) {
          const slice = remaining > maxSliceSec ? maxSliceSec : remaining;
          await videoSource.add(mp4CursorSec, slice);
          mp4CursorSec += slice;
          remaining -= slice;
        }
      };

      const captureFrame = async (delayMs: number, holdExtraMs = 0) => {
        renderToOffCanvas();

        if (isMp4) {
          await emitMp4Hold(Math.max(16, delayMs));
          if (holdExtraMs > 0) {
            await emitMp4Hold(holdExtraMs);
          }
          return;
        }

        if (!gif) return;
        const rgba = ctx.getImageData(0, 0, res, res).data;
        const frameDelay = Math.max(20, Math.round(delayMs + holdExtraMs));

        if (isTransparent) {
          // Quantize opaque pixels at rgb565 (255 colors) and reserve index 0 for transparency
          // so custom sticker colors stay faithful without 4-bit rgba4444 color shifting.
          const pixelCount = res * res;
          let opaqueCount = 0;
          for (let p = 0; p < pixelCount; p++) {
            if (rgba[p * 4 + 3] >= 128) opaqueCount++;
          }

          if (opaqueCount === 0) {
            gif.writeFrame(new Uint8Array(pixelCount), res, res, {
              palette: [[0, 0, 0]],
              delay: frameDelay,
              repeat: 0,
              transparent: true,
              transparentIndex: 0,
              dispose: 2,
            });
            return;
          }

          const opaqueRgba = new Uint8Array(opaqueCount * 4);
          let w = 0;
          for (let p = 0; p < pixelCount; p++) {
            const base = p * 4;
            if (rgba[base + 3] >= 128) {
              opaqueRgba[w++] = rgba[base];
              opaqueRgba[w++] = rgba[base + 1];
              opaqueRgba[w++] = rgba[base + 2];
              opaqueRgba[w++] = 255;
            }
          }

          const rgbPalette = quantize(opaqueRgba, 255, { format: 'rgb565' });
          const opaqueIndices = applyPalette(opaqueRgba, rgbPalette, 'rgb565');
          const palette: number[][] = [[0, 0, 0], ...rgbPalette];
          const index = new Uint8Array(pixelCount);
          let r = 0;
          for (let p = 0; p < pixelCount; p++) {
            if (rgba[p * 4 + 3] >= 128) {
              index[p] = opaqueIndices[r++] + 1;
            }
          }

          gif.writeFrame(index, res, res, {
            palette,
            delay: frameDelay,
            repeat: 0,
            transparent: true,
            transparentIndex: 0,
            dispose: 2,
          });
        } else {
          const palette = quantize(rgba, 256, { format: 'rgb565' });
          const index = applyPalette(rgba, palette, 'rgb565');
          gif.writeFrame(index, res, res, {
            palette,
            delay: frameDelay,
            repeat: 0,
            dispose: 1,
          });
        }
      };

      try {
        if (isMp4) {
          mp4Target = new BufferTarget();
          mp4Output = new Output({
            format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
            target: mp4Target,
          });
          videoSource = new CanvasSource(offCanvas, {
            codec: 'avc',
            quality: QUALITY_HIGH,
          });
          mp4Output.addVideoTrack(videoSource, { frameRate: fps });
          await mp4Output.start();
          mp4Started = true;
        }

        renderer.setPixelRatio(1);
        renderer.setSize(res, res, false);
        camera.fov = BASE_CAMERA_FOV;
        camera.aspect = 1;
        camera.updateProjectionMatrix();
        renderer.setClearColor(isTransparent ? 0x000000 : bgHex, isTransparent ? 0 : 1);

        syncTempToBuilt();
        options.onProgress?.(0.02);
        await captureFrame(Math.max(40, options.pauseStartMs));

        const stepsPerMove = Math.max(
          2,
          Math.round((options.moveDurationMs / 1000) * fps),
        );
        const stepDelay = Math.max(20, Math.round(options.moveDurationMs / stepsPerMove));

        for (let mIdx = 0; mIdx < moves.length; mIdx++) {
          const rawMove = moves[mIdx];
          if (pType === 'sq1' && rawMove.id === '/' && !canSliceSq1(tempSq1)) {
            continue;
          }

          // FTO `/` toggles smoothly between corner-front and face-front canonical views
          if (pType === 'fto' && rawMove.targetFtoMode) {
            const startQ = camera.quaternion.clone();
            const targetCoords =
              rawMove.targetFtoMode === 'face'
                ? FTO_FACE_CAMERA_PRESET_POSITIONS.front.pos
                : FTO_CAMERA_PRESET_POSITIONS.front.pos;
            _targetPos
              .set(targetCoords[0], targetCoords[1], targetCoords[2])
              .normalize()
              .multiplyScalar(exportCamDist);
            _lookUp.set(0, 1, 0);
            _lookMat.lookAt(_targetPos, _zeroVec, _lookUp);
            const targetQ = new THREE.Quaternion().setFromRotationMatrix(_lookMat).normalize();
            const transSteps = Math.max(stepsPerMove, Math.round(0.45 * fps));
            const transStepDelay = Math.max(20, Math.round(450 / transSteps));
            for (let s = 1; s <= transSteps; s++) {
              const rawT = s / transSteps;
              const eased = 1 - Math.pow(1 - rawT, 3);
              camera.quaternion.slerpQuaternions(startQ, targetQ, eased);
              camera.position.set(0, 0, exportCamDist).applyQuaternion(camera.quaternion);
              camera.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
              camera.updateMatrixWorld();
              const isLastStep = s === transSteps;
              const isLastMove = mIdx === moves.length - 1;
              const extraDelay =
                isLastStep && !isLastMove ? Math.max(0, options.betweenMoveMs) : 0;
              await captureFrame(transStepDelay, extraDelay);
            }
            options.onProgress?.(0.05 + 0.9 * ((mIdx + 1) / moves.length));
            await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
            continue;
          }

          const effMove =
            pType === 'ivy'
              ? resolveIvyMoveForParity(rawMove, tempIvyParity)
              : rawMove;

          turnPivot.position.copy(effMove.pivot);
          turnPivot.quaternion.identity();
          turnPivot.updateMatrixWorld(true);

          const slicePieces: MovablePiece[] = [];
          const fisherGroups: THREE.Group[] = [];
          const sq1Groups: THREE.Group[] = [];
          const ivyStartParity = tempIvyParity;

          if (pType === 'sq1' && built.sq1PieceGroups) {
            const byId = new Map<number, THREE.Group>();
            for (const gRef of built.sq1PieceGroups) byId.set(gRef.pieceId, gRef.group);
            const ids = new Set<number>();
            if (effMove.id === '/') {
              for (let k = 0; k < 6; k++) {
                ids.add(tempSq1.u[k]);
                ids.add(tempSq1.d[k]);
              }
              ids.add(SQ1_EQ_RIGHT_INDEX);
            } else if (effMove.axisKey === 'SQ1_U') {
              for (const pid of tempSq1.u) ids.add(pid);
            } else if (effMove.axisKey === 'SQ1_D') {
              for (const pid of tempSq1.d) ids.add(pid);
            }
            for (const pid of ids) {
              const grp = byId.get(pid);
              if (grp) {
                turnPivot.attach(grp);
                sq1Groups.push(grp);
              }
            }
          } else if (pType === 'fisher' && built.fisherPieceGroups) {
            for (let i = 0; i < built.fisherPieceGroups.length; i++) {
              const pose = tempFisher[i];
              const grp = built.fisherPieceGroups[i].group;
              if (pose && isFisherPoseInMoveSlice(pose, effMove)) {
                turnPivot.attach(grp);
                fisherGroups.push(grp);
              }
            }
          } else {
            for (const p of built.movablePieces) {
              _relVec3.copy(p.center).sub(effMove.pivot);
              const d = _relVec3.dot(effMove.axis);
              if (d >= effMove.minDot && d <= effMove.maxDot) {
                turnPivot.attach(p.mesh);
                slicePieces.push(p);
              }
            }
          }

          for (let s = 1; s <= stepsPerMove; s++) {
            const rawT = s / stepsPerMove;
            const eased = 1 - Math.pow(1 - rawT, 3);
            turnPivot.quaternion.setFromAxisAngle(
              effMove.axis,
              effMove.angle * eased,
            );
            const isLastStep = s === stepsPerMove;
            const isLastMove = mIdx === moves.length - 1;
            const extraDelay =
              isLastStep && !isLastMove ? Math.max(0, options.betweenMoveMs) : 0;
            await captureFrame(stepDelay, extraDelay);
          }

          // Commit move to temp state and restore piece hierarchy
          if (pType === 'sq1' && built.sq1PieceGroups) {
            for (const g of sq1Groups) built.group.add(g);
            turnPivot.quaternion.identity();
            const nextSq1 = applySq1MoveId(tempSq1, effMove.id);
            if (nextSq1) tempSq1 = nextSq1;
            applySq1StateToBuilt(built.sq1PieceGroups, tempSq1);
          } else if (pType === 'fisher' && built.fisherPieceGroups) {
            for (const g of fisherGroups) built.group.add(g);
            turnPivot.quaternion.identity();
            tempFisher = applyTurnMoveToFisherPoses(tempFisher, effMove);
            eng.applyFisherPosesToBuilt(tempFisher);
          } else if (pType === 'ivy' && built.ivyParityVariants) {
            const parentGroup = built.ivyParityVariants[ivyStartParity].group;
            for (const p of slicePieces) {
              parentGroup.add(p.mesh);
              p.mesh.position.copy(p.homePosition);
              p.mesh.quaternion.copy(p.homeQuaternion);
            }
            turnPivot.quaternion.identity();
            tempStickers = applyTurnMoveToStickers(
              'ivy',
              tempStickers,
              effMove,
              ivyStartParity,
            );
            if (doesIvyMoveFlipParity(effMove)) {
              tempIvyParity = ivyStartParity === 0 ? 1 : 0;
              applyIvyParityToBuilt(
                built,
                tempIvyParity,
                tempStickers,
                puzzleOpacityRef.current,
              );
            } else {
              applyStickersToBuilt(tempStickers);
            }
          } else {
            for (const p of slicePieces) {
              built.group.add(p.mesh);
              p.mesh.position.copy(p.homePosition);
              p.mesh.quaternion.copy(p.homeQuaternion);
            }
            turnPivot.quaternion.identity();
            tempStickers = applyTurnMoveToStickers(pType, tempStickers, effMove);
            applyStickersToBuilt(tempStickers);
          }

          options.onProgress?.(0.05 + 0.9 * ((mIdx + 1) / moves.length));
          // Yield to UI thread so progress bar updates smoothly
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        }

        await captureFrame(Math.max(60, options.pauseEndMs));

        if (isMp4 && mp4Output && videoSource && mp4Target) {
          videoSource.close();
          await mp4Output.finalize();
          mp4Finalized = true;
          if (!mp4Target.buffer) {
            throw new Error('MP4_EMPTY');
          }
          options.onProgress?.(1);
          return new Blob([mp4Target.buffer], { type: 'video/mp4' });
        }

        if (gif) {
          gif.finish();
          options.onProgress?.(1);
          return new Blob([gif.bytes()], { type: 'image/gif' });
        }
        return null;
      } catch (err) {
        if (mp4Output && mp4Started && !mp4Finalized) {
          try {
            await mp4Output.cancel();
          } catch {
            // ignore cancel error
          }
        }
        throw err;
      } finally {
        turnPivot.quaternion.identity();
        if (pType === 'sq1' && built.sq1PieceGroups) {
          applySq1StateToBuilt(built.sq1PieceGroups, savedSq1);
          applyStickersToBuilt(savedStickers);
        } else if (pType === 'fisher' && built.fisherPieceGroups) {
          eng.applyFisherPosesToBuilt(savedFisher);
          applyStickersToBuilt(savedStickers);
        } else if (pType === 'ivy' && built.ivyParityVariants) {
          applyIvyParityToBuilt(
            built,
            savedIvyParity,
            savedStickers,
            puzzleOpacityRef.current,
          );
        } else {
          applyStickersToBuilt(savedStickers);
        }

        const restoredAspect = prevW / prevH;
        renderer.setClearColor(0x000000, 0);
        renderer.setPixelRatio(prevPr);
        renderer.setSize(prevW, prevH, false);
        camera.quaternion.copy(savedCamQuat);
        camera.position.copy(savedCamPos);
        camera.up.copy(savedCamUp);
        camera.aspect = restoredAspect;
        camera.fov = computeCameraFov(restoredAspect);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();

        if (hoveredMesh && prevEmissiveHex !== null) {
          const mat = hoveredMesh.material as THREE.MeshPhysicalMaterial;
          if (mat.emissive) mat.emissive.setHex(prevEmissiveHex);
        }

        eng.requestRender();
      }
    },
    setCameraPreset: (preset: CameraPreset) => {
      engineRef.current?.setCameraGoal(preset);
    },
    setCameraAngles: (angles: CameraAngles) => {
      engineRef.current?.setCameraAngles(angles);
    },
    orientToCurrentCamera: () => {
      const eng = engineRef.current;
      if (!eng) return null;
      eng.clearTurnQueue();
      const pType = puzzleTypeRef.current;
      const mode = ftoModeRef.current;
      if (pType === 'fto' && mode === 'face') {
        _targetPos.set(0, 5.55, 3.92);
      } else {
        _targetPos.set(0, 0, 1);
      }
      _lookUp.set(0, 1, 0);
      _lookMat.lookAt(_targetPos, _zeroVec, _lookUp);
      const homeQuat = new THREE.Quaternion().setFromRotationMatrix(_lookMat).normalize();
      const best = findClosestOrientationMoves(
        pType,
        eng.camera.quaternion,
        homeQuat,
        mode,
      );
      if (best.moves.length > 0) {
        const nextCamQuat = best.quat.clone().multiply(eng.camera.quaternion).normalize();
        eng.setCameraQuat(nextCamQuat);
      }
      // Smoothly glide from the continuous oriented angle into the ideal canonical view
      eng.setCameraGoal('iso-ufr');
      return { moves: best.moves, changed: true };
    },
    enqueueTurn: (move: TurnMoveSpec, durationMs?: number) => {
      engineRef.current?.enqueueTurn(move, durationMs);
    },
    clearTurnQueue: () => {
      engineRef.current?.clearTurnQueue();
    },
  }));

  // Initialize Three.js scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    const scene = new THREE.Scene();
    scene.background = null; // Transparent background for PNG export

    const initAspect = width / height;
    const camera = new THREE.PerspectiveCamera(
      computeCameraFov(initAspect),
      initAspect,
      0.1,
      100,
    );
    camera.position.set(4.2, 3.6, 4.6);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    renderer.setSize(width, height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.userSelect = 'none';
    renderer.domElement.style.setProperty('-webkit-user-select', 'none');
    renderer.domElement.style.setProperty('-webkit-touch-callout', 'none');
    container.appendChild(renderer.domElement);

    // Studio environment IBL
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.72;
    pmremGenerator.dispose();

    // 3-Point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.55);
    keyLight.position.set(5, 8, 6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 24;
    const d = 3.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.65);
    fillLight.position.set(-6, 3, 4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 0.95);
    rimLight.position.set(-3, 5, -7);
    scene.add(rimLight);

    const puzzleRoot = new THREE.Group();
    scene.add(puzzleRoot);

    const turnPivot = new THREE.Group();
    puzzleRoot.add(turnPivot);

    // Unrestricted quaternion arcball camera (zero polar clamp, zero gimbal lock, full XYZ including Z roll)
    const MIN_DISTANCE = 3.4;
    const MAX_DISTANCE = 12.5;
    const ROTATE_SENSITIVITY = 0.0068;

    const quatFromPosition = (pos: THREE.Vector3, outQuat: THREE.Quaternion) => {
      const dir = _relVec3.copy(pos);
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      else dir.normalize();
      if (Math.abs(dir.y) > 0.999) {
        _lookUp.set(0, 0, dir.y > 0 ? -1 : 1);
      } else {
        _lookUp.set(0, 1, 0);
      }
      _lookMat.lookAt(pos, _zeroVec, _lookUp);
      outQuat.setFromRotationMatrix(_lookMat).normalize();
    };

    let camDistance = THREE.MathUtils.clamp(camera.position.length() || 7.2, MIN_DISTANCE, MAX_DISTANCE);
    const camQuat = new THREE.Quaternion();
    quatFromPosition(camera.position, camQuat);

    // Restore caller's live camera angles when mounting back from 2D net view
    const initAngles = initialCameraAnglesRef.current;
    if (initAngles) {
      const clampedX = THREE.MathUtils.clamp(initAngles.x, -180, 180);
      const clampedY = THREE.MathUtils.clamp(initAngles.y, -180, 180);
      const clampedZ = THREE.MathUtils.clamp(initAngles.z, -180, 180);
      _readEuler.set(
        THREE.MathUtils.degToRad(-clampedX),
        THREE.MathUtils.degToRad(clampedY),
        THREE.MathUtils.degToRad(clampedZ),
        'YXZ',
      );
      camQuat.setFromEuler(_readEuler).normalize();
    }

    const applyCameraTransform = () => {
      camera.quaternion.copy(camQuat);
      camera.position.set(0, 0, camDistance).applyQuaternion(camQuat);
      camera.up.set(0, 1, 0).applyQuaternion(camQuat);
      camera.updateMatrixWorld();
    };
    applyCameraTransform();

    // Smooth camera preset transition state
    let cameraGoalActive = false;
    const cameraGoalQuat = new THREE.Quaternion().copy(camQuat);
    let cameraGoalDistance = camDistance;

    // Smooth inertia angular velocity (radians/sec in camera screen frame)
    let velYaw = 0;
    let velPitch = 0;
    let velRoll = 0;
    let lastOrbitMoveTime = 0;

    let suppressAngleEmit = false;
    _readEuler.setFromQuaternion(camQuat, 'YXZ');
    const lastEmittedAngles: CameraAngles = {
      x: Math.round(THREE.MathUtils.radToDeg(-_readEuler.x)) || 0,
      y: Math.round(THREE.MathUtils.radToDeg(_readEuler.y)) || 0,
      z: Math.round(THREE.MathUtils.radToDeg(_readEuler.z)) || 0,
    };
    let lastTime = performance.now();

    const applyScreenOrbitDelta = (yawRad: number, pitchRad: number, rollRad = 0) => {
      if (yawRad !== 0) {
        _camUp.set(0, 1, 0).applyQuaternion(camQuat);
        _qYaw.setFromAxisAngle(_camUp, yawRad);
        camQuat.premultiply(_qYaw);
      }
      if (pitchRad !== 0) {
        _camRight.set(1, 0, 0).applyQuaternion(camQuat);
        _qPitch.setFromAxisAngle(_camRight, pitchRad);
        camQuat.premultiply(_qPitch);
      }
      if (rollRad !== 0) {
        _camFwd.set(0, 0, 1).applyQuaternion(camQuat);
        _qRoll.setFromAxisAngle(_camFwd, rollRad);
        camQuat.premultiply(_qRoll);
      }
      camQuat.normalize();
      applyCameraTransform();
    };

    const readCameraAngles = (): CameraAngles => {
      _readEuler.setFromQuaternion(camQuat, 'YXZ');
      // UI convention: +x = tilt camera UP above horizon, +y = orbit RIGHT, +z = roll
      const rawX = Math.round(THREE.MathUtils.radToDeg(-_readEuler.x));
      const rawY = Math.round(THREE.MathUtils.radToDeg(_readEuler.y));
      const rawZ = Math.round(THREE.MathUtils.radToDeg(_readEuler.z));
      return {
        x: rawX === 0 ? 0 : rawX,
        y: rawY === 0 ? 0 : rawY,
        z: rawZ === 0 ? 0 : rawZ,
      };
    };

    const emitCameraAnglesIfChanged = () => {
      if (suppressAngleEmit) return;
      const cur = readCameraAngles();
      if (
        cur.x !== lastEmittedAngles.x ||
        cur.y !== lastEmittedAngles.y ||
        cur.z !== lastEmittedAngles.z
      ) {
        lastEmittedAngles.x = cur.x;
        lastEmittedAngles.y = cur.y;
        lastEmittedAngles.z = cur.z;
        onCameraAnglesChangeRef.current?.(cur);
      }
    };

    // Queued layer turn animation state
    interface ActiveTurnState {
      move: TurnMoveSpec;
      pieces: MovablePiece[];
      fisherPieces: { index: number; group: THREE.Group }[];
      sq1Groups: THREE.Group[];
      ivyParityAtStart: IvyParity;
      startTime: number;
      duration: number;
      camStartQuat?: THREE.Quaternion;
      camTargetQuat?: THREE.Quaternion;
    }
    const turnQueue: { move: TurnMoveSpec; duration: number }[] = [];
    let activeTurn: ActiveTurnState | null = null;

    const applyFisherPosesToBuilt = (poses: FisherPiecePose[]) => {
      const built = engineRef.current?.builtPuzzle;
      if (!built?.fisherPieceGroups) return;
      for (let i = 0; i < built.fisherPieceGroups.length; i++) {
        const pose = poses[i];
        const grp = built.fisherPieceGroups[i].group;
        if (pose) {
          grp.position.set(0, 0, 0);
          grp.quaternion.set(pose.quat[0], pose.quat[1], pose.quat[2], pose.quat[3]);
        }
      }
    };

    const finalizeActiveTurn = () => {
      if (!activeTurn) return;
      if (activeTurn.camTargetQuat && activeTurn.move.targetFtoMode) {
        camQuat.copy(activeTurn.camTargetQuat).normalize();
        applyCameraTransform();
        emitCameraAnglesIfChanged();
        const nextMode = activeTurn.move.targetFtoMode;
        ftoModeRef.current = nextMode;
        onFtoModeChangeRef.current?.(nextMode);
        activeTurn = null;
        return;
      }
      const built = engineRef.current?.builtPuzzle;
      if (built) {
        if (puzzleTypeRef.current === 'sq1' && built.sq1PieceGroups) {
          for (const g of activeTurn.sq1Groups) {
            built.group.add(g);
          }
          turnPivot.quaternion.identity();
          const nextSq1 = applySq1MoveId(sq1StateRef.current, activeTurn.move.id);
          if (nextSq1) {
            sq1StateRef.current = nextSq1;
            applySq1StateToBuilt(built.sq1PieceGroups, nextSq1);
            onSq1StateChangeRef.current?.(nextSq1);
          } else {
            applySq1StateToBuilt(built.sq1PieceGroups, sq1StateRef.current);
          }
        } else if (puzzleTypeRef.current === 'fisher' && built.fisherPieceGroups) {
          const nextPoses = applyTurnMoveToFisherPoses(
            fisherPosesRef.current,
            activeTurn.move,
          );
          fisherPosesRef.current = nextPoses;
          for (const fp of activeTurn.fisherPieces) {
            built.group.add(fp.group);
          }
          turnPivot.quaternion.identity();
          applyFisherPosesToBuilt(nextPoses);
        } else if (puzzleTypeRef.current === 'ivy' && built.ivyParityVariants) {
          const oldParity = activeTurn.ivyParityAtStart;
          const parentGroup = built.ivyParityVariants[oldParity].group;
          for (const p of activeTurn.pieces) {
            parentGroup.add(p.mesh);
            p.mesh.position.copy(p.homePosition);
            p.mesh.quaternion.copy(p.homeQuaternion);
          }
          turnPivot.quaternion.identity();

          const nextStickers = applyTurnMoveToStickers(
            'ivy',
            stickersRef.current,
            activeTurn.move,
            oldParity,
          );
          stickersRef.current = nextStickers;

          if (doesIvyMoveFlipParity(activeTurn.move)) {
            const newParity: IvyParity = oldParity === 0 ? 1 : 0;
            ivyParityRef.current = newParity;
            applyIvyParityToBuilt(
              built,
              newParity,
              nextStickers,
              puzzleOpacityRef.current,
            );
            onIvyParityChangeRef.current?.(newParity);
          } else {
            for (let i = 0; i < built.stickerMeshes.length; i++) {
              if (nextStickers[i]) {
                applyStickerStateToMesh(
                  built.stickerMeshes[i],
                  nextStickers[i],
                  puzzleOpacityRef.current,
                );
              }
            }
          }
        } else {
          for (const p of activeTurn.pieces) {
            built.group.add(p.mesh);
            p.mesh.position.copy(p.homePosition);
            p.mesh.quaternion.copy(p.homeQuaternion);
          }
          turnPivot.quaternion.identity();

          const nextStickers = applyTurnMoveToStickers(
            puzzleTypeRef.current,
            stickersRef.current,
            activeTurn.move,
          );
          stickersRef.current = nextStickers;
          for (let i = 0; i < built.stickerMeshes.length; i++) {
            if (nextStickers[i]) {
              applyStickerStateToMesh(
                built.stickerMeshes[i],
                nextStickers[i],
                puzzleOpacityRef.current,
              );
            }
          }
        }
      } else {
        turnPivot.quaternion.identity();
      }
      const committedMove = activeTurn.move;
      activeTurn = null;
      onTurnCommitRef.current(committedMove);
    };

    const startNextTurnIfIdle = (now: number) => {
      if (activeTurn || turnQueue.length === 0) return;
      const built = engineRef.current?.builtPuzzle;
      if (!built) {
        turnQueue.length = 0;
        return;
      }

      while (turnQueue.length > 0) {
        const next = turnQueue.shift()!;
        const { duration } = next;
        const move =
          puzzleTypeRef.current === 'ivy'
            ? resolveIvyMoveForParity(next.move, ivyParityRef.current)
            : next.move;

        // Enforce SQ1 bandaging check before executing any `/` slice move
        if (puzzleTypeRef.current === 'sq1' && move.id === '/') {
          if (!canSliceSq1(sq1StateRef.current)) {
            onSq1SliceBlockedRef.current?.();
            continue;
          }
        }

        // Handle FTO `/` mode-switch camera transition smoothly in both directions
        if (puzzleTypeRef.current === 'fto' && move.targetFtoMode) {
          const camStartQuat = camQuat.clone();
          const targetCoords =
            move.targetFtoMode === 'face'
              ? FTO_FACE_CAMERA_PRESET_POSITIONS.front.pos
              : FTO_CAMERA_PRESET_POSITIONS.front.pos;
          _targetPos.set(targetCoords[0], targetCoords[1], targetCoords[2]);
          const camTargetQuat = new THREE.Quaternion();
          quatFromPosition(_targetPos, camTargetQuat);
          activeTurn = {
            move,
            pieces: [],
            fisherPieces: [],
            sq1Groups: [],
            ivyParityAtStart: ivyParityRef.current,
            startTime: now,
            duration: Math.max(380, duration),
            camStartQuat,
            camTargetQuat,
          };
          return;
        }

        turnPivot.position.copy(move.pivot);
        turnPivot.quaternion.identity();
        turnPivot.updateMatrixWorld(true);

        const slicePieces: MovablePiece[] = [];
        const fisherPieces: { index: number; group: THREE.Group }[] = [];
        const sq1Groups: THREE.Group[] = [];

        if (puzzleTypeRef.current === 'sq1' && built.sq1PieceGroups) {
          const st = sq1StateRef.current;
          const byId = new Map<number, THREE.Group>();
          for (const gRef of built.sq1PieceGroups) {
            byId.set(gRef.pieceId, gRef.group);
          }
          const ids = new Set<number>();
          if (move.id === '/') {
            for (let k = 0; k < 6; k++) {
              ids.add(st.u[k]);
              ids.add(st.d[k]);
            }
            ids.add(SQ1_EQ_RIGHT_INDEX);
          } else if (move.axisKey === 'SQ1_U') {
            for (const pid of st.u) ids.add(pid);
          } else if (move.axisKey === 'SQ1_D') {
            for (const pid of st.d) ids.add(pid);
          }
          for (const pid of ids) {
            const grp = byId.get(pid);
            if (grp) {
              turnPivot.attach(grp);
              sq1Groups.push(grp);
            }
          }
        } else if (puzzleTypeRef.current === 'fisher' && built.fisherPieceGroups) {
          const poses = fisherPosesRef.current;
          for (let i = 0; i < built.fisherPieceGroups.length; i++) {
            const pose = poses[i];
            const grp = built.fisherPieceGroups[i].group;
            if (pose && isFisherPoseInMoveSlice(pose, move)) {
              turnPivot.attach(grp);
              fisherPieces.push({ index: i, group: grp });
            }
          }
        } else {
          for (const p of built.movablePieces) {
            _relVec3.copy(p.center).sub(move.pivot);
            const d = _relVec3.dot(move.axis);
            if (d >= move.minDot && d <= move.maxDot) {
              turnPivot.attach(p.mesh);
              slicePieces.push(p);
            }
          }
        }

        activeTurn = {
          move,
          pieces: slicePieces,
          fisherPieces,
          sq1Groups,
          ivyParityAtStart: ivyParityRef.current,
          startTime: now,
          duration: Math.max(40, duration),
        };
        return;
      }
    };

    const clearTurnQueue = () => {
      turnQueue.length = 0;
      if (activeTurn) {
        const built = engineRef.current?.builtPuzzle;
        if (built) {
          if (puzzleTypeRef.current === 'sq1' && built.sq1PieceGroups) {
            for (const g of activeTurn.sq1Groups) {
              built.group.add(g);
            }
            applySq1StateToBuilt(built.sq1PieceGroups, sq1StateRef.current);
          } else if (puzzleTypeRef.current === 'fisher' && built.fisherPieceGroups) {
            for (const fp of activeTurn.fisherPieces) {
              built.group.add(fp.group);
            }
            applyFisherPosesToBuilt(fisherPosesRef.current);
          } else if (puzzleTypeRef.current === 'ivy' && built.ivyParityVariants) {
            const parentGroup =
              built.ivyParityVariants[activeTurn.ivyParityAtStart].group;
            for (const p of activeTurn.pieces) {
              parentGroup.add(p.mesh);
              p.mesh.position.copy(p.homePosition);
              p.mesh.quaternion.copy(p.homeQuaternion);
            }
          } else {
            for (const p of activeTurn.pieces) {
              built.group.add(p.mesh);
              p.mesh.position.copy(p.homePosition);
              p.mesh.quaternion.copy(p.homeQuaternion);
            }
          }
        }
        turnPivot.quaternion.identity();
        activeTurn = null;
      }
    };

    const syncFisherPoses = (poses: FisherPiecePose[]) => {
      fisherPosesRef.current = poses;
      if (!activeTurn && puzzleTypeRef.current === 'fisher') {
        applyFisherPosesToBuilt(poses);
        requestRender();
      }
    };

    const syncSq1State = (state: Sq1State) => {
      sq1StateRef.current = state;
      const built = engineRef.current?.builtPuzzle;
      if (!activeTurn && puzzleTypeRef.current === 'sq1' && built?.sq1PieceGroups) {
        applySq1StateToBuilt(built.sq1PieceGroups, state);
        requestRender();
      }
    };

    const syncIvyParity = (parity: IvyParity) => {
      ivyParityRef.current = parity;
      const built = engineRef.current?.builtPuzzle;
      if (
        !activeTurn &&
        puzzleTypeRef.current === 'ivy' &&
        built?.ivyParityVariants
      ) {
        applyIvyParityToBuilt(
          built,
          parity,
          stickersRef.current,
          puzzleOpacityRef.current,
        );
        requestRender();
      }
    };

    const enqueueTurn = (move: TurnMoveSpec, durationMs = 175) => {
      turnQueue.push({ move, duration: durationMs });
      if (!activeTurn) {
        startNextTurnIfIdle(performance.now());
      }
      requestRender();
    };

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min((now - lastTime) / 1000, 0.05);
        lastTime = now;

        let keepAnimating = false;
        if (cameraGoalActive) {
          const factor = isSoftwareGl ? 1 : 1 - Math.exp(-11 * dt);
          camQuat.slerp(cameraGoalQuat, factor).normalize();
          camDistance = THREE.MathUtils.lerp(camDistance, cameraGoalDistance, factor);
          const angleDiff = camQuat.angleTo(cameraGoalQuat);
          if (angleDiff < 0.004 && Math.abs(camDistance - cameraGoalDistance) < 0.015) {
            camQuat.copy(cameraGoalQuat);
            camDistance = cameraGoalDistance;
            cameraGoalActive = false;
          } else {
            keepAnimating = true;
          }
          applyCameraTransform();
        } else if (
          !isSoftwareGl &&
          !isOrbitDragging &&
          (Math.abs(velYaw) > 1e-4 || Math.abs(velPitch) > 1e-4 || Math.abs(velRoll) > 1e-4)
        ) {
          applyScreenOrbitDelta(velYaw * dt, velPitch * dt, velRoll * dt);
          const decay = Math.exp(-10 * dt);
          velYaw *= decay;
          velPitch *= decay;
          velRoll *= decay;
          if (Math.abs(velYaw) <= 1e-3 && Math.abs(velPitch) <= 1e-3 && Math.abs(velRoll) <= 1e-3) {
            velYaw = 0;
            velPitch = 0;
            velRoll = 0;
          } else {
            keepAnimating = true;
          }
        }

        if (!activeTurn && turnQueue.length > 0) {
          startNextTurnIfIdle(now);
        }

        if (activeTurn) {
          const rawT = Math.min(1, (now - activeTurn.startTime) / activeTurn.duration);
          const eased = 1 - Math.pow(1 - rawT, 3);
          if (activeTurn.camStartQuat && activeTurn.camTargetQuat) {
            camQuat.slerpQuaternions(
              activeTurn.camStartQuat,
              activeTurn.camTargetQuat,
              eased,
            );
            applyCameraTransform();
          } else {
            turnPivot.quaternion.setFromAxisAngle(
              activeTurn.move.axis,
              activeTurn.move.angle * eased,
            );
          }
          if (rawT >= 1) {
            finalizeActiveTurn();
            if (turnQueue.length > 0) {
              startNextTurnIfIdle(performance.now());
              keepAnimating = true;
            }
          } else {
            keepAnimating = true;
          }
        }

        emitCameraAnglesIfChanged();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || keepAnimating) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const setCameraGoal = (preset: CameraPreset, immediate = false) => {
      const cfg = getCameraPresetConfig(
        puzzleTypeRef.current,
        preset,
        ftoModeRef.current,
      );
      _targetPos.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      cameraGoalDistance = THREE.MathUtils.clamp(
        _targetPos.length() || 7.2,
        MIN_DISTANCE,
        MAX_DISTANCE,
      );
      quatFromPosition(_targetPos, cameraGoalQuat);
      velYaw = 0;
      velPitch = 0;
      velRoll = 0;
      if (isSoftwareGl || immediate) {
        camQuat.copy(cameraGoalQuat);
        camDistance = cameraGoalDistance;
        cameraGoalActive = false;
        applyCameraTransform();
        emitCameraAnglesIfChanged();
      } else {
        cameraGoalActive = true;
      }
      requestRender();
    };

    const setCameraAngles = (angles: CameraAngles) => {
      cameraGoalActive = false;
      velYaw = 0;
      velPitch = 0;
      velRoll = 0;
      const clampedX = THREE.MathUtils.clamp(angles.x, -180, 180);
      const clampedY = THREE.MathUtils.clamp(angles.y, -180, 180);
      const clampedZ = THREE.MathUtils.clamp(angles.z, -180, 180);
      _readEuler.set(
        THREE.MathUtils.degToRad(-clampedX),
        THREE.MathUtils.degToRad(clampedY),
        THREE.MathUtils.degToRad(clampedZ),
        'YXZ',
      );
      camQuat.setFromEuler(_readEuler).normalize();
      applyCameraTransform();
      lastEmittedAngles.x = Math.round(clampedX);
      lastEmittedAngles.y = Math.round(clampedY);
      lastEmittedAngles.z = Math.round(clampedZ);
      suppressAngleEmit = true;
      requestRender();
      suppressAngleEmit = false;
    };

    const setCameraQuat = (nextQuat: THREE.Quaternion) => {
      cameraGoalActive = false;
      velYaw = 0;
      velPitch = 0;
      velRoll = 0;
      camQuat.copy(nextQuat).normalize();
      applyCameraTransform();
      emitCameraAnglesIfChanged();
      requestRender();
    };

    // Unified Raycasting, Painting, Swipe-to-Turn & Unrestricted Orbit State Machine
    const raycaster = new THREE.Raycaster();
    let downX = 0;
    let downY = 0;
    let downButton = 0;
    let isDragPainting = false;
    let lastPaintedInDrag = -1;
    let lastHoverTime = 0;

    const dom = renderer.domElement;
    const activePointers = new Map<number, { x: number; y: number }>();

    let swipeTurnActive = false;
    let swipePointerId: number | null = null;
    let dragPaintPointerId: number | null = null;
    let isOrbitDragging = false;
    let orbitPointerId: number | null = null;
    let lastOrbitX = 0;
    let lastOrbitY = 0;

    // Two-finger gesture state (pinch zoom + twist Z roll + midpoint orbit)
    let isMultiTouching = false;
    let prevMultiDist = 0;
    let prevMultiAngle = 0;
    let prevMultiMidX = 0;
    let prevMultiMidY = 0;

    let swipeStickerIndex = -1;
    let swipeFisherPieceIndex = -1;
    const swipeHitPoint = new THREE.Vector3();
    const swipeHitNormal = new THREE.Vector3();
    let swipeTriggered = false;

    const releaseCaptureSafe = (pointerId: number | null) => {
      if (pointerId === null) return;
      try {
        if (dom.hasPointerCapture(pointerId)) {
          dom.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore if capture was already released by the browser
      }
    };

    const cancelSwipeTurn = () => {
      const id = swipePointerId;
      swipeTurnActive = false;
      swipeTriggered = false;
      swipePointerId = null;
      releaseCaptureSafe(id);
      dom.style.cursor =
        toolModeRef.current === 'paint' && dragPaintModeRef.current
          ? 'crosshair'
          : 'grab';
    };

    const cancelDragPaint = () => {
      const id = dragPaintPointerId;
      isDragPainting = false;
      lastPaintedInDrag = -1;
      dragPaintPointerId = null;
      releaseCaptureSafe(id);
    };

    const cancelOrbitDrag = () => {
      const id = orbitPointerId;
      isOrbitDragging = false;
      orbitPointerId = null;
      releaseCaptureSafe(id);
      dom.style.cursor =
        toolModeRef.current === 'paint' && dragPaintModeRef.current
          ? 'crosshair'
          : 'grab';
    };

    const beginMultiTouchState = () => {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) {
        isMultiTouching = false;
        return;
      }
      const p0 = pts[0];
      const p1 = pts[1];
      prevMultiDist = Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      prevMultiAngle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      prevMultiMidX = (p0.x + p1.x) * 0.5;
      prevMultiMidY = (p0.y + p1.y) * 0.5;
      isMultiTouching = true;
      cameraGoalActive = false;
      velYaw = 0;
      velPitch = 0;
      velRoll = 0;
    };

    const _hitWorldNormal = new THREE.Vector3();
    const _stickerWorldNormal = new THREE.Vector3();
    const _stickerWorldCenter = new THREE.Vector3();
    const _stickerWorldQuat = new THREE.Quaternion();
    const _camLookDir = new THREE.Vector3();

    const getHitStickerInfo = (
      clientX: number,
      clientY: number,
      allowBodyFallback = false,
    ): {
      mesh: THREE.Mesh;
      point: THREE.Vector3;
      faceNormal?: THREE.Vector3;
    } | null => {
      const built = engineRef.current?.builtPuzzle;
      if (!built) return null;
      const rect = dom.getBoundingClientRect();
      _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointerNdc, camera);
      const hits = raycaster.intersectObjects(built.stickerMeshes, false);
      if (hits.length > 0) {
        const hit0 = hits[0];
        let faceNormal: THREE.Vector3 | undefined;
        if (hit0.face) {
          faceNormal = hit0.face.normal
            .clone()
            .transformDirection(hit0.object.matrixWorld)
            .normalize();
        }
        return {
          mesh: hit0.object as THREE.Mesh,
          point: hit0.point.clone(),
          faceNormal,
        };
      }

      // On touch screens, if the finger lands on a black gap/bevel/edge of the cube,
      // snap to the nearest sticker on that face instead of rotating the camera.
      if (allowBodyFallback) {
        const bodyHits = raycaster.intersectObject(built.group, true);
        const bodyHit = bodyHits.find((h) => h.object instanceof THREE.Mesh && h.face);
        if (bodyHit && bodyHit.face) {
          _hitWorldNormal
            .copy(bodyHit.face.normal)
            .transformDirection(bodyHit.object.matrixWorld)
            .normalize();
          camera.getWorldDirection(_camLookDir);

          let bestSameFace: THREE.Mesh | null = null;
          let bestSameFaceDist = Infinity;
          let bestFacingCam: THREE.Mesh | null = null;
          let bestFacingCamDist = Infinity;

          for (let i = 0; i < built.stickerMeshes.length; i++) {
            const mesh = built.stickerMeshes[i];
            const idx = mesh.userData.stickerIndex as number;
            const meta = built.stickerMeta[idx];
            if (!meta) continue;
            if (!mesh.geometry.boundingSphere) {
              mesh.geometry.computeBoundingSphere();
            }
            const bs = mesh.geometry.boundingSphere;
            if (!bs) continue;

            _stickerWorldCenter.copy(bs.center).applyMatrix4(mesh.matrixWorld);
            const distSq = bodyHit.point.distanceToSquared(_stickerWorldCenter);

            mesh.getWorldQuaternion(_stickerWorldQuat);
            _stickerWorldNormal.copy(meta.normal).applyQuaternion(_stickerWorldQuat).normalize();

            if (_stickerWorldNormal.dot(_hitWorldNormal) > 0.65 && distSq < bestSameFaceDist) {
              bestSameFaceDist = distSq;
              bestSameFace = mesh;
            }
            if (_stickerWorldNormal.dot(_camLookDir) < 0 && distSq < bestFacingCamDist) {
              bestFacingCamDist = distSq;
              bestFacingCam = mesh;
            }
          }

          const chosen = bestSameFace ?? bestFacingCam;
          if (chosen) {
            return { mesh: chosen, point: bodyHit.point.clone() };
          }
        }
      }

      return null;
    };

    const getHitSticker = (
      clientX: number,
      clientY: number,
      allowBodyFallback = false,
    ): THREE.Mesh | null => {
      return getHitStickerInfo(clientX, clientY, allowBodyFallback)?.mesh ?? null;
    };

    const setHoveredMesh = (mesh: THREE.Mesh | null) => {
      const eng = engineRef.current;
      if (!eng) return;
      if (eng.hoveredMesh === mesh) return;
      if (eng.hoveredMesh) {
        const prevMat = eng.hoveredMesh.material as THREE.MeshPhysicalMaterial;
        if (prevMat.emissive) prevMat.emissive.setHex(0x000000);
      }
      eng.hoveredMesh = mesh;
      if (mesh) {
        const nextMat = mesh.material as THREE.MeshPhysicalMaterial;
        if (toolModeRef.current === 'view') {
          if (nextMat.emissive) nextMat.emissive.setHex(0x000000);
          dom.style.cursor = 'grab';
        } else {
          if (nextMat.emissive) {
            nextMat.emissive.setHex(toolModeRef.current === 'turn' ? 0x1e293b : 0x283244);
          }
          dom.style.cursor =
            toolModeRef.current === 'eyedropper'
              ? 'copy'
              : toolModeRef.current === 'turn'
                ? 'grab'
                : 'pointer';
        }
        onHoverStickerRef.current?.({
          index: mesh.userData.stickerIndex as number,
          faceId: mesh.userData.faceId as string,
        });
      } else {
        dom.style.cursor =
          toolModeRef.current === 'paint' && dragPaintModeRef.current
            ? 'crosshair'
            : 'grab';
        onHoverStickerRef.current?.(null);
      }
      requestRender();
    };

    const startOrbitDrag = (e: PointerEvent, isTouch: boolean) => {
      isOrbitDragging = true;
      orbitPointerId = e.pointerId;
      lastOrbitX = e.clientX;
      lastOrbitY = e.clientY;
      lastOrbitMoveTime = performance.now();
      cameraGoalActive = false;
      velYaw = 0;
      velPitch = 0;
      velRoll = 0;
      dom.style.cursor = 'grabbing';
      if (!isTouch) {
        try {
          dom.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if capture is unsupported
        }
      }
      e.preventDefault();
    };

    const onPointerDown = (e: PointerEvent) => {
      // A primary pointerdown guarantees no stale touch pointers remain from an aborted gesture
      if (e.isPrimary) {
        activePointers.clear();
        isMultiTouching = false;
        if (swipeTurnActive) cancelSwipeTurn();
        if (isDragPainting) cancelDragPaint();
        if (isOrbitDragging) cancelOrbitDrag();
      }
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // Multi-touch (pinch zoom + twist Z roll + midpoint orbit)
      if (activePointers.size >= 2) {
        if (swipeTurnActive) cancelSwipeTurn();
        if (isDragPainting) cancelDragPaint();
        if (isOrbitDragging) cancelOrbitDrag();
        beginMultiTouchState();
        e.preventDefault();
        return;
      }

      downX = e.clientX;
      downY = e.clientY;
      downButton = e.button;

      const isTouch = e.pointerType === 'touch';

      // Right mouse button always orbits freely without turning slices or painting
      if (e.button === 2) {
        startOrbitDrag(e, false);
        return;
      }

      const isPrimaryAction = e.button === 0 || isTouch;
      if (!isPrimaryAction) return;

      if (toolModeRef.current === 'turn') {
        const hitInfo = getHitStickerInfo(e.clientX, e.clientY, isTouch);
        const built = engineRef.current?.builtPuzzle;
        if (hitInfo && built) {
          const hit = hitInfo.mesh;
          const idx = hit.userData.stickerIndex as number;
          const meta = built.stickerMeta[idx];
          if (meta) {
            swipeTurnActive = true;
            swipePointerId = e.pointerId;
            swipeStickerIndex = idx;
            swipeHitPoint.copy(hitInfo.point);
            swipeHitNormal.copy(meta.normal);
            swipeFisherPieceIndex = -1;

            if (puzzleTypeRef.current === 'fisher' && built.fisherPieceGroups && hit.parent) {
              const fpIdx = built.fisherPieceGroups.findIndex((f) => f.group === hit.parent);
              if (fpIdx >= 0) {
                swipeFisherPieceIndex = fpIdx;
                swipeHitNormal.applyQuaternion(hit.parent.quaternion).normalize();
              }
            }

            swipeTriggered = false;
            dom.style.cursor = 'grabbing';
            if (!isTouch) {
              try {
                dom.setPointerCapture(e.pointerId);
              } catch {
                // Ignore if capture is unsupported
              }
            }
            e.preventDefault();
            return;
          }
        }
        // Background drag in turn mode -> unrestricted free camera orbit
        startOrbitDrag(e, isTouch);
        return;
      }

      if (toolModeRef.current === 'paint' && dragPaintModeRef.current) {
        isDragPainting = true;
        dragPaintPointerId = e.pointerId;
        lastPaintedInDrag = -1;
        if (!isTouch) {
          try {
            dom.setPointerCapture(e.pointerId);
          } catch {
            // Ignore if capture is unsupported
          }
        }
        e.preventDefault();
        const hit = getHitSticker(e.clientX, e.clientY, isTouch);
        if (hit) {
          const idx = hit.userData.stickerIndex as number;
          lastPaintedInDrag = idx;
          onStickerClickRef.current(idx, false);
        }
        return;
      }

      // Orbit mode, or paint/eyedropper/eraser drag-to-orbit (quick tap still edits sticker on pointerup)
      startOrbitDrag(e, isTouch);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      // Two-finger pinch zoom + twist Z roll + midpoint free orbit
      if (isMultiTouching && activePointers.size >= 2) {
        const pts = Array.from(activePointers.values());
        const p0 = pts[0];
        const p1 = pts[1];
        const curDist = Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y));
        const curAngle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
        const curMidX = (p0.x + p1.x) * 0.5;
        const curMidY = (p0.y + p1.y) * 0.5;

        const scaleRatio = prevMultiDist / curDist;
        camDistance = THREE.MathUtils.clamp(camDistance * scaleRatio, MIN_DISTANCE, MAX_DISTANCE);

        let dAngle = curAngle - prevMultiAngle;
        if (dAngle > Math.PI) dAngle -= Math.PI * 2;
        if (dAngle < -Math.PI) dAngle += Math.PI * 2;

        const dx = curMidX - prevMultiMidX;
        const dy = curMidY - prevMultiMidY;

        prevMultiDist = curDist;
        prevMultiAngle = curAngle;
        prevMultiMidX = curMidX;
        prevMultiMidY = curMidY;

        applyScreenOrbitDelta(-dx * ROTATE_SENSITIVITY, -dy * ROTATE_SENSITIVITY, dAngle);
        emitCameraAnglesIfChanged();
        requestRender();
        return;
      }

      if (swipeTurnActive) {
        if (e.pointerId !== swipePointerId) return;
        if (!swipeTriggered) {
          const dx = e.clientX - downX;
          const dy = e.clientY - downY;
          const threshold = e.pointerType === 'touch' ? 8 : 12;
          if (Math.hypot(dx, dy) >= threshold) {
            _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
            _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
            _dragVec3
              .copy(_camRight)
              .multiplyScalar(dx)
              .addScaledVector(_camUp, -dy);
            const normalDot = _dragVec3.dot(swipeHitNormal);
            _dragVec3.addScaledVector(swipeHitNormal, -normalDot);
            if (_dragVec3.lengthSq() > 1e-4) {
              _dragVec3.normalize();
              let move: TurnMoveSpec | null = null;
              if (puzzleTypeRef.current === 'sq1') {
                const sq1Moves = getPuzzleMoves('sq1');
                const byId = new Map(sq1Moves.map((m) => [m.id, m]));
                // Determine swipe axis: vertical slash `/` vs horizontal U/D twist `(±1,0)` / `(0,±1)`
                const horizDrag = new THREE.Vector3(_dragVec3.x, 0, _dragVec3.z);
                if (Math.abs(_dragVec3.y) > horizDrag.length() * 1.15) {
                  if (canSliceSq1(sq1StateRef.current)) {
                    move = byId.get('/') ?? null;
                  } else {
                    onSq1SliceBlockedRef.current?.();
                  }
                } else {
                  const torqueY =
                    swipeHitPoint.z * _dragVec3.x - swipeHitPoint.x * _dragVec3.z;
                  if (swipeHitPoint.y > 0.2) {
                    // U layer: +u = CW from top = negative torque around +Y
                    move = byId.get(torqueY < 0 ? '(1,0)' : '(-1,0)') ?? null;
                  } else if (swipeHitPoint.y < -0.2) {
                    // D layer: +d = CW from bottom = positive torque around +Y
                    move = byId.get(torqueY > 0 ? '(0,1)' : '(0,-1)') ?? null;
                  } else if (canSliceSq1(sq1StateRef.current)) {
                    move = byId.get('/') ?? null;
                  }
                }
              } else if (puzzleTypeRef.current === 'fisher' && swipeFisherPieceIndex >= 0) {
                move = findFisherSwipeTurnMove(
                  fisherPosesRef.current[swipeFisherPieceIndex],
                  swipeHitPoint,
                  _dragVec3,
                  swipeHitNormal,
                );
              } else {
                move = findSwipeTurnMove(
                  puzzleTypeRef.current,
                  swipeStickerIndex,
                  _dragVec3,
                  swipeHitNormal,
                  puzzleTypeRef.current === 'ivy' ? ivyParityRef.current : 0,
                );
              }
              if (move) {
                enqueueTurn(move, 165);
              }
            }
            swipeTriggered = true;
          }
        }
        return;
      }

      if (isOrbitDragging) {
        if (e.pointerId !== orbitPointerId) return;
        const now = performance.now();
        const dtSec = Math.max(0.008, Math.min(0.05, (now - lastOrbitMoveTime) / 1000));
        lastOrbitMoveTime = now;

        const dx = e.clientX - lastOrbitX;
        const dy = e.clientY - lastOrbitY;
        lastOrbitX = e.clientX;
        lastOrbitY = e.clientY;

        if (e.shiftKey) {
          // Shift + drag directly rolls around the camera's Z view axis
          const rect = dom.getBoundingClientRect();
          const cx = rect.left + rect.width * 0.5;
          const cy = rect.top + rect.height * 0.5;
          const aPrev = Math.atan2(lastOrbitY - dy - cy, lastOrbitX - dx - cx);
          const aCurr = Math.atan2(lastOrbitY - cy, lastOrbitX - cx);
          let dRoll = aCurr - aPrev;
          if (dRoll > Math.PI) dRoll -= Math.PI * 2;
          if (dRoll < -Math.PI) dRoll += Math.PI * 2;
          const rollStep = Math.abs(dRoll) < 0.5 ? dRoll : dx * ROTATE_SENSITIVITY;
          applyScreenOrbitDelta(0, 0, rollStep);
          velYaw = 0;
          velPitch = 0;
          velRoll = THREE.MathUtils.clamp(rollStep / dtSec, -6, 6);
        } else {
          const dYaw = -dx * ROTATE_SENSITIVITY;
          const dPitch = -dy * ROTATE_SENSITIVITY;
          applyScreenOrbitDelta(dYaw, dPitch, 0);
          velYaw = THREE.MathUtils.clamp(dYaw / dtSec, -8, 8);
          velPitch = THREE.MathUtils.clamp(dPitch / dtSec, -8, 8);
          velRoll = 0;
        }
        emitCameraAnglesIfChanged();
        requestRender();
        return;
      }

      if (isDragPainting) {
        if (e.pointerId !== dragPaintPointerId) return;
        const hit = getHitSticker(e.clientX, e.clientY);
        if (e.pointerType !== 'touch') {
          setHoveredMesh(hit);
        }
        if (hit) {
          const idx = hit.userData.stickerIndex as number;
          if (idx !== lastPaintedInDrag) {
            lastPaintedInDrag = idx;
            onStickerClickRef.current(idx, false);
          }
        }
        return;
      }

      // Skip hover raycasting on touch pointers or when hovering UI overlays
      if (e.pointerType === 'touch' || e.target !== dom) return;

      const now = performance.now();
      if (now - lastHoverTime < 40) return;
      lastHoverTime = now;
      const hit = getHitSticker(e.clientX, e.clientY);
      setHoveredMesh(hit);
    };

    const onPointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);

      if (isMultiTouching) {
        if (activePointers.size < 2) {
          isMultiTouching = false;
        } else {
          beginMultiTouchState();
        }
        return;
      }

      if (swipeTurnActive) {
        if (e.pointerId === swipePointerId) {
          cancelSwipeTurn();
        }
        return;
      }

      if (isDragPainting) {
        if (e.pointerId === dragPaintPointerId) {
          cancelDragPaint();
        }
        return;
      }

      const wasOrbiting = isOrbitDragging && e.pointerId === orbitPointerId;
      if (wasOrbiting) {
        cancelOrbitDrag();
        // If user barely moved before releasing, treat as click/tap (don't add momentum)
        const moveAge = performance.now() - lastOrbitMoveTime;
        if (moveAge > 90) {
          velYaw = 0;
          velPitch = 0;
          velRoll = 0;
        } else if (!isSoftwareGl) {
          requestRender();
        }
      }

      if (e.target !== dom) return;

      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      const tapThreshold = e.pointerType === 'touch' ? 10 : 5;
      const isPaintLikeMode =
        toolModeRef.current === 'paint' ||
        toolModeRef.current === 'eyedropper' ||
        toolModeRef.current === 'eraser';
      if (dist < tapThreshold && isPaintLikeMode) {
        velYaw = 0;
        velPitch = 0;
        velRoll = 0;
        const hit = getHitSticker(e.clientX, e.clientY);
        if (hit) {
          const idx = hit.userData.stickerIndex as number;
          onStickerClickRef.current(idx, downButton === 2);
        }
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) isMultiTouching = false;
      if (swipeTurnActive && e.pointerId === swipePointerId) {
        cancelSwipeTurn();
      }
      if (isDragPainting && e.pointerId === dragPaintPointerId) {
        cancelDragPaint();
      }
      if (isOrbitDragging && e.pointerId === orbitPointerId) {
        cancelOrbitDrag();
        velYaw = 0;
        velPitch = 0;
        velRoll = 0;
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cameraGoalActive = false;
      const zoomFactor = e.deltaY > 0 ? 1.08 : 1 / 1.08;
      camDistance = THREE.MathUtils.clamp(camDistance * zoomFactor, MIN_DISTANCE, MAX_DISTANCE);
      applyCameraTransform();
      requestRender();
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onPointerLeave = (e: PointerEvent) => {
      // Touch browsers can fire pointerleave during active drags; rely on pointerup/pointercancel
      if (e.pointerType === 'touch') return;
      if (!isOrbitDragging && !swipeTurnActive && !isDragPainting) {
        setHoveredMesh(null);
      }
    };

    const onTouchMovePrevent = (e: TouchEvent) => {
      if (swipeTurnActive || isDragPainting || isOrbitDragging || e.touches.length >= 1) {
        e.preventDefault();
      }
    };

    const onWindowBlur = () => {
      activePointers.clear();
      isMultiTouching = false;
      velYaw = 0;
      velPitch = 0;
      velRoll = 0;
      if (swipeTurnActive) cancelSwipeTurn();
      if (isDragPainting) cancelDragPaint();
      if (isOrbitDragging) cancelOrbitDrag();
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointerleave', onPointerLeave);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('contextmenu', onContextMenu);
    dom.addEventListener('touchmove', onTouchMovePrevent, { passive: false });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('blur', onWindowBlur);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    dom.addEventListener('webglcontextlost', onContextLost);
    dom.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(1, Math.floor(entry.contentRect.width));
      const h = Math.max(1, Math.floor(entry.contentRect.height));
      const aspect = w / h;
      camera.aspect = aspect;
      camera.fov = computeCameraFov(aspect);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      requestRender();
    });
    resizeObserver.observe(container);

    const applyLighting = (intensity: number) => {
      const clamped = Math.max(0, Math.min(2, Number.isFinite(intensity) ? intensity : 0));
      const enabled = clamped > 0.001;
      hemiLight.visible = enabled;
      keyLight.visible = enabled;
      fillLight.visible = enabled;
      rimLight.visible = enabled;
      if (enabled) {
        hemiLight.intensity = 0.85 * clamped;
        keyLight.intensity = 1.55 * clamped;
        fillLight.intensity = 0.65 * clamped;
        rimLight.intensity = 0.95 * clamped;
      }
      scene.environment = enabled ? envTex : null;
      scene.environmentIntensity = enabled ? clamped : 0;
      renderer.toneMapping = enabled
        ? THREE.ACESFilmicToneMapping
        : THREE.NoToneMapping;
      renderer.shadowMap.enabled = !isSoftwareGl && enabled;
      const eng = engineRef.current;
      if (eng?.builtPuzzle) {
        applyLightingModeToBuiltPuzzle(eng.builtPuzzle, enabled);
      }
      requestRender();
    };

    engineRef.current = {
      renderer,
      scene,
      camera,
      puzzleRoot,
      turnPivot,
      builtPuzzle: null,
      requestRender,
      setCameraGoal,
      setCameraAngles,
      setCameraQuat,
      enqueueTurn,
      clearTurnQueue,
      syncFisherPoses,
      syncSq1State,
      syncIvyParity,
      applyFisherPosesToBuilt,
      hoveredMesh: null,
      isSoftwareGl,
      applyLighting,
    };

    applyLighting(lightIntensityRef.current);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointerleave', onPointerLeave);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('touchmove', onTouchMovePrevent);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('blur', onWindowBlur);
      dom.removeEventListener('webglcontextlost', onContextLost);
      dom.removeEventListener('webglcontextrestored', onContextRestored);

      if (engineRef.current?.builtPuzzle) {
        engineRef.current.builtPuzzle.dispose();
      }
      envTex.dispose();
      renderer.dispose();
      if (dom.parentElement === container) {
        container.removeChild(dom);
      }
      engineRef.current = null;
    };
  }, []);

  // Update cursor when dragPaintMode or toolMode toggles
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.renderer.domElement.style.cursor =
      toolMode === 'paint' && dragPaintMode ? 'crosshair' : 'grab';
  }, [dragPaintMode, toolMode]);

  // Rebuild puzzle geometry when puzzleType changes
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    eng.clearTurnQueue();

    if (eng.builtPuzzle) {
      eng.puzzleRoot.remove(eng.builtPuzzle.group);
      eng.builtPuzzle.dispose();
      eng.builtPuzzle = null;
      eng.hoveredMesh = null;
    }

    const built = buildPuzzleModel(
      puzzleType,
      stickersRef.current,
      puzzleType === 'fisher' ? fisherPosesRef.current : undefined,
      puzzleType === 'sq1' ? sq1StateRef.current : undefined,
      puzzleType === 'ivy' ? ivyParityRef.current : undefined,
    );
    eng.puzzleRoot.add(built.group);
    eng.builtPuzzle = built;
    applyLightingModeToBuiltPuzzle(built, lightIntensityRef.current > 0.001);
    applyPuzzleOpacityToBuiltPuzzle(built, puzzleOpacityRef.current);

    const prevPuzzle = prevPuzzleTypeRef.current;
    prevPuzzleTypeRef.current = puzzleType;
    if (prevPuzzle !== puzzleType) {
      eng.setCameraGoal('iso-ufr', true);
    }

    if (!eng.isSoftwareGl) {
      eng.renderer.compile(eng.scene, eng.camera);
    }
    eng.requestRender();
  }, [puzzleType]);

  // Adjust lighting intensity (0 = flat unlit true-color mode, >0 = scaled studio lighting)
  useEffect(() => {
    engineRef.current?.applyLighting(lightIntensity);
  }, [lightIntensity]);

  // Sync external Fisher poses (undo / reset / net scramble)
  useEffect(() => {
    if (!fisherPoses || puzzleType !== 'fisher') return;
    engineRef.current?.syncFisherPoses(fisherPoses);
  }, [fisherPoses, puzzleType]);

  // Sync external Square-1 state (undo / reset)
  useEffect(() => {
    if (!sq1State || puzzleType !== 'sq1') return;
    engineRef.current?.syncSq1State(sq1State);
  }, [sq1State, puzzleType]);

  // Sync external Ivy parity (undo / reset / net rotation)
  useEffect(() => {
    if (ivyParity === undefined || puzzleType !== 'ivy') return;
    engineRef.current?.syncIvyParity(ivyParity);
  }, [ivyParity, puzzleType]);

  // Update whole-puzzle opacity (see-through body, core, and stickers) in-place
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng?.builtPuzzle) return;
    applyPuzzleOpacityToBuiltPuzzle(eng.builtPuzzle, puzzleOpacity);
    eng.requestRender();
  }, [puzzleOpacity]);

  // Update sticker colors & opacity in-place without rebuilding geometry
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng?.builtPuzzle) return;

    const meshes = eng.builtPuzzle.stickerMeshes;
    for (let i = 0; i < meshes.length; i++) {
      const st = stickers[i];
      if (st) {
        applyStickerStateToMesh(meshes[i], st, puzzleOpacityRef.current);
      }
    }
    eng.requestRender();
  }, [stickers]);

  return (
    <div className="relative w-full h-full">
      <div
        ref={mountRef}
        className="w-full h-full touch-none select-none"
        aria-label="3D 魔術方塊互動繪圖畫布"
      />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 text-slate-200 text-sm">
          WebGL 渲染內容暫時中斷，正在恢復畫布...
        </div>
      )}
    </div>
  );
});
