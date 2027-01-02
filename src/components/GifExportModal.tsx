import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Download, Film, Loader2, Sparkles, X } from 'lucide-react';
import { parseAlgorithm, TurnMoveSpec } from '../three/puzzleMoves';
import {
  AnimationExportFormat,
  CameraAngles,
  FtoOrientationMode,
  GifBackgroundMode,
  GifExportOptions,
  Lang,
  PuzzleDefinition,
  PuzzleType,
} from '../types/puzzle';

interface GifExportModalProps {
  open: boolean;
  lang: Lang;
  puzzleType: PuzzleType;
  definition: PuzzleDefinition;
  cameraAngles: CameraAngles;
  ftoMode: FtoOrientationMode;
  onFtoModeChange: (mode: FtoOrientationMode) => void;
  initialAlgorithm: string;
  onAlgorithmChange: (alg: string) => void;
  onGenerateGif: (
    moves: TurnMoveSpec[],
    options: GifExportOptions,
  ) => Promise<Blob | null>;
  onClose: () => void;
}

const SAMPLE_ALGORITHMS: Partial<Record<PuzzleType, string>> = {
  '3x3': "R U R' U' R' F R2 U' R' U' R U R' F'",
  '2x2': "R U R' U' R' F R F'",
  '4x4': "R U R' U' Rw U2 Rw'",
  '5x5': "R U R' U' Rw U Rw'",
  '6x6': "R U R' U' Rw U Rw'",
  '7x7': "R U R' U' Rw U Rw'",
  '2x2x3': "R2 U R2 U' R2",
  '3x3x2': "R2 U R2 U' R2",
  skewb: "R' L R L'",
  pyraminx: "R U R' U R U R'",
  fto: "R U R' U'",
  ivy: "z' R' L R L'",
  fisher: "R U R' U'",
  arrow3x3: "R U R' U' M2",
  dino: "R L' R' L",
  megaminx: "R U R' U' F' U F",
  sq1: '(1,0) / (-1,-1) / (0,1)',
  penta2: "R2 U F2 U' R2",
};

const FORMAT_RESOLUTIONS: Record<AnimationExportFormat, readonly number[]> = {
  gif: [320, 480, 640],
  mp4: [480, 720, 1080],
};

const SPEED_PRESETS = [
  { id: 'slow', zh: '慢', en: 'Slow', moveMs: 420, betweenMs: 110, fps: 18, mp4Fps: 24 },
  { id: 'normal', zh: '中', en: 'Normal', moveMs: 260, betweenMs: 70, fps: 20, mp4Fps: 30 },
  { id: 'fast', zh: '快', en: 'Fast', moveMs: 160, betweenMs: 40, fps: 22, mp4Fps: 30 },
] as const;

