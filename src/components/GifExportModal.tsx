import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Film, Loader2, Sparkles, X } from 'lucide-react';
import { parseAlgorithm, TurnMoveSpec } from '../three/puzzleMoves';
import {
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

const RESOLUTIONS = [320, 480, 640] as const;

const SPEED_PRESETS = [
  { id: 'slow', zh: '慢', en: 'Slow', moveMs: 420, betweenMs: 110, fps: 18 },
  { id: 'normal', zh: '中', en: 'Normal', moveMs: 260, betweenMs: 70, fps: 20 },
  { id: 'fast', zh: '快', en: 'Fast', moveMs: 160, betweenMs: 40, fps: 22 },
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
  initialAlgorithm,
  onAlgorithmChange,
  onGenerateGif,
  onClose,
}: GifExportModalProps) {
  const isZh = lang === 'zh';
  const [draft, setDraft] = useState(initialAlgorithm);
  const [resolution, setResolution] = useState<number>(480);
  const [speedId, setSpeedId] = useState<SpeedPresetId>('normal');
  const [background, setBackground] = useState<GifBackgroundMode>('transparent');
  const [startFromSolved, setStartFromSolved] = useState<boolean>(false);

  const [generating, setGenerating] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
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
    () => parseAlgorithm(puzzleType, draft),
    [puzzleType, draft],
  );

  const sampleAlg = SAMPLE_ALGORITHMS[puzzleType] ?? "R U R' U'";

  if (!open) return null;

  const handleGenerate = async () => {
    if (parsed.moves.length === 0 || generating) return;
    const speed =
      SPEED_PRESETS.find((s) => s.id === speedId) ?? SPEED_PRESETS[1];

    setGenerating(true);
    setProgress(0);
    setErrorMsg(null);
    revokePreview();

    try {
      const blob = await onGenerateGif(parsed.moves, {
        resolution,
        moveDurationMs: speed.moveMs,
        fps: speed.fps,
        pauseStartMs: 420,
        pauseEndMs: 750,
        betweenMoveMs: speed.betweenMs,
        background,
        startFromSolved,
        onProgress: (p) => setProgress(p),
      });

      if (!blob) {
        setErrorMsg(
          isZh
            ? '無法建立 GIF 動畫，請確認 3D 畫布已載入並輸入有效轉動。'
            : 'Unable to create GIF. Ensure the 3D view is ready and moves are valid.',
        );
        return;
      }

      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setPreviewBg(background);
      setPreviewSize(blob.size);
    } catch {
      setErrorMsg(
        isZh
          ? '匯出 GIF 時發生錯誤，請嘗試降低解析度或減少步數。'
          : 'Failed to export GIF. Try a lower resolution or fewer moves.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = () => {
    if (!previewUrl) return;
    const link = document.createElement('a');
    link.download = `jh-visual-cube-${puzzleType}-${resolution}px.gif`;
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
                {isZh ? '匯出轉動動畫 GIF' : 'Export Turn Animation GIF'} ·{' '}
                {puzzleTitle}
              </h2>
              <p className="text-xs text-neutral-400 mt-0.5">
                {isZh
                  ? '輸入公式或轉動步驟，依照目前 3D 視角渲染循環 GIF 動畫'
                  : 'Enter moves to render a looping GIF from the current 3D camera angle'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={generating}
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 disabled:opacity-40 transition-colors cursor-pointer"
            aria-label={isZh ? '關閉 GIF 匯出視窗' : 'Close GIF export modal'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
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
                {parsed.moves.length > 0
                  ? isZh
                    ? `已解析 ${parsed.moves.length} 步轉動`
                    : `Parsed ${parsed.moves.length} ${parsed.moves.length === 1 ? 'move' : 'moves'}`
                  : isZh
                    ? '請輸入轉動代號（例如 ' + sampleAlg + '）'
                    : 'Enter move notation (e.g. ' + sampleAlg + ')'}
              </span>
              {parsed.invalidTokens.length > 0 && (
                <span className="text-amber-400 font-mono truncate max-w-full">
                  {isZh ? '略過無效代號：' : 'Ignored: '}
                  {parsed.invalidTokens.join(' ')}
                </span>
              )}
            </div>
          </div>

          {/* Options Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Start State */}
            <div className="rounded-lg bg-[#111317] border border-white/10 p-2.5 space-y-1.5">
              <span className="text-[11px] font-medium text-neutral-400 block">
                {isZh ? '起始狀態' : 'Starting State'}
              </span>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    [false, isZh ? '目前狀態' : 'Current'],
                    [true, isZh ? '還原狀態' : 'Solved'],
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
                {RESOLUTIONS.map((res) => (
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
              <span className="text-[11px] font-medium text-neutral-400 block">
                {isZh ? '背景樣式' : 'Background'}
              </span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['transparent', isZh ? '透明' : 'Clear'],
                    ['dark', isZh ? '深色' : 'Dark'],
                    ['light', isZh ? '淺色' : 'Light'],
                  ] as [GifBackgroundMode, string][]
                ).map(([bg, label]) => (
                  <button
                    key={bg}
                    type="button"
                    disabled={generating}
                    onClick={() => setBackground(bg)}
                    className={`py-1.5 rounded text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      background === bg
                        ? 'bg-neutral-100 text-neutral-950'
                        : 'bg-[#181b21] text-neutral-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Progress bar while generating */}
          {generating && (
            <div className="space-y-1.5 rounded-lg bg-[#111317] border border-white/10 p-3">
              <div className="flex items-center justify-between text-xs text-neutral-200">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {isZh ? '正在渲染並編碼 GIF 動畫...' : 'Rendering & encoding GIF...'}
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
                <img
                  src={previewUrl}
                  alt={isZh ? 'GIF 動畫預覽' : 'GIF animation preview'}
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="flex items-center gap-3 text-[11px] text-neutral-400 font-mono">
                <span>
                  {resolution}×{resolution}px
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
              {previewUrl
                ? isZh
                  ? '重新生成'
                  : 'Regenerate'
                : isZh
                  ? '生成 GIF'
                  : 'Generate GIF'}
            </button>

            {previewUrl && !generating && (
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-neutral-950 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {isZh ? '下載 GIF' : 'Download GIF'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
