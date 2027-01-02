import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Code2,
  Compass,
  Copy,
  Crosshair,
  Download,
  Eraser,
  Film,
  LayoutGrid,
  Lightbulb,
  LightbulbOff,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Pipette,
  Play,
  RotateCcw,
  Shuffle,
  Undo2,
  Wrench,
} from 'lucide-react';
import { GifExportModal } from './components/GifExportModal';
import { WorkshopPanel } from './components/WorkshopPanel';
import {
  PuzzleNet2D,
  PuzzleNet2DHandle,
} from './components/PuzzleNet2D';
import {
  PuzzleViewport3D,
  PuzzleViewport3DHandle,
} from './components/PuzzleViewport3D';
import { TextNotationModal } from './components/TextNotationModal';
import {
  DARK_GRAY_COLOR,
  GRAY_MASK_COLOR,
  PUZZLE_DEFINITIONS,
  PUZZLE_GROUPS,
  PUZZLE_ORDER,
  STANDARD_6_PALETTE,
} from './data/puzzleDefinitions';
import {
  applyTurnMoveToFisherPoses,
  applyTurnMoveToStickers,
  createInitialFisherPoses,
  doesIvyMoveFlipParity,
  generateScrambleMoves,
  getQuickTurnGroups,
  parseAlgorithm,
  resolveIvyMoveForParity,
  TurnMoveGroup,
  TurnMoveSpec,
} from './three/puzzleMoves';
import {
  applySq1MoveId,
  canSliceSq1,
  createSolvedSq1State,
  parseSq1MoveId,
} from './three/sq1Model';
import {
  BackdropMode,
  CameraAngles,
  CameraPreset,
  FisherPiecePose,
  FtoOrientationMode,
  GifExportOptions,
  IvyParity,
  Lang,
  PuzzleType,
  Sq1State,
  StickerState,
  ToolMode,
  ViewMode,
} from './types/puzzle';

function invertSq1MoveId(id: string): string {
  if (id === '/') return '/';
  const parsed = parseSq1MoveId(id);
  if (!parsed || parsed.type !== 'twist') return id;
  const norm = (n: number) => {
    const r = ((n % 12) + 12) % 12;
    return r > 6 ? r - 12 : r;
  };
  return `(${norm(-parsed.u)},${norm(-parsed.d)})`;
}

const STANDARD_6_HEX_SET = new Set(
  STANDARD_6_PALETTE.map((c) => c.hex.toUpperCase()),
);

const BACKDROP_CLASSES: Record<BackdropMode, string> = {
  'studio-dark': 'bg-[#121417]',
  'studio-light': 'bg-neutral-200',
  'checker-dark': 'checkerboard-bg',
  'checker-light': 'checkerboard-bg-light',
};

const EXPORT_RESOLUTIONS = [1024, 2048, 4096] as const;

const PRESET_EN_LABELS: Record<string, string> = {
  solved: 'Solved',
  oll: 'OLL Top',
  f2l: 'F2L Mask',
  centers: 'Centers',
  'centers-only': 'Centers',
  checker: 'Checkerboard',
  gray: 'All Grey',
  'top-layer': 'Top Layer',
  l3e: 'L3E Edges',
  'leaves-only': 'Leaves Only',
  shepherd: 'B&W Arrows',
  'centers-arrow': 'Center Arrows',
  'last-layer': 'Last Layer',
  'corners-only': 'Corners Only',
};

const COLOR_EN_LABELS: Record<string, string> = {
  white: 'White',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  red: 'Red',
  orange: 'Orange',
  'light-orange': 'Light Orange',
  gray: 'Grey',
  'dark-gray': 'Dark Grey',
  purple: 'Purple',
  cream: 'Light Yellow',
  pink: 'Pink',
  lime: 'Lime',
  sky: 'Sky Blue',
};