type SpeedPresetId = (typeof SPEED_PRESETS)[number]['id'];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function GifExportModal({
  open,
  lang,
  puzzleType,
  definition,
  cameraAngles,
  ftoMode,
  onFtoModeChange,
  initialAlgorithm,
  onAlgorithmChange,
  onGenerateGif,
  onClose,
}: GifExportModalProps) {
  const isZh = lang === 'zh';
  const [draft, setDraft] = useState(initialAlgorithm);
  const [format, setFormat] = useState<AnimationExportFormat>('gif');
  const [resolution, setResolution] = useState<number>(480);
  const [speedId, setSpeedId] = useState<SpeedPresetId>('normal');
  const [background, setBackground] = useState<GifBackgroundMode>('transparent');
  const [startFromSolved, setStartFromSolved] = useState<boolean>(false);

  const [generating, setGenerating] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFormat, setPreviewFormat] = useState<AnimationExportFormat>('gif');
  const [previewRes, setPreviewRes] = useState<number>(480);
  const [previewBg, setPreviewBg] = useState<GifBackgroundMode>('transparent');
  const [previewSize, setPreviewSize] = useState<number>(0);
  const previewUrlRef = useRef<string | null>(null);

  const revokePreview = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setPreviewSize(0);
  };

  useEffect(() => {
    if (open) {
      setDraft(initialAlgorithm);
      setErrorMsg(null);
      setProgress(0);
    } else {
      revokePreview();
    }
  }, [open, initialAlgorithm]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !generating) onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [open, generating, onClose]);

  const parsed = useMemo(
    () => parseAlgorithm(puzzleType, draft, ftoMode),
    [puzzleType, draft, ftoMode],
  );

  const sampleAlg = SAMPLE_ALGORITHMS[puzzleType] ?? "R U R' U'";
  const resolutionOptions = FORMAT_RESOLUTIONS[format];
  const formatUpper = format.toUpperCase();

  const handleFormatChange = (nextFormat: AnimationExportFormat) => {
    if (nextFormat === format || generating) return;
    setFormat(nextFormat);
    setErrorMsg(null);
    const allowed = FORMAT_RESOLUTIONS[nextFormat];
    if (!allowed.includes(resolution)) {
      setResolution(nextFormat === 'mp4' ? 720 : 480);
    }
    if (nextFormat === 'mp4' && background === 'transparent') {
      setBackground('dark');
    }
  };

  if (!open) return null;

  const handleGenerate = async () => {
    if (parsed.moves.length === 0 || generating) return;
    const speed =
      SPEED_PRESETS.find((s) => s.id === speedId) ?? SPEED_PRESETS[1];
    const effectiveBg: GifBackgroundMode =
      format === 'mp4' && background === 'transparent' ? 'dark' : background;

    setGenerating(true);
    setProgress(0);
    setErrorMsg(null);
    revokePreview();

    try {
      const blob = await onGenerateGif(parsed.moves, {
        format,
        resolution,
        moveDurationMs: speed.moveMs,
        fps: format === 'mp4' ? speed.mp4Fps : speed.fps,
        pauseStartMs: 420,
        pauseEndMs: 750,
        betweenMoveMs: speed.betweenMs,
        background: effectiveBg,
        startFromSolved,
        ftoMode: puzzleType === 'fto' ? ftoMode : undefined,
        onProgress: (p) => setProgress(p),
      });

      if (!blob) {
        setErrorMsg(
          isZh
            ? `無法建立 ${formatUpper} 動畫，請確認 3D 畫布已載入並輸入有效轉動。`
            : `Unable to create ${formatUpper}. Ensure the 3D view is ready and moves are valid.`,
        );
        return;
      }

      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setPreviewFormat(format);
      setPreviewRes(resolution);
      setPreviewBg(effectiveBg);
      setPreviewSize(blob.size);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'MP4_UNSUPPORTED') {
        setErrorMsg(
          isZh
            ? '此瀏覽器目前不支援 MP4 (H.264) 編碼，請改用 Chrome / Edge / Safari 或切換為 GIF 匯出。'
            : 'MP4 (H.264) encoding is not supported in this browser. Try Chrome, Edge, Safari, or export as GIF.',
        );
      } else {
        setErrorMsg(
          isZh
            ? `匯出 ${formatUpper} 時發生錯誤，請嘗試降低解析度或減少步數。`
            : `Failed to export ${formatUpper}. Try a lower resolution or fewer moves.`,
        );
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = () => {
    if (!previewUrl) return;
    const link = document.createElement('a');
    link.download = `jh-visual-cube-${puzzleType}-${previewRes}px.${previewFormat}`;
    link.href = previewUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const puzzleTitle = isZh ? definition.shortName : definition.englishName;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={() => {
        if (!generating) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#16191e] border border-white/15 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <Film className="w-4 h-4 text-neutral-200" />
            <div>
              <h2 className="text-sm font-semibold text-neutral-100">
                {isZh ? '匯出轉動動畫' : 'Export Turn Animation'} ·{' '}
                {puzzleTitle}
              </h2>
              <p className="text-xs text-neutral-400 mt-0.5">
                {isZh
                  ? '套用目前 3D 視角與貼紙配色，輸出 GIF 或 MP4 動畫'
                  : 'Uses your live 3D camera angle and sticker colors for GIF or MP4'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={generating}
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 disabled:opacity-40 transition-colors cursor-pointer"
            aria-label={isZh ? '關閉動畫匯出視窗' : 'Close animation export modal'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Live Camera & Palette Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#111317] border border-white/10 px-3 py-2 text-[11px] text-neutral-300">
            <span className="inline-flex items-center gap-1.5 flex-wrap">
              <Camera className="w-3.5 h-3.5 text-neutral-400" />
              {isZh ? '目前視角' : 'Live angle'}:{' '}
              <span className="font-mono text-neutral-100 tabular-nums">
                X {cameraAngles.x}° / Y {cameraAngles.y}° / Z {cameraAngles.z}°
              </span>
              {puzzleType === 'fto' && (
                <>
                  <span className="text-neutral-600">·</span>
                  <span className="text-neutral-200 font-medium">
                    {ftoMode === 'face'
                      ? isZh
                        ? '面向面'
                        : 'Face mode'
                      : isZh
                        ? '面向角'
                        : 'Corner mode'}
                  </span>
                </>
              )}
            </span>
            <span className="text-neutral-400">
              {startFromSolved
                ? isZh
                  ? '使用預設還原配色'
                  : 'Using solved default colors'
                : isZh
                  ? '套用目前貼紙配色'
                  : 'Using current sticker colors'}
            </span>
          </div>

          {/* FTO Orientation Mode Selector */}
          {puzzleType === 'fto' && (
            <div className="rounded-lg bg-[#111317] border border-white/10 p-2.5 space-y-1.5">
              <span className="text-[11px] font-medium text-neutral-400 block">
                {isZh ? 'FTO 轉動基準' : 'FTO Orientation'}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['corner', isZh ? '面向角' : 'Corner'],
                    ['face', isZh ? '面向面' : 'Face'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    disabled={generating}
                    onClick={() => onFtoModeChange(mode)}
                    className={`py-1.5 rounded text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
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

          {/* Algorithm Input */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="gif-alg-input"
                className="text-xs font-medium text-neutral-200"
              >
                {isZh ? '轉動公式 / 步驟' : 'Move Notation'}
              </label>
              <button
                type="button"
                disabled={generating}
                onClick={() => {
                  setDraft(sampleAlg);
                  onAlgorithmChange(sampleAlg);
                }}
                className="inline-flex items-center gap-1 text-xs text-neutral-300 hover:text-white transition-colors cursor-pointer disabled:opacity-40"
              >
                <Sparkles className="w-3 h-3" />
                {isZh ? '填入範例' : 'Use Example'}
              </button>
            </div>
            <textarea
              id="gif-alg-input"
              rows={2}
              spellCheck={false}
              disabled={generating}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                onAlgorithmChange(e.target.value);
              }}
              placeholder={sampleAlg}
              className="w-full rounded-lg bg-[#111317] border border-white/15 focus:border-white/40 px-3 py-2 font-mono text-xs text-neutral-100 focus:outline-none disabled:opacity-60"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-neutral-400">
                {(() => {
                  const ftoSwitches =
                    puzzleType === 'fto'
                      ? parsed.moves
                          .map((m) => m.targetFtoMode)
                          .filter((m): m is 'corner' | 'face' => Boolean(m))
                      : [];
                  const hasFtoSwitch = ftoSwitches.length > 0;
                  const switchLabel =
                    ftoSwitches.length > 1
                      ? isZh
                        ? '含 / 切換面向角↔面向面'
                        : '/ toggles Corner↔Face'
                      : ftoSwitches[0] === 'corner'
                        ? isZh
                          ? '含 / 切換為面向角'
                          : '/ switches to Corner mode'
                        : isZh
                          ? '含 / 切換為面向面'
                          : '/ switches to Face mode';
                  const realMoveCount = parsed.moves.filter(
                    (m) => !m.targetFtoMode,
                  ).length;
                  if (parsed.moves.length === 0) {
                    return isZh
                      ? '請輸入轉動代號（例如 ' + sampleAlg + '）'
                      : 'Enter move notation (e.g. ' + sampleAlg + ')';
                  }
                  if (realMoveCount === 0 && hasFtoSwitch) {
                    return switchLabel;
                  }
                  const base = isZh
                    ? `已解析 ${realMoveCount} 步轉動`
                    : `Parsed ${realMoveCount} ${realMoveCount === 1 ? 'move' : 'moves'}`;
                  return hasFtoSwitch ? `${base} · ${switchLabel}` : base;
                })()}
              </span>
              {parsed.invalidTokens.length > 0 && (
                <span className="text-amber-400 font-mono truncate max-w-full">
                  {isZh ? '略過無效代號：' : 'Ignored: '}
                  {parsed.invalidTokens.join(' ')}
                </span>
              )}
            </div>
          </div>

          {/* Format Selector */}
          <div className="rounded-lg bg-[#111317] border border-white/10 p-2.5 space-y-1.5">
            <span className="text-[11px] font-medium text-neutral-400 block">
              {isZh ? '輸出格式' : 'Export Format'}
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['gif', 'GIF (.gif)', isZh ? '支援透明背景與循環' : 'Looping, supports alpha'],
                  ['mp4', 'MP4 (.mp4)', isZh ? '高畫質 H.264 影片' : 'High-quality H.264 video'],
                ] as const
              ).map(([fmt, title, desc]) => (
                <button
                  key={fmt}
                  type="button"
                  disabled={generating}
                  onClick={() => handleFormatChange(fmt)}
                  className={`flex flex-col items-start px-3 py-2 rounded-md border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                    format === fmt
                      ? 'bg-neutral-100 border-neutral-100 text-neutral-950'
                      : 'bg-[#181b21] border-white/10 text-neutral-200 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span className="font-mono text-xs font-semibold">{title}</span>
                  <span
                    className={`text-[10px] mt-0.5 ${
                      format === fmt ? 'text-neutral-700' : 'text-neutral-400'
                    }`}
                  >
                    {desc}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Options Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Start State */}
            <div className="rounded-lg bg-[#111317] border border-white/10 p-2.5 space-y-1.5">
              <span className="text-[11px] font-medium text-neutral-400 block">
                {isZh ? '配色 / 起始狀態' : 'Colors & Starting State'}
              </span>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    [false, isZh ? '目前配色' : 'Current'],
                    [true, isZh ? '預設還原' : 'Solved'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={String(val)}
                    type="button"
                    disabled={generating}
                    onClick={() => setStartFromSolved(val)}
                    className={`py-1.5 rounded text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      startFromSolved === val
                        ? 'bg-neutral-100 text-neutral-950'
                        : 'bg-[#181b21] text-neutral-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Resolution */}
            <div className="rounded-lg bg-[#111317] border border-white/10 p-2.5 space-y-1.5">
              <span className="text-[11px] font-medium text-neutral-400 block">
                {isZh ? '輸出尺寸' : 'Resolution'}
              </span>
              <div className="grid grid-cols-3 gap-1">
                {resolutionOptions.map((res) => (
                  <button
                    key={res}
                    type="button"
                    disabled={generating}
                    onClick={() => setResolution(res)}
                    className={`py-1.5 rounded font-mono text-xs tabular-nums transition-colors cursor-pointer disabled:opacity-50 ${
                      resolution === res
                        ? 'bg-neutral-100 text-neutral-950 font-semibold'
                        : 'bg-[#181b21] text-neutral-300 hover:text-white'
                    }`}
                  >
                    {res}px
                  </button>
                ))}
              </div>
            </div>

            {/* Speed */}
            <div className="rounded-lg bg-[#111317] border border-white/10 p-2.5 space-y-1.5">
              <span className="text-[11px] font-medium text-neutral-400 block">
                {isZh ? '轉動速度' : 'Turn Speed'}
              </span>
              <div className="grid grid-cols-3 gap-1">
                {SPEED_PRESETS.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    disabled={generating}
                    onClick={() => setSpeedId(sp.id)}
                    className={`py-1.5 rounded text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      speedId === sp.id
                        ? 'bg-neutral-100 text-neutral-950'
                        : 'bg-[#181b21] text-neutral-300 hover:text-white'
                    }`}
                  >
                    {isZh ? sp.zh : sp.en}
                  </button>
                ))}
              </div>
            </div>

            {/* Background */}
            <div className="rounded-lg bg-[#111317] border border-white/10 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-neutral-400">
                  {isZh ? '背景樣式' : 'Background'}
                </span>
                {format === 'mp4' && (
                  <span className="text-[10px] text-neutral-500">
                    {isZh ? 'MP4 不支援透明' : 'No alpha in MP4'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['transparent', isZh ? '透明' : 'Clear'],
                    ['dark', isZh ? '深色' : 'Dark'],
                    ['light', isZh ? '淺色' : 'Light'],
                  ] as [GifBackgroundMode, string][]
                ).map(([bg, label]) => {
                  const disabledByMp4 = format === 'mp4' && bg === 'transparent';
                  return (
                    <button
                      key={bg}
                      type="button"
                      disabled={generating || disabledByMp4}
                      onClick={() => setBackground(bg)}
                      title={
                        disabledByMp4
                          ? isZh
                            ? 'MP4 格式不支援透明背景'
                            : 'MP4 does not support transparent backgrounds'
                          : undefined
                      }
                      className={`py-1.5 rounded text-xs font-medium transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                        disabledByMp4 ? '' : 'cursor-pointer'
                      } ${
                        background === bg && !disabledByMp4
                          ? 'bg-neutral-100 text-neutral-950'
                          : 'bg-[#181b21] text-neutral-300 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Progress bar while generating */}
          {generating && (
            <div className="space-y-1.5 rounded-lg bg-[#111317] border border-white/10 p-3">
              <div className="flex items-center justify-between text-xs text-neutral-200">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {isZh
                    ? `正在渲染並編碼 ${formatUpper} 動畫...`
                    : `Rendering & encoding ${formatUpper}...`}
                </span>
                <span className="font-mono tabular-nums">
                  {Math.round(progress * 100)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-neutral-100 transition-all duration-150"
                  style={{ width: `${Math.max(4, Math.round(progress * 100))}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* Live Preview */}
          {previewUrl && !generating && (
            <div className="rounded-xl bg-[#111317] border border-white/10 p-3 flex flex-col items-center gap-2.5">
              <div
                className={`w-56 h-56 sm:w-64 sm:h-64 rounded-lg overflow-hidden border border-white/10 flex items-center justify-center ${
                  previewBg === 'transparent'
                    ? 'checkerboard-bg'
                    : previewBg === 'light'
                      ? 'bg-[#e5e7eb]'
                      : 'bg-[#121417]'
                }`}
              >
                {previewFormat === 'mp4' ? (
                  <video
                    key={previewUrl}
                    src={previewUrl}
                    controls
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <img
                    src={previewUrl}
                    alt={isZh ? 'GIF 動畫預覽' : 'GIF animation preview'}
                    className="w-full h-full object-contain"
                  />
                )}
              </div>
              <div className="flex items-center gap-3 text-[11px] text-neutral-400 font-mono">
                <span>{previewFormat.toUpperCase()}</span>
                <span>·</span>
                <span>
                  {previewRes}×{previewRes}px
                </span>
                <span>·</span>
                <span>{formatFileSize(previewSize)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 bg-[#111317] border-t border-white/10 shrink-0">
          <button
            type="button"
            disabled={generating}
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-md text-xs font-medium text-neutral-300 hover:text-white hover:bg-white/10 disabled:opacity-40 transition-colors cursor-pointer"
          >
            {isZh ? '關閉' : 'Close'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={generating || parsed.moves.length === 0}
              onClick={handleGenerate}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md text-xs font-semibold bg-neutral-100 hover:bg-white text-neutral-950 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {generating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Film className="w-3.5 h-3.5" />
              )}
              {previewUrl && previewFormat === format
                ? isZh
                  ? '重新生成'
                  : 'Regenerate'
                : isZh
                  ? `生成 ${formatUpper}`
                  : `Generate ${formatUpper}`}
            </button>

            {previewUrl && !generating && (
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-neutral-950 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {isZh
                  ? `下載 ${previewFormat.toUpperCase()}`
                  : `Download ${previewFormat.toUpperCase()}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

