import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  applyLightingModeToBuiltPuzzle,
  applyPuzzleOpacityToBuiltPuzzle,
  applyStickerStateToMesh,
  buildPuzzleModel,
  BuiltPuzzle,
  MovablePiece,
} from '../three/puzzleBuilder';
import {
  applyTurnMoveToFisherPoses,
  applyTurnMoveToStickers,
  createInitialFisherPoses,
  findFisherSwipeTurnMove,
  findSwipeTurnMove,
  isFisherPoseInMoveSlice,
  TurnMoveSpec,
} from '../three/puzzleMoves';
import {
  CameraAngles,
  CameraPreset,
  FisherPiecePose,
  PuzzleType,
  StickerState,
  ToolMode,
} from '../types/puzzle';

export interface PuzzleViewport3DHandle {
  exportPng: (resolution: number) => string | null;
  setCameraPreset: (preset: CameraPreset) => void;
  setCameraAngles: (angles: CameraAngles) => void;
  enqueueTurn: (move: TurnMoveSpec, durationMs?: number) => void;
  clearTurnQueue: () => void;
}

interface PuzzleViewport3DProps {
  puzzleType: PuzzleType;
  stickers: StickerState[];
  fisherPoses?: FisherPiecePose[];
  toolMode: ToolMode;
  dragPaintMode: boolean;
  lightingEnabled?: boolean;
  puzzleOpacity?: number;
  onStickerClick: (stickerIndex: number, isSecondaryAction?: boolean) => void;
  onTurnCommit: (move: TurnMoveSpec) => void;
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

function getCameraPresetConfig(puzzleType: PuzzleType, preset: CameraPreset) {
  return puzzleType === 'fto'
    ? FTO_CAMERA_PRESET_POSITIONS[preset]
    : CAMERA_PRESET_POSITIONS[preset];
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
const _dragVec3 = new THREE.Vector3();
const _relVec3 = new THREE.Vector3();
const _spherical = new THREE.Spherical();

export const PuzzleViewport3D = forwardRef<
  PuzzleViewport3DHandle,
  PuzzleViewport3DProps
>(function PuzzleViewport3D(
  {
    puzzleType,
    stickers,
    fisherPoses,
    toolMode,
    dragPaintMode,
    lightingEnabled = false,
    puzzleOpacity = 1,
    onStickerClick,
    onTurnCommit,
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
  const onHoverStickerRef = useRef(onHoverSticker);
  const lightingEnabledRef = useRef(lightingEnabled);
  lightingEnabledRef.current = lightingEnabled;
  const puzzleOpacityRef = useRef(puzzleOpacity);
  puzzleOpacityRef.current = puzzleOpacity;
  const onCameraAnglesChangeRef = useRef(onCameraAnglesChange);
  const dragPaintModeRef = useRef(dragPaintMode);
  const stickersRef = useRef(stickers);
  const fisherPosesRef = useRef<FisherPiecePose[]>(
    fisherPoses ?? createInitialFisherPoses(),
  );
  const toolModeRef = useRef(toolMode);
  const puzzleTypeRef = useRef(puzzleType);
  const prevPuzzleTypeRef = useRef(puzzleType);

  onStickerClickRef.current = onStickerClick;
  onTurnCommitRef.current = onTurnCommit;
  onHoverStickerRef.current = onHoverSticker;
  onCameraAnglesChangeRef.current = onCameraAnglesChange;
  dragPaintModeRef.current = dragPaintMode;
  stickersRef.current = stickers;
  if (fisherPoses) fisherPosesRef.current = fisherPoses;
  toolModeRef.current = toolMode;
  puzzleTypeRef.current = puzzleType;

  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    puzzleRoot: THREE.Group;
    builtPuzzle: BuiltPuzzle | null;
    requestRender: () => void;
    setCameraGoal: (preset: CameraPreset, immediate?: boolean) => void;
    setCameraAngles: (angles: CameraAngles) => void;
    enqueueTurn: (move: TurnMoveSpec, durationMs?: number) => void;
    clearTurnQueue: () => void;
    syncFisherPoses: (poses: FisherPiecePose[]) => void;
    hoveredMesh: THREE.Mesh | null;
    isSoftwareGl: boolean;
    applyLighting: (enabled: boolean) => void;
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
    setCameraPreset: (preset: CameraPreset) => {
      engineRef.current?.setCameraGoal(preset);
    },
    setCameraAngles: (angles: CameraAngles) => {
      engineRef.current?.setCameraAngles(angles);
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

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.85;
    controls.minDistance = 3.4;
    controls.maxDistance = 12.5;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    controls.target.set(0, 0, 0);

    // Camera transition & roll state
    let cameraGoalActive = false;
    const cameraGoalPos = new THREE.Vector3();
    let cameraRollDeg = 0;
    let suppressAngleEmit = false;
    const lastEmittedAngles: CameraAngles = { x: 30, y: 42, z: 0 };
    let lastTime = performance.now();

    const readCameraAngles = (): CameraAngles => {
      const r = Math.max(0.001, camera.position.length());
      const x = Math.round(
        THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(camera.position.y / r, -1, 1))),
      );
      const y = Math.round(
        THREE.MathUtils.radToDeg(Math.atan2(camera.position.x, camera.position.z)),
      );
      const z = Math.round(cameraRollDeg);
      return { x, y, z };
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
      startTime: number;
      duration: number;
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
      const built = engineRef.current?.builtPuzzle;
      if (built) {
        if (puzzleTypeRef.current === 'fisher' && built.fisherPieceGroups) {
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
      const next = turnQueue.shift()!;
      const { move, duration } = next;

      turnPivot.position.copy(move.pivot);
      turnPivot.quaternion.identity();
      turnPivot.updateMatrixWorld(true);

      const slicePieces: MovablePiece[] = [];
      const fisherPieces: { index: number; group: THREE.Group }[] = [];

      if (puzzleTypeRef.current === 'fisher' && built.fisherPieceGroups) {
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
        startTime: now,
        duration: Math.max(40, duration),
      };
    };

    const clearTurnQueue = () => {
      turnQueue.length = 0;
      if (activeTurn) {
        const built = engineRef.current?.builtPuzzle;
        if (built) {
          if (puzzleTypeRef.current === 'fisher' && built.fisherPieceGroups) {
            for (const fp of activeTurn.fisherPieces) {
              built.group.add(fp.group);
            }
            applyFisherPosesToBuilt(fisherPosesRef.current);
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
          camera.position.lerp(cameraGoalPos, factor);
          cameraRollDeg = THREE.MathUtils.lerp(cameraRollDeg, 0, factor);
          if (camera.position.distanceTo(cameraGoalPos) < 0.015 && Math.abs(cameraRollDeg) < 0.2) {
            camera.position.copy(cameraGoalPos);
            cameraRollDeg = 0;
            cameraGoalActive = false;
          } else {
            keepAnimating = true;
          }
          camera.lookAt(controls.target);
        }

        if (!activeTurn && turnQueue.length > 0) {
          startNextTurnIfIdle(now);
        }

        if (activeTurn) {
          const rawT = Math.min(1, (now - activeTurn.startTime) / activeTurn.duration);
          const eased = 1 - Math.pow(1 - rawT, 3);
          turnPivot.quaternion.setFromAxisAngle(
            activeTurn.move.axis,
            activeTurn.move.angle * eased,
          );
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

        suppressAngleEmit = true;
        const controlsMoved = controls.update();
        suppressAngleEmit = false;
        if (Math.abs(cameraRollDeg) > 0.01) {
          camera.rotateZ(THREE.MathUtils.degToRad(cameraRollDeg));
          camera.updateMatrixWorld();
        }
        emitCameraAnglesIfChanged();
        if (controlsMoved && controls.enableDamping && !isSoftwareGl) {
          keepAnimating = true;
        }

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

    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', () => {
      cameraGoalActive = false;
    });

    const setCameraGoal = (preset: CameraPreset, immediate = false) => {
      const cfg = getCameraPresetConfig(puzzleTypeRef.current, preset);
      _targetPos.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      cameraGoalPos.copy(_targetPos);
      if (isSoftwareGl || immediate) {
        camera.position.copy(cameraGoalPos);
        cameraRollDeg = 0;
        controls.target.set(0, 0, 0);
        camera.lookAt(controls.target);
        controls.update();
        cameraGoalActive = false;
        emitCameraAnglesIfChanged();
      } else {
        cameraGoalActive = true;
      }
      requestRender();
    };

    const setCameraAngles = (angles: CameraAngles) => {
      cameraGoalActive = false;
      const r = THREE.MathUtils.clamp(camera.position.length() || 7.2, 3.4, 12.5);
      const pitch = THREE.MathUtils.clamp(angles.x, -89, 89);
      const phi = THREE.MathUtils.degToRad(90 - pitch);
      const theta = THREE.MathUtils.degToRad(angles.y);
      _spherical.set(r, phi, theta);
      camera.position.setFromSpherical(_spherical);
      cameraRollDeg = THREE.MathUtils.clamp(angles.z, -180, 180);
      lastEmittedAngles.x = Math.round(pitch);
      lastEmittedAngles.y = Math.round(angles.y);
      lastEmittedAngles.z = Math.round(cameraRollDeg);
      suppressAngleEmit = true;
      controls.update();
      if (Math.abs(cameraRollDeg) > 0.01) {
        camera.rotateZ(THREE.MathUtils.degToRad(cameraRollDeg));
        camera.updateMatrixWorld();
      }
      suppressAngleEmit = false;
      requestRender();
    };

    // Raycasting, Painting & Swipe-to-Turn Interaction
    const raycaster = new THREE.Raycaster();
    let downX = 0;
    let downY = 0;
    let downButton = 0;
    let isDragPainting = false;
    let lastPaintedInDrag = -1;
    let lastHoverTime = 0;

    const dom = renderer.domElement;
    const activePointers = new Set<number>();

    let swipeTurnActive = false;
    let swipePointerId: number | null = null;
    let dragPaintPointerId: number | null = null;
    let swipeStickerIndex = -1;
    let swipeFisherPieceIndex = -1;
    const swipeHitPoint = new THREE.Vector3();
    const swipeHitNormal = new THREE.Vector3();
    let swipeTriggered = false;

    const restoreRotate = () => {
      controls.enabled = true;
      controls.enableRotate =
        toolModeRef.current === 'turn' || toolModeRef.current === 'view'
          ? true
          : !dragPaintModeRef.current;
    };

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
      restoreRotate();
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

    const _hitWorldNormal = new THREE.Vector3();
    const _stickerWorldNormal = new THREE.Vector3();
    const _stickerWorldCenter = new THREE.Vector3();
    const _stickerWorldQuat = new THREE.Quaternion();
    const _camLookDir = new THREE.Vector3();

    const getHitStickerInfo = (
      clientX: number,
      clientY: number,
      allowBodyFallback = false,
    ): { mesh: THREE.Mesh; point: THREE.Vector3 } | null => {
      const built = engineRef.current?.builtPuzzle;
      if (!built) return null;
      const rect = dom.getBoundingClientRect();
      _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointerNdc, camera);
      const hits = raycaster.intersectObjects(built.stickerMeshes, false);
      if (hits.length > 0) {
        return { mesh: hits[0].object as THREE.Mesh, point: hits[0].point.clone() };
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

    const onPointerDown = (e: PointerEvent) => {
      // A primary pointerdown guarantees no stale touch pointers remain from an aborted gesture
      if (e.isPrimary) {
        activePointers.clear();
        if (swipeTurnActive) cancelSwipeTurn();
        if (isDragPainting) cancelDragPaint();
      }
      activePointers.add(e.pointerId);

      // Multi-touch (pinch/zoom/two-finger orbit): cancel any slice swipe or drag-paint
      if (activePointers.size >= 2) {
        if (swipeTurnActive) cancelSwipeTurn();
        if (isDragPainting) cancelDragPaint();
        controls.enabled = true;
        controls.enableRotate = true;
        return;
      }

      downX = e.clientX;
      downY = e.clientY;
      downButton = e.button;

      // Right mouse button always orbits the camera without turning slices or painting
      if (e.button === 2) {
        controls.enabled = true;
        controls.enableRotate = true;
        dom.style.cursor = 'grabbing';
        return;
      }

      const isTouch = e.pointerType === 'touch';
      const isPrimaryAction = e.button === 0 || isTouch;

      if (toolModeRef.current === 'turn' && isPrimaryAction) {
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
            controls.enableRotate = false;
            controls.enabled = false;
            dom.style.cursor = 'grabbing';
            if (!isTouch) {
              try {
                dom.setPointerCapture(e.pointerId);
              } catch {
                // Ignore if capture is unsupported
              }
            }
            // Stop OrbitControls._onPointerDown on the SAME dom element from grabbing this touch/drag
            e.preventDefault();
            e.stopImmediatePropagation();
            e.stopPropagation();
            return;
          }
        }
        // Tapped background in turn mode -> let OrbitControls rotate the camera
        controls.enabled = true;
        controls.enableRotate = true;
        return;
      }

      if (toolModeRef.current === 'paint' && dragPaintModeRef.current && isPrimaryAction) {
        isDragPainting = true;
        dragPaintPointerId = e.pointerId;
        lastPaintedInDrag = -1;
        controls.enableRotate = false;
        controls.enabled = false;
        if (!isTouch) {
          try {
            dom.setPointerCapture(e.pointerId);
          } catch {
            // Ignore if capture is unsupported
          }
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        const hit = getHitSticker(e.clientX, e.clientY, isTouch);
        if (hit) {
          const idx = hit.userData.stickerIndex as number;
          lastPaintedInDrag = idx;
          onStickerClickRef.current(idx, false);
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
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
              const move =
                puzzleTypeRef.current === 'fisher' && swipeFisherPieceIndex >= 0
                  ? findFisherSwipeTurnMove(
                      fisherPosesRef.current[swipeFisherPieceIndex],
                      swipeHitPoint,
                      _dragVec3,
                      swipeHitNormal,
                    )
                  : findSwipeTurnMove(
                      puzzleTypeRef.current,
                      swipeStickerIndex,
                      _dragVec3,
                      swipeHitNormal,
                    );
              if (move) {
                enqueueTurn(move, 165);
              }
            }
            swipeTriggered = true;
          }
        }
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

      if (swipeTurnActive) {
        if (e.pointerId === swipePointerId) {
          cancelSwipeTurn();
        }
        return;
      }

      if (isDragPainting) {
        if (e.pointerId === dragPaintPointerId) {
          cancelDragPaint();
          restoreRotate();
        }
        return;
      }

      if (downButton === 2) {
        restoreRotate();
        dom.style.cursor =
          toolModeRef.current === 'paint' && dragPaintModeRef.current
            ? 'crosshair'
            : 'grab';
      }

      if (e.target !== dom) return;

      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      const tapThreshold = e.pointerType === 'touch' ? 10 : 5;
      const isPaintLikeMode =
        toolModeRef.current === 'paint' ||
        toolModeRef.current === 'eyedropper' ||
        toolModeRef.current === 'eraser';
      if (dist < tapThreshold && isPaintLikeMode) {
        const hit = getHitSticker(e.clientX, e.clientY);
        if (hit) {
          const idx = hit.userData.stickerIndex as number;
          onStickerClickRef.current(idx, downButton === 2);
        }
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (swipeTurnActive && e.pointerId === swipePointerId) {
        cancelSwipeTurn();
      }
      if (isDragPainting && e.pointerId === dragPaintPointerId) {
        cancelDragPaint();
        restoreRotate();
      }
      if (activePointers.size === 0) {
        restoreRotate();
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onPointerLeave = (e: PointerEvent) => {
      // Touch browsers can fire pointerleave during active drags; rely on pointerup/pointercancel
      if (e.pointerType === 'touch') return;
      if (swipeTurnActive && e.pointerId === swipePointerId) {
        cancelSwipeTurn();
      }
      if (isDragPainting && e.pointerId === dragPaintPointerId) {
        cancelDragPaint();
        restoreRotate();
      }
      setHoveredMesh(null);
    };

    const onTouchMovePrevent = (e: TouchEvent) => {
      if (swipeTurnActive || isDragPainting || e.touches.length >= 1) {
        e.preventDefault();
      }
    };

    const onWindowBlur = () => {
      activePointers.clear();
      if (swipeTurnActive) cancelSwipeTurn();
      if (isDragPainting) {
        cancelDragPaint();
        restoreRotate();
      }
    };

    dom.addEventListener('pointerdown', onPointerDown, true);
    dom.addEventListener('pointerleave', onPointerLeave);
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

    const applyLighting = (enabled: boolean) => {
      hemiLight.visible = enabled;
      keyLight.visible = enabled;
      fillLight.visible = enabled;
      rimLight.visible = enabled;
      scene.environment = enabled ? envTex : null;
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
      controls,
      puzzleRoot,
      builtPuzzle: null,
      requestRender,
      setCameraGoal,
      setCameraAngles,
      enqueueTurn,
      clearTurnQueue,
      syncFisherPoses,
      hoveredMesh: null,
      isSoftwareGl,
      applyLighting,
    };

    applyLighting(lightingEnabledRef.current);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      dom.removeEventListener('pointerdown', onPointerDown, true);
      dom.removeEventListener('pointerleave', onPointerLeave);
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

  // Update OrbitControls enableRotate when dragPaintMode or toolMode toggles
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const allowRotate =
      toolMode === 'view' || toolMode === 'turn' ? true : !dragPaintMode;
    eng.controls.enabled = true;
    eng.controls.enableRotate = allowRotate;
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
    );
    eng.puzzleRoot.add(built.group);
    eng.builtPuzzle = built;
    applyLightingModeToBuiltPuzzle(built, lightingEnabledRef.current);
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

  // Toggle lighting / flat unlit true-color mode without rebuilding geometry or resetting view
  useEffect(() => {
    engineRef.current?.applyLighting(lightingEnabled);
  }, [lightingEnabled]);

  // Sync external Fisher poses (undo / reset / net scramble)
  useEffect(() => {
    if (!fisherPoses || puzzleType !== 'fisher') return;
    engineRef.current?.syncFisherPoses(fisherPoses);
  }, [fisherPoses, puzzleType]);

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
