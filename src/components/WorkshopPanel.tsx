import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  LogOut,
  Play,
  RefreshCw,
  Rewind,
  RotateCcw,
  Shuffle,
  Trash2,
  Undo2,
  Wrench,
} from 'lucide-react';
import {
  invertAlgorithmText,
  mirrorAlgorithmText,
  rotateAlgorithmText,
} from '../three/formulaTools';
import { parseAlgorithm } from '../three/puzzleMoves';
import { FtoOrientationMode, Lang, PuzzleType } from '../types/puzzle';

interface WorkshopPanelProps {
  lang: Lang;
  puzzleType: PuzzleType;
  puzzleLabel: string;
  viewMode: '3d' | 'top' | 'net';
  ftoMode: FtoOrientationMode;
  onFtoModeChange: (mode: FtoOrientationMode) => void;
  algInput: string;
  onAlgInputChange: (next: string) => void;
  onRunForward: () => void;
  onRunReverse: () => void;
  onScramble: () => void;
  onOrient: () => void;
  orientedFeedback: boolean;
  onReset: () => void;
  onUndo: () => void;
  canUndo: boolean;
  onExportGif: () => void;
  onExit: () => void;
}

const ROTATION_CHIPS = ['y', "y'", 'y2', 'x', "x'", 'x2', 'z', "z'", 'z2'] as const;