export default function App() {
  const [lang, setLang] = useState<Lang>('zh');
  const isZh = lang === 'zh';
  const [puzzleType, setPuzzleType] = useState<PuzzleType>('3x3');
  const [viewMode, setViewMode] = useState<ViewMode>('3d');
  const [backdropMode, setBackdropMode] = useState<BackdropMode>('checker-dark');
  const [lightIntensityPct, setLightIntensityPct] = useState<number>(0);
  const [lightMenuOpen, setLightMenuOpen] = useState<boolean>(false);
  const [ftoMode, setFtoMode] = useState<FtoOrientationMode>('corner');
  const [orientedFeedback, setOrientedFeedback] = useState<boolean>(false);
  const orientTimerRef = useRef<number | null>(null);
  const lastNonZeroLightRef = useRef<number>(100);
  const lightMenuRef = useRef<HTMLDivElement | null>(null);

  const [puzzleStickers, setPuzzleStickers] = useState<
    Record<PuzzleType, StickerState[]>
  >(() => {
    const init = {} as Record<PuzzleType, StickerState[]>;
    for (const id of PUZZLE_ORDER) {
      init[id] = PUZZLE_DEFINITIONS[id].presets[0].buildStickers();
    }
    return init;
  });

  type UndoEntry =
    | {
        kind: 'snapshot';
        stickers: StickerState[];
        fisherPoses?: FisherPiecePose[];
        sq1State?: Sq1State;
        ivyParity?: IvyParity;
      }
    | {
        kind: 'turn';
        move: TurnMoveSpec;
        stickers: StickerState[];
        fisherPoses?: FisherPiecePose[];
        sq1State?: Sq1State;
        ivyParity?: IvyParity;
      };

  const [undoStacks, setUndoStacks] = useState<
    Record<PuzzleType, UndoEntry[]>
  >(() => {
    const init = {} as Record<PuzzleType, UndoEntry[]>;
    for (const id of PUZZLE_ORDER) {
      init[id] = [];
    }
    return init;
  });

  const [fisherPoses, setFisherPoses] = useState<FisherPiecePose[]>(() =>
    createInitialFisherPoses(),
  );
  const fisherUndoRef = useRef<FisherPiecePose[][]>([]);
  const [sq1State, setSq1State] = useState<Sq1State>(() =>
    createSolvedSq1State(),
  );
  const sq1StateRef = useRef<Sq1State>(sq1State);
  const prevSq1StateRef = useRef<Sq1State>(sq1State);
  const [ivyParity, setIvyParity] = useState<IvyParity>(0);
  const ivyParityRef = useRef<IvyParity>(0);
  const prevIvyParityRef = useRef<IvyParity>(0);
  const pendingUndoTurnsRef = useRef<number>(0);
  const pendingUndoPuzzleRef = useRef<PuzzleType | null>(null);
  const undoStacksRef = useRef(undoStacks);
  undoStacksRef.current = undoStacks;

  // Default toolMode is 'turn' (轉動方塊是第一欄位也是預設欄位)
  const [toolMode, setToolMode] = useState<ToolMode>('turn');
  const [dragPaintMode, setDragPaintMode] = useState<boolean>(false);

  // Brush & whole-puzzle opacity state
  const [brushColor, setBrushColor] = useState<string>('#FFD500');
  const [puzzleOpacity, setPuzzleOpacity] = useState<number>(1);
  const [customColors, setCustomColors] = useState<string[]>([
    '#EC4899',
    '#06B6D4',
    '#A855F7',
  ]);

  // Camera XYZ angles (degrees)
  const [cameraAngles, setCameraAngles] = useState<CameraAngles>({
    x: 30,
    y: 42,
    z: 0,
  });

  // UI state (start collapsed on narrow mobile screens so the 3D canvas has full width)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );
  const [miniNetOpen, setMiniNetOpen] = useState<boolean>(false);
  const [textModalOpen, setTextModalOpen] = useState<boolean>(false);
  const [gifModalOpen, setGifModalOpen] = useState<boolean>(false);
  const [presetMenuOpen, setPresetMenuOpen] = useState<boolean>(false);
  const [turnButtonsExpanded, setTurnButtonsExpanded] = useState<boolean>(false);
  const [workshopMode, setWorkshopMode] = useState<boolean>(false);
  const sidebarBeforeWorkshopRef = useRef<boolean>(false);
  const [algInput, setAlgInput] = useState<string>('');
  const [exportRes, setExportRes] = useState<number>(2048);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  const viewport3DRef = useRef<PuzzleViewport3DHandle | null>(null);
  const net2DRef = useRef<PuzzleNet2DHandle | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const definition = PUZZLE_DEFINITIONS[puzzleType];
  const activeStickers = puzzleStickers[puzzleType];
  const isNetSupported = puzzleType !== 'fisher';
  const sq1CanSlice = useMemo(() => canSliceSq1(sq1State), [sq1State]);
  const isLightingOn = lightIntensityPct > 0;
  const isColoringMode =
    toolMode === 'paint' || toolMode === 'eyedropper' || toolMode === 'eraser';

  const updateLightIntensity = useCallback((pct: number) => {
    const clamped = Math.max(0, Math.min(200, Math.round(pct / 5) * 5));
    setLightIntensityPct(clamped);
    if (clamped > 0) {
      lastNonZeroLightRef.current = clamped;
    }
  }, []);

  useEffect(() => {
    if (!lightMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (lightMenuRef.current && !lightMenuRef.current.contains(e.target as Node)) {
        setLightMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [lightMenuOpen]);

  const handleSq1StateChange = useCallback((next: Sq1State) => {
    prevSq1StateRef.current = sq1StateRef.current;
    sq1StateRef.current = next;
    setSq1State(next);
  }, []);

  const handleIvyParityChange = useCallback((next: IvyParity) => {
    prevIvyParityRef.current = ivyParityRef.current;
    ivyParityRef.current = next;
    setIvyParity(next);
  }, []);

  const toggleSidebar = useCallback((forceCollapsed?: boolean) => {
    setSidebarCollapsed((prev) => {
      const next = typeof forceCollapsed === 'boolean' ? forceCollapsed : !prev;
      if (next) {
        setToolMode('view');
        setDragPaintMode(false);
        setPresetMenuOpen(false);
      }
      return next;
    });
  }, []);

  const enterMode = useCallback((mode: ToolMode) => {
    setToolMode(mode);
    if (mode === 'view' || mode === 'turn') {
      setDragPaintMode(false);
    } else {
      setSidebarCollapsed(false);
    }
  }, []);

  const commitStickers = useCallback(
    (
      targetPuzzle: PuzzleType,
      next: StickerState[],
      nextFisherPoses?: FisherPiecePose[],
      nextSq1State?: Sq1State,
      nextIvyParity?: IvyParity,
    ) => {
      const currentFisher = targetPuzzle === 'fisher' ? fisherPoses : undefined;
      const currentSq1 = targetPuzzle === 'sq1' ? sq1StateRef.current : undefined;
      const currentIvyParity =
        targetPuzzle === 'ivy' ? ivyParityRef.current : undefined;
      setPuzzleStickers((prev) => {
        const current = prev[targetPuzzle];
        setUndoStacks((u) => ({
          ...u,
          [targetPuzzle]: [
            ...u[targetPuzzle].slice(-29),
            {
              kind: 'snapshot',
              stickers: current,
              fisherPoses: currentFisher,
              sq1State: currentSq1,
              ivyParity: currentIvyParity,
            },
          ],
        }));
        return { ...prev, [targetPuzzle]: next };
      });
      if (targetPuzzle === 'fisher') {
        setFisherPoses((prevP) => {
          fisherUndoRef.current = [...fisherUndoRef.current.slice(-29), prevP];
          return nextFisherPoses ?? prevP;
        });
      }
      if (targetPuzzle === 'sq1' && nextSq1State) {
        prevSq1StateRef.current = sq1StateRef.current;
        sq1StateRef.current = nextSq1State;
        setSq1State(nextSq1State);
      }
      if (targetPuzzle === 'ivy' && nextIvyParity !== undefined) {
        prevIvyParityRef.current = ivyParityRef.current;
        ivyParityRef.current = nextIvyParity;
        setIvyParity(nextIvyParity);
      }
    },
    [fisherPoses],
  );

  const handleUndo = useCallback(() => {
    const stack = undoStacksRef.current[puzzleType];
    if (stack.length === 0) return;
    const entry = stack[stack.length - 1];
    setUndoStacks((u) => ({
      ...u,
      [puzzleType]: u[puzzleType].slice(0, -1),
    }));

    if (entry.kind === 'turn' && viewMode !== 'net') {
      const inverseMove: TurnMoveSpec = {
        ...entry.move,
        id:
          puzzleType === 'sq1'
            ? invertSq1MoveId(entry.move.id)
            : entry.move.id,
        axis: entry.move.axis.clone(),
        pivot: entry.move.pivot.clone(),
        angle: -entry.move.angle,
      };
      pendingUndoTurnsRef.current += 1;
      pendingUndoPuzzleRef.current = puzzleType;
      viewport3DRef.current?.enqueueTurn(inverseMove, 165);
      return;
    }

    setPuzzleStickers((prev) => ({ ...prev, [puzzleType]: entry.stickers }));
    if (puzzleType === 'fisher') {
      if (entry.fisherPoses) {
        setFisherPoses(entry.fisherPoses);
      } else if (fisherUndoRef.current.length > 0) {
        const fStack = fisherUndoRef.current;
        const prevPose = fStack[fStack.length - 1];
        fisherUndoRef.current = fStack.slice(0, -1);
        setFisherPoses(prevPose);
      }
    }
    if (puzzleType === 'sq1' && entry.sq1State) {
      prevSq1StateRef.current = sq1StateRef.current;
      sq1StateRef.current = entry.sq1State;
      setSq1State(entry.sq1State);
    }
    if (puzzleType === 'ivy' && entry.ivyParity !== undefined) {
      prevIvyParityRef.current = ivyParityRef.current;
      ivyParityRef.current = entry.ivyParity;
      setIvyParity(entry.ivyParity);
    }
  }, [puzzleType, viewMode]);

  const handleStickerClick = useCallback(
    (stickerIndex: number, isSecondaryAction = false) => {
      if (toolMode === 'view' || toolMode === 'turn') {
        return;
      }

      const current = puzzleStickers[puzzleType];
      const clicked = current[stickerIndex];
      if (!clicked) return;

      if (isSecondaryAction || toolMode === 'eyedropper') {
        setBrushColor(clicked.color);
        setToolMode('paint');
        return;
      }

      const nextColor =
        toolMode === 'eraser' ? GRAY_MASK_COLOR.hex : brushColor;
      const nextOpacity = toolMode === 'eraser' ? 0 : 1;
      const isStandard6Color = STANDARD_6_HEX_SET.has(nextColor.toUpperCase());
      const nextArrow = definition.hasArrows
        ? toolMode === 'eraser' || !isStandard6Color
          ? null
          : (clicked.arrow ?? null)
        : undefined;

      if (
        clicked.color.toUpperCase() === nextColor.toUpperCase() &&
        Math.abs(clicked.opacity - nextOpacity) < 0.005 &&
        (!definition.hasArrows || clicked.arrow === nextArrow)
      ) {
        return;
      }

      const next = current.map((st, idx) =>
        idx === stickerIndex
          ? {
              color: nextColor,
              opacity: nextOpacity,
              ...(definition.hasArrows ? { arrow: nextArrow } : {}),
            }
          : st,
      );
      commitStickers(puzzleType, next);
    },
    [
      puzzleStickers,
      puzzleType,
      definition.hasArrows,
      toolMode,
      brushColor,
      commitStickers,
    ],
  );

  const handleTurnCommit = useCallback(
    (move: TurnMoveSpec) => {
      if (move.targetFtoMode) return;
      const isUndoTurn =
        pendingUndoTurnsRef.current > 0 &&
        pendingUndoPuzzleRef.current === puzzleType;
      if (isUndoTurn) {
        pendingUndoTurnsRef.current -= 1;
        if (pendingUndoTurnsRef.current === 0) {
          pendingUndoPuzzleRef.current = null;
        }
      }

      if (puzzleType === 'sq1') {
        if (!isUndoTurn) {
          const prevSq1 = prevSq1StateRef.current;
          setPuzzleStickers((prev) => {
            const current = prev[puzzleType];
            setUndoStacks((u) => ({
              ...u,
              [puzzleType]: [
                ...u[puzzleType].slice(-29),
                { kind: 'turn', move, stickers: current, sq1State: prevSq1 },
              ],
            }));
            return prev;
          });
        }
        return;
      }

      if (puzzleType === 'fisher') {
        setFisherPoses((prevP) => {
          if (!isUndoTurn) {
            setPuzzleStickers((prev) => {
              const current = prev[puzzleType];
              setUndoStacks((u) => ({
                ...u,
                [puzzleType]: [
                  ...u[puzzleType].slice(-29),
                  { kind: 'turn', move, stickers: current, fisherPoses: prevP },
                ],
              }));
              return prev;
            });
            fisherUndoRef.current = [...fisherUndoRef.current.slice(-29), prevP];
          }
          return applyTurnMoveToFisherPoses(prevP, move);
        });
        return;
      }

      if (puzzleType === 'ivy') {
        const oldParity = doesIvyMoveFlipParity(move)
          ? prevIvyParityRef.current
          : ivyParityRef.current;
        setPuzzleStickers((prev) => {
          const current = prev[puzzleType];
          const next = applyTurnMoveToStickers('ivy', current, move, oldParity);
          if (!isUndoTurn) {
            setUndoStacks((u) => ({
              ...u,
              [puzzleType]: [
                ...u[puzzleType].slice(-29),
                { kind: 'turn', move, stickers: current, ivyParity: oldParity },
              ],
            }));
          }
          return { ...prev, [puzzleType]: next };
        });
        return;
      }

      setPuzzleStickers((prev) => {
        const current = prev[puzzleType];
        const next = applyTurnMoveToStickers(puzzleType, current, move);
        if (!isUndoTurn) {
          setUndoStacks((u) => ({
            ...u,
            [puzzleType]: [
              ...u[puzzleType].slice(-29),
              { kind: 'turn', move, stickers: current },
            ],
          }));
        }
        return { ...prev, [puzzleType]: next };
      });
    },
    [puzzleType],
  );

  const handleRunMoves = useCallback(
    (moves: TurnMoveSpec[], durationPerMove = 165) => {
      if (moves.length === 0) return;
      if (viewMode === 'net') {
        if (puzzleType === 'sq1') {
          let nextSq1 = sq1StateRef.current;
          for (const m of moves) {
            const applied = applySq1MoveId(nextSq1, m.id);
            if (!applied) break;
            nextSq1 = applied;
          }
          if (nextSq1 !== sq1StateRef.current) {
            commitStickers(
              puzzleType,
              puzzleStickers[puzzleType],
              undefined,
              nextSq1,
            );
          }
          return;
        }
        if (puzzleType === 'fisher') {
          let nextP = fisherPoses;
          for (const m of moves) {
            nextP = applyTurnMoveToFisherPoses(nextP, m);
          }
          commitStickers(puzzleType, puzzleStickers[puzzleType], nextP);
          return;
        }
        if (puzzleType === 'ivy') {
          let nextParity: IvyParity = ivyParityRef.current;
          let next = puzzleStickers[puzzleType];
          for (const m of moves) {
            const eff = resolveIvyMoveForParity(m, nextParity);
            next = applyTurnMoveToStickers('ivy', next, eff, nextParity);
            if (doesIvyMoveFlipParity(eff)) {
              nextParity = nextParity === 0 ? 1 : 0;
            }
          }
          commitStickers(
            puzzleType,
            next,
            undefined,
            undefined,
            nextParity,
          );
          return;
        }
        let next = puzzleStickers[puzzleType];
        let hasTurn = false;
        for (const m of moves) {
          if (m.targetFtoMode) {
            setFtoMode(m.targetFtoMode);
            continue;
          }
          next = applyTurnMoveToStickers(puzzleType, next, m);
          hasTurn = true;
        }
        if (hasTurn) {
          commitStickers(puzzleType, next);
        }
        return;
      }
      for (const m of moves) {
        viewport3DRef.current?.enqueueTurn(m, durationPerMove);
      }
    },
    [
      viewMode,
      puzzleStickers,
      fisherPoses,
      puzzleType,
      commitStickers,
    ],
  );

  const handleExecuteAlgorithm = useCallback(() => {
    const parsed = parseAlgorithm(puzzleType, algInput, ftoMode);
    if (parsed.moves.length === 0) return;
    const speed = parsed.moves.length > 5 ? 110 : 160;
    handleRunMoves(parsed.moves, speed);
  }, [puzzleType, algInput, ftoMode, handleRunMoves]);

  const handleReverseAlgorithm = useCallback(() => {
    const parsed = parseAlgorithm(puzzleType, algInput, ftoMode);
    if (parsed.moves.length === 0) return;
    const inverseMoves: TurnMoveSpec[] = parsed.moves
      .slice()
      .reverse()
      .filter((m) => !m.targetFtoMode)
      .map((m) => ({
        ...m,
        id: puzzleType === 'sq1' ? invertSq1MoveId(m.id) : m.id,
        axis: m.axis.clone(),
        pivot: m.pivot.clone(),
        angle: -m.angle,
      }));
    if (inverseMoves.length === 0) return;
    const speed = inverseMoves.length > 5 ? 110 : 160;
    handleRunMoves(inverseMoves, speed);
  }, [puzzleType, algInput, ftoMode, handleRunMoves]);

  const handleEnterWorkshop = useCallback(() => {
    if (workshopMode) return;
    sidebarBeforeWorkshopRef.current = sidebarCollapsed;
    setWorkshopMode(true);
    setSidebarCollapsed(true);
    setPresetMenuOpen(false);
    setToolMode('view');
    setDragPaintMode(false);
  }, [workshopMode, sidebarCollapsed]);

  const handleExitWorkshop = useCallback(() => {
    if (!workshopMode) return;
    setWorkshopMode(false);
    setSidebarCollapsed(sidebarBeforeWorkshopRef.current);
  }, [workshopMode]);

  const handleScramble = useCallback(() => {
    viewport3DRef.current?.clearTurnQueue();
    const seq = generateScrambleMoves(puzzleType, ftoMode);
    handleRunMoves(seq, viewMode === 'net' ? 0 : 85);
  }, [puzzleType, ftoMode, viewMode, handleRunMoves]);

  const handleOrientToCamera = useCallback(() => {
    const res = viewport3DRef.current?.orientToCurrentCamera();
    if (!res) return;
    if (res.moves.length > 0) {
      if (puzzleType === 'fisher') {
        let nextP = fisherPoses;
        for (const m of res.moves) {
          nextP = applyTurnMoveToFisherPoses(nextP, m);
        }
        commitStickers(puzzleType, puzzleStickers[puzzleType], nextP);
      } else if (puzzleType === 'ivy') {
        let nextParity: IvyParity = ivyParityRef.current;
        let next = puzzleStickers[puzzleType];
        for (const m of res.moves) {
          const eff = resolveIvyMoveForParity(m, nextParity);
          next = applyTurnMoveToStickers('ivy', next, eff, nextParity);
          if (doesIvyMoveFlipParity(eff)) {
            nextParity = nextParity === 0 ? 1 : 0;
          }
        }
        commitStickers(
          puzzleType,
          next,
          undefined,
          undefined,
          nextParity,
        );
      } else if (puzzleType !== 'sq1') {
        let next = puzzleStickers[puzzleType];
        for (const m of res.moves) {
          next = applyTurnMoveToStickers(puzzleType, next, m);
        }
        commitStickers(puzzleType, next);
      }
    }
    setOrientedFeedback(true);
    if (orientTimerRef.current) window.clearTimeout(orientTimerRef.current);
    orientTimerRef.current = window.setTimeout(() => {
      setOrientedFeedback(false);
    }, 1000);
  }, [puzzleType, puzzleStickers, fisherPoses, commitStickers]);

  const getPresetLabel = useCallback(
    (presetId: string, zhLabel: string) =>
      isZh ? zhLabel : PRESET_EN_LABELS[presetId] ?? zhLabel,
    [isZh],
  );

  const handleSelectPreset = (presetId: string) => {
    const preset = definition.presets.find((p) => p.id === presetId);
    if (!preset) return;
    pendingUndoTurnsRef.current = 0;
    pendingUndoPuzzleRef.current = null;
    viewport3DRef.current?.clearTurnQueue();
    commitStickers(
      puzzleType,
      preset.buildStickers(),
      puzzleType === 'fisher' ? createInitialFisherPoses() : undefined,
      puzzleType === 'sq1' ? createSolvedSq1State() : undefined,
      puzzleType === 'ivy' ? 0 : undefined,
    );
    setPresetMenuOpen(false);
  };

  const handleSwitchView = (nextView: ViewMode) => {
    if (nextView === 'net' && !isNetSupported) return;
    setViewMode(nextView);
    if (nextView === 'net') return;
    if (nextView === 'top') {
      requestAnimationFrame(() => {
        viewport3DRef.current?.setCameraPreset('top-oll');
      });
    } else if (nextView === '3d' && viewMode === 'top') {
      requestAnimationFrame(() => {
        viewport3DRef.current?.setCameraPreset('iso-ufr');
      });
    }
  };

  const handleCameraPreset = (preset: CameraPreset) => {
    if (viewMode === 'net') {
      setViewMode(preset === 'top-oll' ? 'top' : '3d');
      requestAnimationFrame(() => {
        viewport3DRef.current?.setCameraPreset(preset);
      });
      return;
    }
    if (preset === 'top-oll') setViewMode('top');
    else if (viewMode === 'top') setViewMode('3d');
    viewport3DRef.current?.setCameraPreset(preset);
  };

  const updateAngle = (axis: keyof CameraAngles, value: number) => {
    const num = Number.isFinite(value) ? value : 0;
    const clamped = Math.max(-180, Math.min(180, Math.round(num)));
    const next = { ...cameraAngles, [axis]: clamped };
    setCameraAngles(next);
    if (viewMode === 'net') {
      setViewMode('3d');
      requestAnimationFrame(() => {
        viewport3DRef.current?.setCameraAngles(next);
      });
    } else {
      viewport3DRef.current?.setCameraAngles(next);
    }
  };

  const handleCustomColorPick = (hex: string) => {
    const normalized = hex.toUpperCase();
    setBrushColor(normalized);
    enterMode('paint');
    setCustomColors((prev) => {
      if (prev.includes(normalized)) return prev;
      return [normalized, ...prev].slice(0, 4);
    });
  };

  const dataUrlToPngBlob = (dataUrl: string): Blob => {
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    const binary = window.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: 'image/png' });
  };

  const captureCurrentPngDataUrl = async (): Promise<string | null> => {
    if (viewMode === 'net') {
      return (await net2DRef.current?.exportPng(exportRes)) ?? null;
    }
    return viewport3DRef.current?.exportPng(exportRes) ?? null;
  };

  const setTemporaryCopyStatus = (status: 'copied' | 'error', ms = 1600) => {
    setCopyStatus(status);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopyStatus('idle');
    }, ms);
  };

  const handleCopyPng = async () => {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      setTemporaryCopyStatus('error', 1800);
      return;
    }
    try {
      if (viewMode === 'net') {
        const blobPromise = captureCurrentPngDataUrl().then((dataUrl) => {
          if (!dataUrl) throw new Error('Failed to render PNG');
          return dataUrlToPngBlob(dataUrl);
        });
        try {
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': blobPromise }),
          ]);
        } catch {
          const blob = await blobPromise;
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': blob }),
          ]);
        }
      } else {
        const dataUrl = viewport3DRef.current?.exportPng(exportRes) ?? null;
        if (!dataUrl) {
          setTemporaryCopyStatus('error', 1800);
          return;
        }
        const blob = dataUrlToPngBlob(dataUrl);
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': blob }),
        ]);
      }
      setTemporaryCopyStatus('copied', 1600);
    } catch {
      setTemporaryCopyStatus('error', 1800);
    }
  };

  const handleExportPng = async () => {
    const dataUrl = await captureCurrentPngDataUrl();
    if (!dataUrl) return;

    const link = document.createElement('a');
    link.download = `jh-visual-cube-${puzzleType}-${viewMode}-${exportRes}px.png`;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenGifModal = () => {
    if (viewMode === 'net') {
      setViewMode('3d');
    }
    setGifModalOpen(true);
  };

  const handleGenerateGif = useCallback(
    async (moves: TurnMoveSpec[], options: GifExportOptions) => {
      if (!viewport3DRef.current) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
      }
      return (
        (await viewport3DRef.current?.exportAlgorithmGif(moves, {
          ...options,
          stickers: options.stickers ?? activeStickers,
          ftoMode: options.ftoMode ?? (puzzleType === 'fto' ? ftoMode : undefined),
        })) ?? null
      );
    },
    [activeStickers, puzzleType, ftoMode],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (e.key.toLowerCase() === 'h') {
        toggleSidebar();
      } else if (e.key.toLowerCase() === 't') {
        enterMode('turn');
      } else if (e.key.toLowerCase() === 'v') {
        enterMode('view');
      } else if (e.key.toLowerCase() === 'b') {
        setDragPaintMode((d) => (toolMode === 'paint' ? !d : d));
        enterMode('paint');
      } else if (e.key.toLowerCase() === 'i') {
        enterMode('eyedropper');
      } else if (e.key.toLowerCase() === 'e') {
        enterMode('eraser');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, toggleSidebar, enterMode, toolMode]);

  const canUndo = undoStacks[puzzleType].length > 0;
  const opacityPct = Math.round(puzzleOpacity * 100);
  const turnGroups = useMemo(
    () => getQuickTurnGroups(puzzleType, ftoMode),
    [puzzleType, ftoMode],
  );

  const paletteItems = useMemo(
    () => [...definition.officialPalette, GRAY_MASK_COLOR, DARK_GRAY_COLOR],
    [definition],
  );

  const renderTurnGroupCard = (grp: TurnMoveGroup, isRotation = false) => {
    const colClass =
      grp.columns === 4
        ? 'grid-cols-4'
        : grp.columns === 3
          ? 'grid-cols-3'
          : grp.columns === 1
            ? 'grid-cols-1'
            : 'grid-cols-2';
    return (
      <div
        key={grp.id}
        className="rounded-lg p-1 bg-[#111317] border border-white/10"
      >
        <div className={`grid ${colClass} gap-1`}>
          {grp.items.map((item) => {
            const { move, altMove } = item;
            const isSlashBlocked =
              puzzleType === 'sq1' && move.id === '/' && !sq1CanSlice;
            return (
              <button
                key={move.id}
                type="button"
                disabled={isSlashBlocked}
                aria-disabled={isSlashBlocked}
                onClick={(e) => {
                  if (isSlashBlocked) return;
                  const chosen = e.shiftKey && altMove ? altMove : move;
                  handleRunMoves([chosen], 165);
                }}
                onContextMenu={(e) => {
                  if (!altMove || isSlashBlocked) return;
                  e.preventDefault();
                  handleRunMoves([altMove], 165);
                }}
                title={
                  isSlashBlocked
                    ? isZh
                      ? '目前位置無法切下 (/)'
                      : 'Cannot slice (/) from current alignment'
                    : altMove
                      ? isZh
                        ? `${move.label}（右鍵或 Shift+${move.label} 為 ${altMove.label}）`
                        : `${move.label} (Right-click or Shift+${move.label} for ${altMove.label})`
                      : move.label
                }
                className={`h-8 rounded font-mono text-xs font-medium transition-colors flex items-center justify-center ${
                  isSlashBlocked
                    ? 'bg-[#14171c] text-neutral-600 opacity-45 cursor-not-allowed'
                    : isRotation
                      ? 'bg-[#1a1e25] hover:bg-neutral-700 text-neutral-300 hover:text-white cursor-pointer'
                      : 'bg-[#181b21] hover:bg-neutral-700 text-neutral-100 cursor-pointer'
                }`}
              >
                {move.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="relative flex flex-col w-full h-full bg-[#121417] text-neutral-100 overflow-hidden">
      {/* Minimal Top Bar */}
      <header className="relative z-30 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-4 px-3 sm:px-4 py-2 sm:py-2.5 bg-[#16191e] border-b border-white/10 shrink-0">
        <a
          href="#top"
          onClick={(e) => e.preventDefault()}
          className="text-sm font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          JH Visual Cube
        </a>

        <div className="relative order-3 w-full sm:order-none sm:w-auto">
          <select
            id="puzzle-type-select"
            aria-label={isZh ? '選擇方塊類型' : 'Select puzzle'}
            value={puzzleType}
            onChange={(e) => {
              const nextId = e.target.value as PuzzleType;
              if (nextId !== puzzleType) {
                pendingUndoTurnsRef.current = 0;
                pendingUndoPuzzleRef.current = null;
                viewport3DRef.current?.clearTurnQueue();
                const prevInitial = PUZZLE_DEFINITIONS[puzzleType].presets[0].buildStickers();
                const nextInitial = PUZZLE_DEFINITIONS[nextId].presets[0].buildStickers();
                setPuzzleStickers((prev) => ({
                  ...prev,
                  [puzzleType]: prevInitial,
                  [nextId]: nextInitial,
                }));
                setUndoStacks((prev) => ({
                  ...prev,
                  [puzzleType]: [],
                  [nextId]: [],
                }));
                if (puzzleType === 'fisher' || nextId === 'fisher') {
                  setFisherPoses(createInitialFisherPoses());
                  fisherUndoRef.current = [];
                }
                if (puzzleType === 'sq1' || nextId === 'sq1') {
                  const resetSq1 = createSolvedSq1State();
                  prevSq1StateRef.current = resetSq1;
                  sq1StateRef.current = resetSq1;
                  setSq1State(resetSq1);
                }
                if (puzzleType === 'ivy' || nextId === 'ivy') {
                  prevIvyParityRef.current = 0;
                  ivyParityRef.current = 0;
                  setIvyParity(0);
                }
                setPuzzleType(nextId);
                if (nextId === 'fisher' && viewMode === 'net') {
                  setViewMode('3d');
                }
              }
              setPresetMenuOpen(false);
            }}
            className="w-full sm:w-auto appearance-none pl-3 pr-8 py-1.5 rounded-md bg-[#111317] border border-white/15 hover:border-white/30 text-xs font-medium text-neutral-100 focus:outline-none cursor-pointer"
          >
            {PUZZLE_GROUPS.map((grp) => (
              <optgroup
                key={grp.label}
                label={isZh ? grp.label : grp.enLabel}
                className="bg-[#16191e] text-neutral-400"
              >
                {grp.items.map((id) => {
                  const p = PUZZLE_DEFINITIONS[id];
                  const optionText =
                    isZh && p.name !== p.englishName
                      ? `${p.name} (${p.englishName})`
                      : p.englishName;
                  return (
                    <option
                      key={id}
                      value={id}
                      className="bg-[#16191e] text-neutral-100"
                    >
                      {optionText}
                    </option>
                  );
                })}
              </optgroup>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div ref={lightMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setLightMenuOpen((o) => !o)}
              aria-expanded={lightMenuOpen}
              aria-label={isZh ? '調整光源強弱' : 'Adjust lighting'}
              title={isZh ? '調整光源強弱' : 'Adjust lighting intensity'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                isLightingOn || lightMenuOpen
                  ? 'bg-white/15 border-white/30 text-white'
                  : 'bg-[#111317] hover:bg-white/10 border-white/15 text-neutral-300'
              }`}
            >
              {isLightingOn ? (
                <Lightbulb className="w-3.5 h-3.5" />
              ) : (
                <LightbulbOff className="w-3.5 h-3.5" />
              )}
              <span>{isZh ? '光源' : 'Light'}</span>
              {isLightingOn && (
                <span className="font-mono text-[11px] tabular-nums text-neutral-200">
                  {lightIntensityPct}%
                </span>
              )}
            </button>

            {lightMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-60 rounded-lg bg-[#16191e] border border-white/15 shadow-2xl p-3 space-y-2.5 z-50">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-neutral-200">
                    {isZh ? '光源強度' : 'Light Intensity'}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs tabular-nums text-neutral-300">
                      {isLightingOn
                        ? `${lightIntensityPct}%`
                        : isZh
                          ? '無光源'
                          : 'Off'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateLightIntensity(
                          isLightingOn ? 0 : lastNonZeroLightRef.current || 100,
                        )
                      }
                      className="px-2 py-0.5 rounded bg-[#111317] hover:bg-white/10 border border-white/15 text-[11px] text-neutral-200 transition-colors cursor-pointer"
                    >
                      {isLightingOn
                        ? isZh
                          ? '關閉'
                          : 'Off'
                        : isZh
                          ? '開啟'
                          : 'On'}
                    </button>
                  </div>
                </div>

                <input
                  type="range"
                  min={0}
                  max={200}
                  step={5}
                  value={lightIntensityPct}
                  onChange={(e) => updateLightIntensity(Number(e.target.value))}
                  aria-label={isZh ? '光源強度' : 'Light Intensity'}
                  className="w-full accent-neutral-200 cursor-pointer"
                />

                <div className="grid grid-cols-5 gap-1">
                  {[0, 50, 100, 150, 200].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => updateLightIntensity(v)}
                      className={`py-1 rounded font-mono text-[10px] tabular-nums transition-colors cursor-pointer ${
                        lightIntensityPct === v
                          ? 'bg-neutral-100 text-neutral-950 font-semibold'
                          : 'bg-[#111317] hover:bg-white/10 text-neutral-300 border border-white/10'
                      }`}
                    >
                      {v}%
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setLang((prev) => (prev === 'zh' ? 'en' : 'zh'))}
            aria-label={isZh ? 'Switch to English' : '切換為中文'}
            title={isZh ? 'Switch to English' : '切換為中文'}
            className="inline-flex items-center px-2.5 py-1.5 rounded-md bg-[#111317] hover:bg-white/10 border border-white/15 text-xs font-medium text-neutral-200 whitespace-nowrap transition-colors cursor-pointer"
          >
            {isZh ? 'EN' : '中文'}
          </button>

          <button
            type="button"
            onClick={handleCopyPng}
            aria-label={isZh ? '複製圖片' : 'Copy image'}
            title={isZh ? '直接複製透明背景 PNG 到剪貼簿' : 'Copy PNG image to clipboard'}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              copyStatus === 'copied'
                ? 'bg-emerald-500 text-white'
                : copyStatus === 'error'
                  ? 'bg-rose-500/90 text-white'
                  : 'bg-neutral-100 hover:bg-white text-neutral-950'
            }`}
          >
            {copyStatus === 'copied' ? (
              <Check className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="sm:hidden">
              {copyStatus === 'copied'
                ? isZh
                  ? '已複製'
                  : 'Copied'
                : copyStatus === 'error'
                  ? isZh
                    ? '失敗'
                    : 'Fail'
                  : isZh
                    ? '複製'
                    : 'Copy'}
            </span>
            <span className="hidden sm:inline">
              {copyStatus === 'copied'
                ? isZh
                  ? '已複製'
                  : 'Copied'
                : copyStatus === 'error'
                  ? isZh
                    ? '無法複製'
                    : 'Copy failed'
                  : isZh
                    ? '複製圖片'
                    : 'Copy PNG'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportPng}
            aria-label={isZh ? '匯出 PNG' : 'Export PNG'}
            title={isZh ? '下載 PNG 檔案' : 'Download PNG file'}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md bg-[#111317] hover:bg-white/10 border border-white/15 text-neutral-200 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden">{isZh ? '下載' : 'Save'}</span>
            <span className="hidden sm:inline">
              {isZh ? '匯出 PNG' : 'Export PNG'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleOpenGifModal}
            aria-label={isZh ? '匯出動畫 GIF / MP4' : 'Export Animation GIF / MP4'}
            title={
              isZh
                ? '依目前視角與配色匯出 GIF 或 MP4 動畫'
                : 'Export animated GIF or MP4 from the current angle and colors'
            }
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md bg-[#111317] hover:bg-white/10 border border-white/15 text-neutral-200 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Film className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden">{isZh ? '動畫' : 'Video'}</span>
            <span className="hidden sm:inline">
              {isZh ? '匯出動畫' : 'Export Video'}
            </span>
          </button>

          <button
            type="button"
            onClick={workshopMode ? handleExitWorkshop : handleEnterWorkshop}
            aria-pressed={workshopMode}
            aria-label={
              workshopMode
                ? isZh
                  ? '離開工作坊'
                  : 'Exit Workshop'
                : isZh
                  ? '進入工作坊'
                  : 'Enter Workshop'
            }
            title={
              workshopMode
                ? isZh
                  ? '返回原本版面'
                  : 'Return to standard layout'
                : isZh
                  ? '開啟公式工作坊（收合左欄、右側操作公式）'
                  : 'Open formula workshop'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              workshopMode
                ? 'bg-neutral-100 hover:bg-white border-neutral-100 text-neutral-950 font-semibold'
                : 'bg-[#111317] hover:bg-white/10 border-white/15 text-neutral-200'
            }`}
          >
            {workshopMode ? (
              <LogOut className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Wrench className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="sm:hidden">
              {workshopMode
                ? isZh
                  ? '離開'
                  : 'Exit'
                : isZh
                  ? '工作坊'
                  : 'Lab'}
            </span>
            <span className="hidden sm:inline">
              {workshopMode
                ? isZh
                  ? '離開工作坊'
                  : 'Exit Workshop'
                : isZh
                  ? '進入工作坊'
                  : 'Workshop'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content Area: Left Sidebar + Viewport */}
      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        {!sidebarCollapsed && (
          <aside className="absolute inset-y-0 left-0 sm:relative w-[296px] sm:w-[316px] max-w-[85vw] shrink-0 h-full bg-[#16191e]/98 sm:bg-[#16191e] border-r border-white/10 flex flex-col overflow-hidden z-30 sm:z-20 shadow-2xl sm:shadow-none">
            {/* Sidebar Header */}
            <div className="flex items-center justify-between px-3 py-2 border-b border-white/10 shrink-0">
              <span className="text-xs font-medium text-neutral-200 truncate">
                {isZh ? definition.shortName : definition.englishName}
              </span>
              <button
                type="button"
                onClick={() => toggleSidebar(true)}
                title={isZh ? '收合工具列' : 'Collapse sidebar'}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-neutral-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
                {isZh ? '收合' : 'Hide'}
              </button>
            </div>

            {/* Sidebar Body */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3.5">
              {/* View Tabs */}
              <div className="space-y-1">
                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-[#111317] border border-white/10">
                  {(
                    [
                      ['3d', '3D'],
                      ['top', isZh ? '俯視圖' : 'Top'],
                      ['net', isZh ? '展開圖' : 'Net'],
                    ] as [ViewMode, string][]
                  ).map(([mode, label]) => {
                    const isDisabled = mode === 'net' && !isNetSupported;
                    return (
                      <button
                        key={mode}
                        type="button"
                        disabled={isDisabled}
                        aria-disabled={isDisabled}
                        title={
                          isDisabled
                            ? isZh
                              ? '費雪方塊不支援展開圖'
                              : 'Net view is not supported for Fisher Cube'
                            : undefined
                        }
                        onClick={() => handleSwitchView(mode)}
                        className={`py-1.5 rounded text-xs font-medium transition-colors ${
                          isDisabled
                            ? 'text-neutral-600 cursor-not-allowed opacity-60'
                            : viewMode === mode
                              ? 'bg-white/12 text-white cursor-pointer'
                              : 'text-neutral-400 hover:text-neutral-200 cursor-pointer'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                {!isNetSupported && (
                  <p className="text-[11px] text-neutral-400 px-1">
                    {isZh
                      ? '費雪方塊不支援展開圖'
                      : 'Net view is not supported for Fisher Cube'}
                  </p>
                )}
              </div>

              {/* Primary Mode Tabs: 1. 轉動方塊 (Default), 2. 旋轉視角, 3. 上色 */}
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-[#111317] border border-white/10">
                <button
                  type="button"
                  onClick={() => enterMode('turn')}
                  className={`py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                    toolMode === 'turn'
                      ? 'bg-neutral-100 text-neutral-950'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {isZh ? '轉動方塊' : 'Turn'}
                </button>
                <button
                  type="button"
                  onClick={() => enterMode('view')}
                  className={`py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                    toolMode === 'view'
                      ? 'bg-neutral-100 text-neutral-950'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {isZh ? '旋轉視角' : 'Orbit'}
                </button>
                <button
                  type="button"
                  onClick={() => enterMode('paint')}
                  className={`py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                    isColoringMode
                      ? 'bg-neutral-100 text-neutral-950'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {isZh ? '上色' : 'Color'}
                </button>
              </div>

              {/* Quick Actions Bar (Presets / Reset / View / Prev Move) */}
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => setPresetMenuOpen((o) => !o)}
                  className={`px-2 py-1 rounded border text-xs whitespace-nowrap transition-colors cursor-pointer ${
                    presetMenuOpen
                      ? 'bg-white/12 border-white/25 text-white'
                      : 'bg-[#111317] border-white/10 text-neutral-300 hover:border-white/25'
                  }`}
                >
                  {isZh ? '範本' : 'Presets'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectPreset('solved')}
                  title={isZh ? '重設為還原狀態' : 'Reset to solved'}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#111317] border border-white/10 text-xs text-neutral-300 hover:border-white/25 hover:text-white whitespace-nowrap transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 shrink-0" />
                  {isZh ? '還原' : 'Reset'}
                </button>
                {viewMode !== 'net' && (
                  <button
                    type="button"
                    onClick={() => handleCameraPreset('iso-ufr')}
                    title={isZh ? '回到預設視角' : 'Reset camera view'}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#111317] border border-white/10 text-xs text-neutral-300 hover:border-white/25 hover:text-white whitespace-nowrap transition-colors cursor-pointer"
                  >
                    <Compass className="w-3 h-3 shrink-0" />
                    {isZh ? '原視角' : 'View'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  title={isZh ? '前一動作' : 'Previous move'}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#111317] border border-white/10 text-xs text-neutral-300 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Undo2 className="w-3 h-3 shrink-0" />
                  {isZh ? '前一動作' : 'Prev'}
                </button>
              </div>

              {presetMenuOpen && (
                <div className="rounded-lg bg-[#111317] border border-white/15 p-1 space-y-0.5">
                  {definition.presets.map((pr) => (
                    <button
                      key={pr.id}
                      type="button"
                      onClick={() => handleSelectPreset(pr.id)}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-white/10 text-xs text-neutral-200 transition-colors cursor-pointer"
                    >
                      {getPresetLabel(pr.id, pr.label)}
                    </button>
                  ))}
                </div>
              )}

              {/* Mode 1: 轉動方塊 (Default) */}
              {toolMode === 'turn' && (
                <div className="space-y-3 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setTurnButtonsExpanded((v) => !v)}
                      aria-expanded={turnButtonsExpanded}
                      title={
                        turnButtonsExpanded
                          ? isZh
                            ? '收合轉動按鈕'
                            : 'Collapse turn buttons'
                          : isZh
                            ? '展開轉動按鈕'
                            : 'Expand turn buttons'
                      }
                      className="inline-flex items-center gap-1.5 py-0.5 pr-1 text-xs font-medium text-neutral-300 hover:text-white transition-colors cursor-pointer"
                    >
                      <svg
                        viewBox="0 0 10 10"
                        aria-hidden="true"
                        className={`w-2.5 h-2.5 shrink-0 text-neutral-400 transition-transform duration-150 ${
                          turnButtonsExpanded ? 'rotate-90 text-neutral-200' : ''
                        }`}
                      >
                        <path d="M2 1.2 L8.8 5 L2 8.8 Z" fill="currentColor" />
                      </svg>
                      <span>{isZh ? '轉動' : 'Moves'}</span>
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleOrientToCamera}
                        disabled={viewMode === 'net'}
                        title={
                          isZh
                            ? '依目前視角最接近的面重新定向'
                            : 'Orient puzzle to the closest viewed face'
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#111317] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        {orientedFeedback ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Crosshair className="w-3 h-3" />
                        )}
                        {orientedFeedback
                          ? isZh
                            ? '已定向'
                            : 'Aligned'
                          : isZh
                            ? '定向'
                            : 'Orient'}
                      </button>
                      <button
                        type="button"
                        onClick={handleScramble}
                        title={isZh ? '隨機打亂方塊' : 'Scramble puzzle'}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#111317] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 transition-colors cursor-pointer"
                      >
                        <Shuffle className="w-3 h-3" />
                        {isZh ? '打亂' : 'Scramble'}
                      </button>
                    </div>
                  </div>

                  {puzzleType === 'fto' && (
                    <div className="rounded-lg bg-[#111317] border border-white/10 p-2 space-y-1.5">
                      <span className="text-[11px] font-medium text-neutral-400 block">
                        {isZh ? '轉動基準' : 'Orientation'}
                      </span>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            ['corner', isZh ? '面向角' : 'Corner'],
                            ['face', isZh ? '面向面' : 'Face'],
                          ] as const
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setFtoMode(mode)}
                            className={`py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                              ftoMode === mode
                                ? 'bg-neutral-100 text-neutral-950'
                                : 'bg-[#181b21] text-neutral-300 hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {turnButtonsExpanded && (
                    <>
                      <div
                        className={`grid gap-1.5 ${
                          puzzleType === 'sq1' ? 'grid-cols-1' : 'grid-cols-2'
                        }`}
                      >
                        {turnGroups.primaryGroups.map((grp) =>
                          renderTurnGroupCard(grp, false),
                        )}
                      </div>

                      {turnGroups.extraGroups.length > 0 && (
                        <div
                          className={`grid gap-1.5 ${
                            turnGroups.extraGroups.length >= 4
                              ? 'grid-cols-2'
                              : turnGroups.extraGroups.length === 1
                                ? 'grid-cols-1'
                                : 'grid-cols-3'
                          }`}
                        >
                          {turnGroups.extraGroups.map((grp) =>
                            renderTurnGroupCard(grp, false),
                          )}
                        </div>
                      )}

                      {turnGroups.rotGroups.length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-xs text-neutral-400 block">
                            {isZh ? '整體旋轉' : 'Rotations'}
                          </span>
                          <div
                            className={`grid gap-1.5 ${
                              turnGroups.rotGroups.length === 1
                                ? 'grid-cols-1'
                                : turnGroups.rotGroups.length === 2
                                  ? 'grid-cols-2'
                                  : 'grid-cols-3'
                            }`}
                          >
                            {turnGroups.rotGroups.map((grp) =>
                              renderTurnGroupCard(grp, true),
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  <div className="flex items-center gap-1.5 pt-3 border-t border-white/10">
                    <input
                      type="text"
                      value={algInput}
                      onChange={(e) => setAlgInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleExecuteAlgorithm();
                      }}
                      placeholder={isZh ? '輸入公式...' : 'Moves...'}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-[#111317] border border-white/15 focus:border-white/40 text-xs font-mono text-neutral-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleExecuteAlgorithm}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-neutral-100 hover:bg-white text-neutral-950 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      {isZh ? '執行' : 'Run'}
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenGifModal}
                      title={
                        isZh
                          ? '依目前視角與配色匯出 GIF / MP4 動畫'
                          : 'Export moves as GIF or MP4'
                      }
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded bg-[#111317] hover:bg-white/10 border border-white/15 text-neutral-200 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0"
                    >
                      <Film className="w-3 h-3" />
                      {isZh ? '動畫' : 'Video'}
                    </button>
                  </div>
                </div>
              )}

              {/* Mode 2: 旋轉視角 (XYZ 數值調整) */}
              {toolMode === 'view' && (
                <div className="space-y-3 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-neutral-400">
                      {isZh ? '視角角度' : 'Camera Angles'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCameraPreset('iso-ufr')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#111317] border border-white/10 text-xs text-neutral-300 hover:text-white transition-colors cursor-pointer"
                    >
                      <Compass className="w-3 h-3" />
                      {isZh ? '原視角' : 'Default'}
                    </button>
                  </div>

                  {/* XYZ Sliders & Numeric Inputs */}
                  <div className="space-y-2.5 p-2.5 rounded-lg bg-[#111317] border border-white/10">
                    {(
                      [
                        {
                          axis: 'x',
                          label: isZh ? 'X 上下' : 'X Pitch',
                          min: -180,
                          max: 180,
                        },
                        {
                          axis: 'y',
                          label: isZh ? 'Y 左右' : 'Y Yaw',
                          min: -180,
                          max: 180,
                        },
                        {
                          axis: 'z',
                          label: isZh ? 'Z 旋轉' : 'Z Roll',
                          min: -180,
                          max: 180,
                        },
                      ] as const
                    ).map((cfg) => (
                      <div key={cfg.axis} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`cam-${cfg.axis}`}
                            className="text-xs text-neutral-300 font-mono"
                          >
                            {cfg.label}
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              id={`cam-${cfg.axis}`}
                              type="number"
                              min={cfg.min}
                              max={cfg.max}
                              value={cameraAngles[cfg.axis]}
                              onChange={(e) =>
                                updateAngle(cfg.axis, Number(e.target.value))
                              }
                              className="w-16 px-1.5 py-0.5 rounded bg-[#181b21] border border-white/15 text-right font-mono text-xs text-neutral-100 tabular-nums focus:outline-none focus:border-white/40"
                            />
                            <span className="text-xs text-neutral-500">°</span>
                          </div>
                        </div>
                        <input
                          type="range"
                          min={cfg.min}
                          max={cfg.max}
                          step={1}
                          value={cameraAngles[cfg.axis]}
                          onChange={(e) =>
                            updateAngle(cfg.axis, Number(e.target.value))
                          }
                          aria-label={cfg.label}
                          className="w-full accent-neutral-200 cursor-pointer"
                        />
                      </div>
                    ))}
                  </div>

                  {/* Quick Angle Presets */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['front', isZh ? '正面' : 'Front'],
                        ['iso-ubl', isZh ? '背面' : 'Back'],
                        ['bottom', isZh ? '底面' : 'Bottom'],
                      ] as [CameraPreset, string][]
                    ).map(([preset, label]) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleCameraPreset(preset)}
                        className="py-1.5 rounded bg-[#111317] border border-white/10 text-xs text-neutral-300 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Mode 3: 上色 (只在點選上色時顯示) */}
              {isColoringMode && (
                <div className="space-y-3 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-neutral-400">
                      {isZh ? '上色工具' : 'Coloring'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTextModalOpen(true)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#111317] border border-white/10 text-xs text-neutral-200 hover:border-white/25 transition-colors cursor-pointer"
                    >
                      <Code2 className="w-3 h-3" />
                      {isZh ? '文字代碼' : 'Text Code'}
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {viewMode !== 'net' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (toolMode !== 'paint') {
                            enterMode('paint');
                          } else {
                            setDragPaintMode((d) => !d);
                          }
                        }}
                        className={`flex-1 py-1.5 rounded text-xs font-medium border transition-colors cursor-pointer ${
                          toolMode === 'paint'
                            ? 'bg-white/15 border-white/30 text-white'
                            : 'bg-[#111317] border-white/10 text-neutral-300 hover:text-white'
                        }`}
                      >
                        {dragPaintMode
                          ? isZh
                            ? '連續畫筆'
                            : 'Drag Paint'
                          : isZh
                            ? '點選上色'
                            : 'Click Paint'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        enterMode(
                          toolMode === 'eyedropper' ? 'paint' : 'eyedropper',
                        )
                      }
                      className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded text-xs border transition-colors cursor-pointer ${
                        toolMode === 'eyedropper'
                          ? 'bg-white/15 border-white/30 text-white'
                          : 'bg-[#111317] border-white/10 text-neutral-300 hover:text-white'
                      }`}
                    >
                      <Pipette className="w-3 h-3" />
                      {isZh ? '吸管' : 'Picker'}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        enterMode(toolMode === 'eraser' ? 'paint' : 'eraser')
                      }
                      className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded text-xs border transition-colors cursor-pointer ${
                        toolMode === 'eraser'
                          ? 'bg-white/15 border-white/30 text-white'
                          : 'bg-[#111317] border-white/10 text-neutral-300 hover:text-white'
                      }`}
                    >
                      <Eraser className="w-3 h-3" />
                      {isZh ? '隱藏' : 'Hide'}
                    </button>
                  </div>

                  {/* Palette */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {paletteItems.map((c) => {
                      const selected =
                        toolMode === 'paint' &&
                        brushColor.toUpperCase() === c.hex.toUpperCase();
                      const faceTagMatch = c.label.match(/\(([^)]+)\)/);
                      const enColor = COLOR_EN_LABELS[c.id] ?? c.id;
                      const colorTitle = isZh
                        ? c.label
                        : faceTagMatch
                          ? `${enColor} (${faceTagMatch[1]})`
                          : enColor;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setBrushColor(c.hex);
                            enterMode('paint');
                          }}
                          title={colorTitle}
                          aria-label={colorTitle}
                          className={`w-7 h-7 rounded border transition-transform cursor-pointer ${
                            selected
                              ? 'border-white scale-110 ring-1 ring-white'
                              : 'border-white/20 hover:scale-105'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      );
                    })}
                  </div>

                  {/* Custom Picker */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {customColors.map((hex) => {
                      const selected =
                        toolMode === 'paint' &&
                        brushColor.toUpperCase() === hex.toUpperCase();
                      return (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => {
                            setBrushColor(hex);
                            enterMode('paint');
                          }}
                          className={`w-6 h-6 rounded border transition-transform cursor-pointer ${
                            selected
                              ? 'border-white scale-110 ring-1 ring-white'
                              : 'border-white/20 hover:scale-105'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      );
                    })}

                    <label className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[#111317] border border-white/15 hover:border-white/30 text-xs text-neutral-300 cursor-pointer">
                      <input
                        type="color"
                        value={brushColor}
                        onChange={(e) => handleCustomColorPick(e.target.value)}
                        className="w-4 h-4 rounded bg-transparent border-0 p-0 cursor-pointer"
                      />
                      <span className="font-mono text-[11px] uppercase tabular-nums">
                        {brushColor}
                      </span>
                    </label>
                  </div>

                  {definition.hasArrows && (
                    <p className="text-[11px] text-neutral-400 leading-relaxed">
                      {isZh
                        ? '箭頭方塊：套用六種標準色會保留原本箭頭；使用其他顏色則會一併清除箭頭。'
                        : 'Arrow Cube: standard 6 colors keep arrows; any other color clears the arrow.'}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Light Intensity & Whole-Puzzle Opacity */}
            <div className="px-3 py-2 bg-[#14171c] border-t border-white/10 space-y-2 shrink-0">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-400">
                    {isZh ? '光源強度' : 'Light Intensity'}
                  </span>
                  <span className="font-mono text-neutral-200 tabular-nums">
                    {isLightingOn
                      ? `${lightIntensityPct}%`
                      : isZh
                        ? '無光源'
                        : 'Off'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={200}
                  step={5}
                  value={lightIntensityPct}
                  onChange={(e) => updateLightIntensity(Number(e.target.value))}
                  className="w-full accent-neutral-200 cursor-pointer"
                  aria-label={isZh ? '光源強度' : 'Light Intensity'}
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-400">
                    {isZh ? '整體透明度' : 'Puzzle Opacity'}
                  </span>
                  <span className="font-mono text-neutral-200 tabular-nums">
                    {opacityPct}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={opacityPct}
                  onChange={(e) => setPuzzleOpacity(Number(e.target.value) / 100)}
                  className="w-full accent-neutral-200 cursor-pointer"
                  aria-label={isZh ? '整體透明度' : 'Puzzle Opacity'}
                />
              </div>
            </div>

            {/* Sidebar Footer */}
            <div className="px-3 py-2 bg-[#111317] border-t border-white/10 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const order: BackdropMode[] = [
                    'checker-dark',
                    'checker-light',
                    'studio-dark',
                    'studio-light',
                  ];
                  const next =
                    order[(order.indexOf(backdropMode) + 1) % order.length];
                  setBackdropMode(next);
                }}
                className="px-2 py-1 rounded bg-[#181b21] border border-white/10 hover:border-white/25 text-xs text-neutral-300 whitespace-nowrap transition-colors cursor-pointer"
              >
                {backdropMode === 'checker-dark'
                  ? isZh
                    ? '深格背景'
                    : 'Dark Grid'
                  : backdropMode === 'checker-light'
                    ? isZh
                      ? '淺格背景'
                      : 'Light Grid'
                    : backdropMode === 'studio-dark'
                      ? isZh
                        ? '深色背景'
                        : 'Dark Bg'
                      : isZh
                        ? '淺色背景'
                        : 'Light Bg'}
              </button>

              <select
                value={exportRes}
                onChange={(e) => setExportRes(Number(e.target.value))}
                aria-label={isZh ? '匯出解析度' : 'Export resolution'}
                className="px-2 py-1 rounded bg-[#181b21] border border-white/10 text-xs font-mono text-neutral-200 tabular-nums focus:outline-none cursor-pointer"
              >
                {EXPORT_RESOLUTIONS.map((res) => (
                  <option key={res} value={res}>
                    {res}px
                  </option>
                ))}
              </select>
            </div>
          </aside>
        )}

        {/* Viewport Canvas */}
        <main
          className={`relative flex-1 min-w-0 h-full overflow-hidden ${BACKDROP_CLASSES[backdropMode]}`}
        >
          {viewMode === 'net' ? (
            <PuzzleNet2D
              ref={net2DRef}
              puzzleType={puzzleType}
              stickers={activeStickers}
              sq1State={puzzleType === 'sq1' ? sq1State : undefined}
              ivyParity={puzzleType === 'ivy' ? ivyParity : undefined}
              onStickerClick={handleStickerClick}
              lang={lang}
              puzzleOpacity={puzzleOpacity}
            />
          ) : (
            <PuzzleViewport3D
              ref={viewport3DRef}
              puzzleType={puzzleType}
              stickers={activeStickers}
              fisherPoses={puzzleType === 'fisher' ? fisherPoses : undefined}
              sq1State={puzzleType === 'sq1' ? sq1State : undefined}
              ivyParity={puzzleType === 'ivy' ? ivyParity : undefined}
              toolMode={toolMode}
              dragPaintMode={dragPaintMode}
              lightIntensity={lightIntensityPct / 100}
              puzzleOpacity={puzzleOpacity}
              ftoMode={ftoMode}
              initialCameraAngles={cameraAngles}
              onStickerClick={handleStickerClick}
              onTurnCommit={handleTurnCommit}
              onSq1StateChange={handleSq1StateChange}
              onIvyParityChange={handleIvyParityChange}
              onCameraAnglesChange={setCameraAngles}
              onFtoModeChange={setFtoMode}
            />
          )}

          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => toggleSidebar(false)}
              title={isZh ? '展開工具列' : 'Show sidebar'}
              className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#16191e]/95 hover:bg-[#1e2229] border border-white/15 text-xs text-neutral-200 transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-3.5 h-3.5" />
              {isZh ? '展開' : 'Panel'}
            </button>
          )}



          {viewMode !== 'net' && (
            <div className="absolute bottom-3 right-3 z-20">
              {miniNetOpen ? (
                <div className="w-[320px] sm:w-[390px] rounded-lg bg-[#16191e]/95 border border-white/15 shadow-2xl overflow-hidden">
                  <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/10">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-200">
                      <LayoutGrid className="w-3.5 h-3.5 text-neutral-400" />
                      {isZh ? '展開圖' : 'Net'}
                      <span className="text-[11px] text-neutral-500">
                        {isZh ? definition.shortName : definition.englishName}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setMiniNetOpen(false)}
                      title={isZh ? '收合展開圖' : 'Collapse net view'}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs text-neutral-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                      {isZh ? '收合' : 'Hide'}
                    </button>
                  </div>
                  <div className="h-[190px] sm:h-[220px] p-2.5 flex items-center justify-center bg-[#111317]/80">
                    {isNetSupported ? (
                      <PuzzleNet2D
                        compact
                        lang={lang}
                        puzzleType={puzzleType}
                        stickers={activeStickers}
                        sq1State={puzzleType === 'sq1' ? sq1State : undefined}
                        ivyParity={puzzleType === 'ivy' ? ivyParity : undefined}
                        onStickerClick={handleStickerClick}
                        puzzleOpacity={puzzleOpacity}
                      />
                    ) : (
                      <p className="text-xs text-neutral-400">
                        {isZh
                          ? '費雪方塊不支援展開圖'
                          : 'Net view is not supported for Fisher Cube'}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setMiniNetOpen(true)}
                  title={isZh ? '展開小工具盒：展開圖' : 'Open net toolbox'}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#16191e]/95 hover:bg-[#1e2229] border border-white/15 text-xs font-medium text-neutral-200 transition-colors cursor-pointer"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  {isZh ? '展開圖' : 'Net'}
                </button>
              )}
            </div>
          )}

        </main>

        {workshopMode && (
          <WorkshopPanel
            lang={lang}
            puzzleType={puzzleType}
            puzzleLabel={isZh ? definition.shortName : definition.englishName}
            viewMode={viewMode}
            ftoMode={ftoMode}
            onFtoModeChange={setFtoMode}
            algInput={algInput}
            onAlgInputChange={setAlgInput}
            onRunForward={handleExecuteAlgorithm}
            onRunReverse={handleReverseAlgorithm}
            onScramble={handleScramble}
            onOrient={handleOrientToCamera}
            orientedFeedback={orientedFeedback}
            onReset={() => handleSelectPreset('solved')}
            onUndo={handleUndo}
            canUndo={canUndo}
            onExportGif={handleOpenGifModal}
            onExit={handleExitWorkshop}
          />
        )}
      </div>

      <TextNotationModal
        open={textModalOpen}
        lang={lang}
        definition={definition}
        stickers={activeStickers}
        onApplyStickers={(next) => {
          commitStickers(puzzleType, next);
          setTextModalOpen(false);
        }}
        onClose={() => setTextModalOpen(false)}
      />

      <GifExportModal
        open={gifModalOpen}
        lang={lang}
        puzzleType={puzzleType}
        definition={definition}
        cameraAngles={cameraAngles}
        ftoMode={ftoMode}
        onFtoModeChange={setFtoMode}
        initialAlgorithm={algInput}
        onAlgorithmChange={setAlgInput}
        onGenerateGif={handleGenerateGif}
        onClose={() => setGifModalOpen(false)}
      />
    </div>
  );
}
