import React, { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import {
  DARK_GRAY_COLOR,
  GRAY_MASK_COLOR,
  parseTextToStickers,
  serializeStickersToText,
} from '../data/puzzleDefinitions';
import { Lang, PuzzleDefinition, StickerState } from '../types/puzzle';

interface TextNotationModalProps {
  open: boolean;
  lang: Lang;
  definition: PuzzleDefinition;
  stickers: StickerState[];
  onApplyStickers: (next: StickerState[]) => void;
  onClose: () => void;
}

const COLOR_EN_NAME_MAP: Record<string, string> = {
  white: 'White',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  red: 'Red',
  orange: 'Orange',
  'light-orange': 'Light Orange',
  gray: 'Grey',
  purple: 'Purple',
  cream: 'Light Yellow',
  pink: 'Pink',
  lime: 'Lime',
  sky: 'Sky Blue',
};

export function TextNotationModal({
  open,
  lang,
  definition,
  stickers,
  onApplyStickers,
  onClose,
}: TextNotationModalProps) {
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const isZh = lang === 'zh';

  useEffect(() => {
    if (open) {
      setDraft(serializeStickersToText(definition, stickers));
      setFeedback(null);
    }
  }, [open, definition, stickers]);

  if (!open) return null;

  const handleApply = () => {
    const res = parseTextToStickers(draft, definition, stickers);
    if (!res.valid) {
      setFeedback(
        isZh
          ? '無法解析代碼，請確認字元符合下方色碼表'
          : 'Invalid notation. Check characters against the color codes below.',
      );
      return;
    }
    onApplyStickers(res.stickers);
    setFeedback(isZh ? '已套用配色' : 'Colors applied');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setFeedback(
        isZh
          ? '瀏覽器不支援自動複製，請手動全選複製'
          : 'Clipboard unavailable. Please select and copy manually.',
      );
    }
  };

  const handleInsertChar = (code: string) => {
    setDraft((prev) => prev + code);
  };

  const puzzleTitle = isZh ? definition.shortName : definition.englishName;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-neutral-100">
              {isZh ? '文字輸入配色' : 'Text Color Notation'} · {puzzleTitle}
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              {isZh
                ? '輸入單字元色碼或依面別標籤編輯'
                : 'Enter single-character color codes or edit by face tag'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label={isZh ? '關閉文字輸入視窗' : 'Close text notation modal'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label
                htmlFor="facelet-code-input"
                className="text-xs font-medium text-slate-300"
              >
                {isZh ? '色塊編碼字串' : 'Sticker Code String'}
              </label>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 text-xs text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    {isZh ? '已複製' : 'Copied'}
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    {isZh ? '複製目前代碼' : 'Copy Code'}
                  </>
                )}
              </button>
            </div>
            <textarea
              id="facelet-code-input"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setFeedback(null);
              }}
              rows={4}
              spellCheck={false}
              className="w-full rounded-xl bg-slate-950 border border-slate-700/80 px-3.5 py-3 font-mono text-xs leading-relaxed text-slate-100 focus:outline-none focus:border-sky-500 transition-colors"
              placeholder={
                isZh
                  ? '輸入如 U:WWWWWWWWW R:RRRRRRRRR ... 或連續字元字串'
                  : 'e.g. U:WWWWWWWWW R:RRRRRRRRR ... or continuous characters'
              }
            />
          </div>

          {/* Legend */}
          <div>
            <div className="text-xs font-medium text-slate-300 mb-2">
              {isZh
                ? '可用字元色碼（點擊可附加至後方）'
                : 'Color Codes (click to append)'}
            </div>
            <div className="flex flex-wrap gap-2">
              {definition.officialPalette.map((p) => {
                const faceTagMatch = p.label.match(/\(([^)]+)\)/);
                const enColor = COLOR_EN_NAME_MAP[p.id] ?? p.id;
                const displayLabel = isZh
                  ? p.label
                  : faceTagMatch
                    ? `${enColor} (${faceTagMatch[1]})`
                    : enColor;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleInsertChar(p.code)}
                    className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700/60 text-xs text-slate-200 transition-colors cursor-pointer"
                  >
                    <span
                      className="w-3 h-3 rounded-sm border border-white/20 shrink-0"
                      style={{ backgroundColor: p.hex }}
                    />
                    <span className="font-mono font-semibold text-white">
                      {p.code}
                    </span>
                    <span className="text-slate-400">{displayLabel}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => handleInsertChar(GRAY_MASK_COLOR.code)}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700/60 text-xs text-slate-200 transition-colors cursor-pointer"
              >
                <span
                  className="w-3 h-3 rounded-sm border border-white/20 shrink-0"
                  style={{ backgroundColor: GRAY_MASK_COLOR.hex }}
                />
                <span className="font-mono font-semibold text-white">X</span>
                <span className="text-slate-400">
                  {isZh ? '遮罩灰' : 'Mask Grey'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleInsertChar(DARK_GRAY_COLOR.code)}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700/60 text-xs text-slate-200 transition-colors cursor-pointer"
              >
                <span
                  className="w-3 h-3 rounded-sm border border-white/20 shrink-0"
                  style={{ backgroundColor: DARK_GRAY_COLOR.hex }}
                />
                <span className="font-mono font-semibold text-white">K</span>
                <span className="text-slate-400">
                  {isZh ? '深炭灰' : 'Dark Grey'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleInsertChar('.')}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700/60 text-xs text-slate-200 transition-colors cursor-pointer"
              >
                <span className="w-3 h-3 rounded-sm border border-dashed border-slate-400 shrink-0" />
                <span className="font-mono font-semibold text-white">.</span>
                <span className="text-slate-400">
                  {isZh ? '全透明' : 'Transparent'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleInsertChar('-')}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700/60 text-xs text-slate-200 transition-colors cursor-pointer"
              >
                <span
                  className="w-3 h-3 rounded-sm border border-white/20 shrink-0"
                  style={{ backgroundColor: GRAY_MASK_COLOR.hex, opacity: 0.35 }}
                />
                <span className="font-mono font-semibold text-white">-</span>
                <span className="text-slate-400">
                  {isZh ? '半透明灰' : 'Ghost Grey'}
                </span>
              </button>
            </div>
          </div>

          {feedback && (
            <div className="text-xs text-sky-400 font-medium">{feedback}</div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 bg-slate-950/60 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {isZh ? '關閉' : 'Close'}
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="px-4 py-2 rounded-lg text-xs font-medium bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors cursor-pointer"
          >
            {isZh ? '套用配色至方塊' : 'Apply Colors'}
          </button>
        </div>
      </div>
    </div>
  );
}