export const WorkshopPanel: React.FC<WorkshopPanelProps> = ({
  lang,
  puzzleType,
  puzzleLabel,
  viewMode,
  ftoMode,
  onFtoModeChange,
  algInput,
  onAlgInputChange,
  onRunForward,
  onRunReverse,
  onScramble,
  onOrient,
  orientedFeedback,
  onReset,
  onUndo,
  canUndo,
  onExportGif,
  onExit,
}) => {
  const isZh = lang === 'zh';
  const [rotInput, setRotInput] = useState<string>('y2');
  const [prevAlgText, setPrevAlgText] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);

  const feedbackTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const showFeedback = (tone: 'ok' | 'warn', text: string) => {
    setFeedback({ tone, text });
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 2600);
  };

  const parsed = useMemo(
    () => parseAlgorithm(puzzleType, algInput, ftoMode),
    [puzzleType, algInput, ftoMode],
  );

  const ftoSwitches =
    puzzleType === 'fto'
      ? parsed.moves
          .map((m) => m.targetFtoMode)
          .filter((m): m is 'corner' | 'face' => Boolean(m))
      : [];
  const hasFtoSwitch = ftoSwitches.length > 0;
  const ftoSwitchLabel =
    ftoSwitches.length > 1
      ? isZh
        ? '含 / 切換面向角↔面向面'
        : '/ toggles Corner↔Face'
      : ftoSwitches[0] === 'corner'
        ? isZh
          ? '含 / 切換為面向角'
          : '/ switches to Corner'
        : isZh
          ? '含 / 切換為面向面'
          : '/ switches to Face';
  const realMoveCount = parsed.moves.filter((m) => !m.targetFtoMode).length;
  const canExecute = parsed.moves.length > 0;
  const hasText = algInput.trim().length > 0;

  const placeholder =
    puzzleType === 'sq1'
      ? '/ 3,3 / -1,0 / 2,-4 /'
      : puzzleType === 'fto'
        ? "U R U' R' / F U F'"
        : "R U R' U' (y2 ...)";

  const applyTransform = (
    nextText: string,
    okMsg: string,
    unmappedTokens: string[] = [],
  ) => {
    if (!hasText) {
      showFeedback('warn', isZh ? '請先輸入公式' : 'Enter a formula first');
      return;
    }
    setPrevAlgText(algInput);
    onAlgInputChange(nextText);
    if (unmappedTokens.length > 0) {
      showFeedback(
        'warn',
        isZh
          ? `${okMsg}（保留未轉換：${unmappedTokens.slice(0, 4).join(' ')}）`
          : `${okMsg} (kept: ${unmappedTokens.slice(0, 4).join(' ')})`,
      );
    } else {
      showFeedback('ok', okMsg);
    }
  };

  const handleInvertText = () => {
    const res = invertAlgorithmText(puzzleType, algInput, ftoMode);
    if (res.changedCount === 0 && res.unmappedTokens.length === 0) {
      showFeedback('warn', isZh ? '請先輸入公式' : 'Enter a formula first');
      return;
    }
    applyTransform(
      res.text,
      isZh ? '已逆轉公式文字' : 'Formula inverted',
      res.unmappedTokens,
    );
  };

  const handleMirrorText = (axis: 'lr' | 'fb') => {
    const res = mirrorAlgorithmText(puzzleType, algInput, axis, ftoMode);
    if (res.changedCount === 0 && res.unmappedTokens.length === 0) {
      showFeedback('warn', isZh ? '請先輸入公式' : 'Enter a formula first');
      return;
    }
    const label =
      axis === 'lr'
        ? isZh
          ? '已套用左右鏡像'
          : 'Mirrored left-right'
        : isZh
          ? '已套用前後鏡像'
          : 'Mirrored front-back';
    applyTransform(res.text, label, res.unmappedTokens);
  };

  const handleRotateText = (overrideRot?: string) => {
    const targetRot = (overrideRot ?? rotInput).trim();
    if (!hasText) {
      showFeedback('warn', isZh ? '請先輸入公式' : 'Enter a formula first');
      return;
    }
    if (!targetRot) {
      showFeedback(
        'warn',
        isZh ? '請輸入旋轉角度（例如 y2）' : 'Enter rotation (e.g. y2)',
      );
      return;
    }
    const res = rotateAlgorithmText(puzzleType, algInput, targetRot, ftoMode);
    if (res.invalidRotations.length > 0 && res.changedCount === 0) {
      showFeedback(
        'warn',
        isZh
          ? `無法判讀角度：${res.invalidRotations.join(' ')}`
          : `Invalid rotation: ${res.invalidRotations.join(' ')}`,
      );
      return;
    }
    applyTransform(
      res.text,
      isZh ? `已套用 ${targetRot} 視角修正` : `Rewritten for ${targetRot}`,
      res.unmappedTokens,
    );
  };

  const handleCopy = async () => {
    if (!hasText || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(algInput);
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard API may be blocked in restricted iframes
    }
  };

  return (
    <aside className="absolute inset-y-0 right-0 sm:relative w-[320px] sm:w-[356px] max-w-[92vw] shrink-0 h-full bg-[#16191e]/98 sm:bg-[#16191e] border-l border-white/10 flex flex-col overflow-hidden z-30 sm:z-20 shadow-2xl sm:shadow-none">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Wrench className="w-3.5 h-3.5 text-neutral-300 shrink-0" />
          <span className="text-xs font-semibold text-neutral-100 whitespace-nowrap">
            {isZh ? '公式工作坊' : 'Workshop'}
          </span>
          <span className="text-[11px] text-neutral-500 truncate">
            {puzzleLabel}
          </span>
        </div>
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#111317] hover:bg-white/10 border border-white/15 text-[11px] font-medium text-neutral-200 whitespace-nowrap transition-colors cursor-pointer shrink-0"
        >
          <LogOut className="w-3 h-3" />
          {isZh ? '離開工作坊' : 'Exit'}
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* Quick Puzzle Actions */}
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onScramble}
              title={isZh ? '隨機打亂方塊' : 'Scramble puzzle'}
              className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md bg-[#111317] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 transition-colors cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" />
              {isZh ? '打亂' : 'Scramble'}
            </button>
            <button
              type="button"
              onClick={onOrient}
              disabled={viewMode === 'net'}
              title={
                isZh
                  ? '依目前視角最接近的面重新定向'
                  : 'Orient puzzle to the closest viewed face'
              }
              className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md bg-[#111317] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {orientedFeedback ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Crosshair className="w-3.5 h-3.5" />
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
              onClick={onReset}
              title={isZh ? '重設為還原狀態' : 'Reset to solved'}
              className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md bg-[#111317] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {isZh ? '還原' : 'Reset'}
            </button>
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title={isZh ? '前一動作' : 'Previous move'}
              className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md bg-[#111317] hover:bg-white/10 border border-white/10 text-xs text-neutral-200 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              {isZh ? '前一動作' : 'Prev'}
            </button>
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
                    onClick={() => onFtoModeChange(mode)}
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
        </div>

        {/* Formula Input & Execution */}
        <div className="space-y-2.5 pt-3 border-t border-white/10">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="workshop-alg-input"
              className="text-xs font-medium text-neutral-300"
            >
              {isZh ? '轉動公式' : 'Algorithm'}
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopy}
                disabled={!hasText}
                title={isZh ? '複製公式' : 'Copy formula'}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-neutral-400 hover:text-white hover:bg-white/5 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                {copied ? (isZh ? '已複製' : 'Copied') : isZh ? '複製' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!hasText) return;
                  setPrevAlgText(algInput);
                  onAlgInputChange('');
                }}
                disabled={!hasText}
                title={isZh ? '清空公式' : 'Clear formula'}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-neutral-400 hover:text-white hover:bg-white/5 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                {isZh ? '清空' : 'Clear'}
              </button>
            </div>
          </div>

          <textarea
            id="workshop-alg-input"
            rows={4}
            spellCheck={false}
            value={algInput}
            onChange={(e) => onAlgInputChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                onRunForward();
              }
            }}
            placeholder={placeholder}
            className="w-full rounded-lg bg-[#111317] border border-white/15 focus:border-white/40 px-3 py-2 font-mono text-xs leading-relaxed text-neutral-100 placeholder:text-neutral-600 focus:outline-none resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
            <span className="text-neutral-400">
              {!canExecute
                ? isZh
                  ? '輸入公式後可直接執行或轉換'
                  : 'Enter moves to run or transform'
                : realMoveCount === 0 && hasFtoSwitch
                  ? ftoSwitchLabel
                  : `${
                      isZh
                        ? `已解析 ${realMoveCount} 步`
                        : `${realMoveCount} ${realMoveCount === 1 ? 'move' : 'moves'}`
                    }${hasFtoSwitch ? ` · ${ftoSwitchLabel}` : ''}`}
            </span>
            {parsed.invalidTokens.length > 0 && (
              <span className="text-amber-400 font-mono truncate max-w-full">
                {isZh ? '略過：' : 'Ignored: '}
                {parsed.invalidTokens.slice(0, 6).join(' ')}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onRunForward}
              disabled={!canExecute}
              className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-neutral-100 hover:bg-white text-neutral-950 text-xs font-semibold disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {isZh ? '執行' : 'Run'}
            </button>
            <button
              type="button"
              onClick={onRunReverse}
              disabled={!canExecute}
              title={
                isZh
                  ? '依輸入內容倒序並反轉每一步轉動方塊'
                  : 'Play the inverse of the entered formula'
              }
              className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-[#111317] hover:bg-white/10 border border-white/20 text-neutral-100 text-xs font-semibold disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Rewind className="w-3.5 h-3.5" />
              {isZh ? '逆向轉動' : 'Reverse Run'}
            </button>
          </div>

          <button
            type="button"
            onClick={onExportGif}
            title={
              isZh
                ? '依目前視角與配色將公式匯出為 GIF / MP4 動畫'
                : 'Export this formula as animated GIF or MP4'
            }
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-[#111317] hover:bg-white/10 border border-white/15 text-neutral-200 hover:text-white text-xs font-medium transition-colors cursor-pointer"
          >
            <Film className="w-3.5 h-3.5" />
            {isZh ? '匯出 GIF / 動畫' : 'Export GIF / Video'}
          </button>
        </div>

        {/* Formula Text Transforms */}
        <div className="space-y-3 pt-3 border-t border-white/10">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-neutral-300">
              {isZh ? '公式文字轉換' : 'Formula Transforms'}
            </span>
            {prevAlgText !== null && (
              <button
                type="button"
                onClick={() => {
                  onAlgInputChange(prevAlgText);
                  setPrevAlgText(null);
                  showFeedback('ok', isZh ? '已還原上一段公式文字' : 'Restored previous text');
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-neutral-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
              >
                <Undo2 className="w-3 h-3" />
                {isZh ? '還原文字' : 'Undo text'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={handleInvertText}
              disabled={!hasText}
              className="inline-flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-md bg-[#111317] hover:bg-white/10 border border-white/10 text-[11px] font-medium text-neutral-200 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-neutral-300" />
              <span>{isZh ? '公式逆轉' : 'Invert'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleMirrorText('lr')}
              disabled={!hasText}
              className="inline-flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-md bg-[#111317] hover:bg-white/10 border border-white/10 text-[11px] font-medium text-neutral-200 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <FlipHorizontal2 className="w-3.5 h-3.5 text-neutral-300" />
              <span>{isZh ? '左右鏡像' : 'Mirror L/R'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleMirrorText('fb')}
              disabled={!hasText}
              className="inline-flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-md bg-[#111317] hover:bg-white/10 border border-white/10 text-[11px] font-medium text-neutral-200 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <FlipVertical2 className="w-3.5 h-3.5 text-neutral-300" />
              <span>{isZh ? '前後鏡像' : 'Mirror F/B'}</span>
            </button>
          </div>

          {/* Viewing-Angle Rotation Adjustment */}
          <div className="rounded-lg bg-[#111317] border border-white/10 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="workshop-rot-input"
                className="text-[11px] font-medium text-neutral-300"
              >
                {isZh ? '視角角度修正' : 'View Angle Rewrite'}
              </label>
              <span className="text-[10px] font-mono text-neutral-500">
                {isZh ? '例：y2, y, x y2' : 'e.g. y2, y, x y2'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                id="workshop-rot-input"
                type="text"
                spellCheck={false}
                value={rotInput}
                onChange={(e) => setRotInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleRotateText();
                  }
                }}
                placeholder="y2"
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-[#181b21] border border-white/15 focus:border-white/40 text-xs font-mono text-neutral-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleRotateText()}
                disabled={!hasText || !rotInput.trim()}
                className="px-2.5 py-1.5 rounded bg-neutral-100 hover:bg-white text-neutral-950 text-xs font-semibold whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
              >
                {isZh ? '套用角度' : 'Apply'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {ROTATION_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setRotInput(chip);
                    if (hasText) handleRotateText(chip);
                  }}
                  title={
                    isZh
                      ? `改寫為 ${chip} 視角下的公式`
                      : `Rewrite formula for ${chip} view`
                  }
                  className={`py-1 rounded font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                    rotInput.trim() === chip
                      ? 'bg-white/15 text-white border border-white/25'
                      : 'bg-[#181b21] hover:bg-white/10 text-neutral-300 border border-white/10'
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          {feedback && (
            <p
              className={`text-[11px] leading-snug ${
                feedback.tone === 'ok' ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {feedback.text}
            </p>
          )}
        </div>
      </div>
    </aside>
  );
};
