import React, { useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ChevronDown,
  Eraser,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  List,
  ListOrdered,
  ListTree,
  MoveVertical,
} from 'lucide-react';

export interface WordDocStyle {
  fontFamily: string;
  fontFamilyLabel: string;
  fontSizePt: number;
  textAlign: 'left' | 'center' | 'right' | 'justify';
  lineHeight: number;
  indentLevel: number;
  textColor: string;
  highlightColor: string;
}

export const DEFAULT_WORD_STYLE: WordDocStyle = {
  fontFamily: 'Calibri, "Segoe UI", Roboto, sans-serif',
  fontFamilyLabel: 'Calibri (Corpo)',
  fontSizePt: 11,
  textAlign: 'justify',
  lineHeight: 1.5,
  indentLevel: 0,
  textColor: '#E6EDF3',
  highlightColor: '#FEF08A',
};

export type WordFormatAction =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strikethrough'
  | 'subscript'
  | 'superscript'
  | 'clear'
  | 'effect'
  | 'highlight'
  | 'color'
  | 'bullet'
  | 'numbered'
  | 'multilevel'
  | 'indent-decrease'
  | 'indent-increase'
  | 'case-upper'
  | 'case-lower'
  | 'case-sentence'
  | 'case-title';

const FONT_FAMILIES = [
  { label: 'Calibri (Corpo)', value: 'Calibri, "Segoe UI", Roboto, sans-serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif' },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Garamond', value: 'Garamond, "Times New Roman", serif' },
  { label: 'Verdana', value: 'Verdana, Geneva, sans-serif' },
  { label: 'Courier New', value: '"Courier New", Courier, monospace' },
];

const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];

const HIGHLIGHT_SWATCHES = [
  { label: 'Amarelo', color: '#FEF08A' },
  { label: 'Verde-Lima', color: '#D4FF00' },
  { label: 'Ciano', color: '#67E8F9' },
  { label: 'Rosa', color: '#FBCFE8' },
  { label: 'Sem realce', color: '' },
];

const TEXT_COLOR_SWATCHES = [
  { label: 'Padrão', color: '#E6EDF3' },
  { label: 'Vermelho', color: '#EF4444' },
  { label: 'Azul / Ciano', color: '#00E5FF' },
  { label: 'Ouro / Amarelo', color: '#FACC15' },
  { label: 'Verde', color: '#22C55E' },
  { label: 'Cinza Sóbrio', color: '#94A3B8' },
];

const LINE_HEIGHTS = [1.0, 1.15, 1.5, 2.0];

interface WordFormattingRibbonProps {
  styleState: WordDocStyle;
  activeFormats: string[];
  onChangeStyle: (patch: Partial<WordDocStyle>) => void;
  onApplyFormat: (action: WordFormatAction, value?: string) => void;
  onResetFormatting: () => void;
}

/**
 * Faixa de formatação estilo Microsoft Word (grupos Fonte e Parágrafo).
 */
export const WordFormattingRibbon: React.FC<WordFormattingRibbonProps> = ({
  styleState,
  activeFormats,
  onChangeStyle,
  onApplyFormat,
  onResetFormatting,
}) => {
  const [openMenu, setOpenMenu] = useState<'case' | 'highlight' | 'color' | 'spacing' | null>(null);

  const stepFontSize = (delta: number) => {
    const idx = FONT_SIZES.findIndex((s) => s >= styleState.fontSizePt);
    const curIdx = idx === -1 ? FONT_SIZES.length - 1 : idx;
    const nextIdx = Math.max(0, Math.min(FONT_SIZES.length - 1, curIdx + delta));
    onChangeStyle({ fontSizePt: FONT_SIZES[nextIdx] });
  };

  const activePillCls =
    'bg-[#FACC15]/25 border-[#FACC15]/70 text-[#FDE047] shadow-[inset_0_0_0_1px_rgba(250,204,21,0.25)]';
  const idleBtnCls =
    'border-transparent text-[#CBD5E1] hover:bg-[#1E242E] hover:border-[#2E3644] hover:text-white';

  return (
    <div
      data-testid="word-formatting-ribbon"
      className="shrink-0 bg-[#101318] border-b border-[#22262E] px-3 py-1.5 flex flex-wrap items-stretch gap-3 select-none relative z-20"
    >
      {/* GRUPO FONTE */}
      <div className="flex flex-col justify-between pr-3 border-r border-[#22262E]">
        <div className="space-y-1">
          {/* Linha superior Fonte */}
          <div className="flex items-center gap-1 flex-wrap">
            <select
              aria-label="Família da Fonte"
              title="Fonte"
              value={styleState.fontFamily}
              onChange={(e) => {
                const found = FONT_FAMILIES.find((f) => f.value === e.target.value);
                onChangeStyle({
                  fontFamily: e.target.value,
                  fontFamilyLabel: found?.label || 'Calibri (Corpo)',
                });
              }}
              className="h-6 bg-[#0A0B0D] border border-[#2A303C] rounded px-1.5 text-[11px] text-[#E6EDF3] w-[124px] focus:outline-none focus:border-[#00E5FF] cursor-pointer"
            >
              {FONT_FAMILIES.map((f) => (
                <option key={f.label} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Tamanho da Fonte"
              title="Tamanho da Fonte (pt)"
              value={styleState.fontSizePt}
              onChange={(e) => onChangeStyle({ fontSizePt: Number(e.target.value) })}
              className="h-6 bg-[#0A0B0D] border border-[#2A303C] rounded px-1 text-[11px] font-mono-tabular text-[#E6EDF3] w-[50px] focus:outline-none focus:border-[#00E5FF] cursor-pointer"
            >
              {FONT_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => stepFontSize(1)}
              title="Aumentar Tamanho da Fonte (A▲)"
              className={`h-6 px-1.5 rounded border text-[11px] font-serif font-bold flex items-center cursor-pointer ${idleBtnCls}`}
            >
              A<span className="text-[8px] text-[#00E5FF] -mt-1.5 ml-0.5">▲</span>
            </button>

            <button
              type="button"
              onClick={() => stepFontSize(-1)}
              title="Diminuir Tamanho da Fonte (A▼)"
              className={`h-6 px-1.5 rounded border text-[10px] font-serif font-bold flex items-center cursor-pointer ${idleBtnCls}`}
            >
              A<span className="text-[7px] text-[#00E5FF] -mt-1.5 ml-0.5">▼</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'case' ? null : 'case'))}
                title="Maiúsculas e Minúsculas (Aa)"
                className={`h-6 px-1.5 rounded border text-[11px] font-medium flex items-center gap-0.5 cursor-pointer ${idleBtnCls}`}
              >
                <span>Aa</span>
                <ChevronDown className="w-2.5 h-2.5 text-[#8B949E]" />
              </button>
              {openMenu === 'case' && (
                <div className="absolute left-0 top-full mt-1 w-44 bg-[#121418] border border-[#22262E] rounded-md shadow-2xl py-1 z-50 text-[11px]">
                  {[
                    { id: 'case-sentence' as const, label: 'Primeira letra da frase' },
                    { id: 'case-lower' as const, label: 'minúsculas' },
                    { id: 'case-upper' as const, label: 'MAIÚSCULAS' },
                    { id: 'case-title' as const, label: 'Colocar Cada Palavra em Maiúscula' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onApplyFormat(item.id);
                        setOpenMenu(null);
                      }}
                      className="w-full text-left px-2.5 py-1 text-[#E6EDF3] hover:bg-[#1E242E] cursor-pointer"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onApplyFormat('clear');
                onResetFormatting();
              }}
              title="Limpar Toda a Formatação"
              className={`h-6 px-1.5 rounded border flex items-center gap-0.5 text-[10px] cursor-pointer ${idleBtnCls}`}
            >
              <Eraser className="w-3.5 h-3.5 text-[#F472B6]" />
            </button>
          </div>

          {/* Linha inferior Fonte */}
          <div className="flex items-center gap-0.5 flex-wrap">
            <button
              type="button"
              onClick={() => onApplyFormat('bold')}
              title="Negrito (N)"
              className={`h-6 w-6 rounded border text-[12px] font-serif font-extrabold flex items-center justify-center cursor-pointer ${
                activeFormats.includes('bold') ? activePillCls : idleBtnCls
              }`}
            >
              N
            </button>

            <button
              type="button"
              onClick={() => onApplyFormat('italic')}
              title="Itálico (I)"
              className={`h-6 w-6 rounded border text-[12px] font-serif italic flex items-center justify-center cursor-pointer ${
                activeFormats.includes('italic') ? activePillCls : idleBtnCls
              }`}
            >
              I
            </button>

            <button
              type="button"
              onClick={() => onApplyFormat('underline')}
              title="Sublinhado (S)"
              className={`h-6 w-6 rounded border text-[12px] font-serif underline flex items-center justify-center cursor-pointer ${
                activeFormats.includes('underline') ? activePillCls : idleBtnCls
              }`}
            >
              S
            </button>

            <button
              type="button"
              onClick={() => onApplyFormat('strikethrough')}
              title="Tachado (abc)"
              className={`h-6 px-1.5 rounded border text-[11px] line-through flex items-center justify-center cursor-pointer ${
                activeFormats.includes('strikethrough') ? activePillCls : idleBtnCls
              }`}
            >
              abc
            </button>

            <button
              type="button"
              onClick={() => onApplyFormat('subscript')}
              title="Subscrito (x₂)"
              className={`h-6 w-6 rounded border text-[11px] flex items-center justify-center cursor-pointer ${
                activeFormats.includes('subscript') ? activePillCls : idleBtnCls
              }`}
            >
              x<sub className="text-[8px] text-[#00E5FF]">2</sub>
            </button>

            <button
              type="button"
              onClick={() => onApplyFormat('superscript')}
              title="Sobrescrito (x²)"
              className={`h-6 w-6 rounded border text-[11px] flex items-center justify-center cursor-pointer ${
                activeFormats.includes('superscript') ? activePillCls : idleBtnCls
              }`}
            >
              x<sup className="text-[8px] text-[#00E5FF]">2</sup>
            </button>

            <div className="w-px h-4 bg-[#22262E] mx-0.5" />

            <button
              type="button"
              onClick={() => onApplyFormat('effect')}
              title="Efeitos de Texto / Citação Forense (A)"
              className={`h-6 px-1.5 rounded border text-[12px] font-bold flex items-center cursor-pointer text-[#60A5FA] drop-shadow-[0_0_4px_rgba(96,165,250,0.65)] ${idleBtnCls}`}
            >
              A
            </button>

            {/* Realce de texto */}
            <div className="relative">
              <div className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => onApplyFormat('highlight', styleState.highlightColor)}
                  title="Cor do Realce do Texto"
                  className={`h-6 px-1.5 rounded-l border flex flex-col items-center justify-center cursor-pointer ${idleBtnCls}`}
                >
                  <Highlighter className="w-3 h-3 text-[#E6EDF3]" />
                  <span
                    className="w-3.5 h-[2.5px] rounded-full mt-0.5"
                    style={{ backgroundColor: styleState.highlightColor || '#FEF08A' }}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'highlight' ? null : 'highlight'))}
                  title="Escolher cor do realce"
                  className={`h-6 px-0.5 rounded-r border border-l-0 flex items-center cursor-pointer ${idleBtnCls}`}
                >
                  <ChevronDown className="w-2.5 h-2.5 text-[#8B949E]" />
                </button>
              </div>
              {openMenu === 'highlight' && (
                <div className="absolute left-0 top-full mt-1 w-36 bg-[#121418] border border-[#22262E] rounded-md shadow-2xl p-1.5 z-50 space-y-1 text-[11px]">
                  {HIGHLIGHT_SWATCHES.map((sw) => (
                    <button
                      key={sw.label}
                      type="button"
                      onClick={() => {
                        onChangeStyle({ highlightColor: sw.color });
                        if (sw.color) onApplyFormat('highlight', sw.color);
                        setOpenMenu(null);
                      }}
                      className="w-full text-left px-2 py-1 rounded hover:bg-[#1E242E] flex items-center gap-2 text-[#E6EDF3] cursor-pointer"
                    >
                      <span
                        className="w-3 h-3 rounded-sm border border-[#2A303C]"
                        style={{ backgroundColor: sw.color || 'transparent' }}
                      />
                      <span>{sw.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Cor da Fonte */}
            <div className="relative">
              <div className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => onApplyFormat('color', styleState.textColor)}
                  title="Cor da Fonte"
                  className={`h-6 px-1.5 rounded-l border flex flex-col items-center justify-center cursor-pointer ${idleBtnCls}`}
                >
                  <span className="text-[11px] font-bold leading-none">A</span>
                  <span
                    className="w-3.5 h-[2.5px] rounded-full mt-0.5"
                    style={{ backgroundColor: styleState.textColor === '#E6EDF3' ? '#EF4444' : styleState.textColor }}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'color' ? null : 'color'))}
                  title="Escolher cor da fonte"
                  className={`h-6 px-0.5 rounded-r border border-l-0 flex items-center cursor-pointer ${idleBtnCls}`}
                >
                  <ChevronDown className="w-2.5 h-2.5 text-[#8B949E]" />
                </button>
              </div>
              {openMenu === 'color' && (
                <div className="absolute left-0 top-full mt-1 w-40 bg-[#121418] border border-[#22262E] rounded-md shadow-2xl p-1.5 z-50 space-y-1 text-[11px]">
                  {TEXT_COLOR_SWATCHES.map((sw) => (
                    <button
                      key={sw.label}
                      type="button"
                      onClick={() => {
                        onChangeStyle({ textColor: sw.color });
                        onApplyFormat('color', sw.color);
                        setOpenMenu(null);
                      }}
                      className="w-full text-left px-2 py-1 rounded hover:bg-[#1E242E] flex items-center gap-2 text-[#E6EDF3] cursor-pointer"
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-[#2A303C]"
                        style={{ backgroundColor: sw.color }}
                      />
                      <span>{sw.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="text-[9px] font-mono-tabular uppercase tracking-wider text-[#8B949E] text-center pt-0.5">
          Fonte
        </div>
      </div>

      {/* GRUPO PARÁGRAFO */}
      <div className="flex flex-col justify-between">
        <div className="space-y-1">
          {/* Linha superior Parágrafo */}
          <div className="flex items-center gap-0.5 flex-wrap">
            <button
              type="button"
              onClick={() => onApplyFormat('bullet')}
              title="Marcadores (Lista)"
              className={`h-6 px-1.5 rounded border flex items-center gap-0.5 cursor-pointer ${idleBtnCls}`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onApplyFormat('numbered')}
              title="Numeração"
              className={`h-6 px-1.5 rounded border flex items-center gap-0.5 cursor-pointer ${idleBtnCls}`}
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onApplyFormat('multilevel')}
              title="Lista de Vários Níveis"
              className={`h-6 px-1.5 rounded border flex items-center gap-0.5 cursor-pointer ${idleBtnCls}`}
            >
              <ListTree className="w-3.5 h-3.5" />
            </button>

            <div className="w-px h-4 bg-[#22262E] mx-0.5" />

            <button
              type="button"
              onClick={() => {
                onChangeStyle({ indentLevel: Math.max(0, styleState.indentLevel - 1) });
                onApplyFormat('indent-decrease');
              }}
              title="Diminuir Recuo"
              className={`h-6 px-1.5 rounded border flex items-center cursor-pointer ${idleBtnCls}`}
            >
              <IndentDecrease className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeStyle({ indentLevel: Math.min(4, styleState.indentLevel + 1) });
                onApplyFormat('indent-increase');
              }}
              title="Aumentar Recuo"
              className={`h-6 px-1.5 rounded border flex items-center cursor-pointer ${idleBtnCls}`}
            >
              <IndentIncrease className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Linha inferior Parágrafo */}
          <div className="flex items-center gap-0.5 flex-wrap">
            {(
              [
                { align: 'left' as const, title: 'Alinhar à Esquerda', icon: <AlignLeft className="w-3.5 h-3.5" /> },
                { align: 'center' as const, title: 'Centralizar', icon: <AlignCenter className="w-3.5 h-3.5" /> },
                { align: 'right' as const, title: 'Alinhar à Direita', icon: <AlignRight className="w-3.5 h-3.5" /> },
                { align: 'justify' as const, title: 'Justificar', icon: <AlignJustify className="w-3.5 h-3.5" /> },
              ]
            ).map((btn) => (
              <button
                key={btn.align}
                type="button"
                onClick={() => onChangeStyle({ textAlign: btn.align })}
                title={btn.title}
                aria-pressed={styleState.textAlign === btn.align}
                className={`h-6 w-6 rounded border flex items-center justify-center cursor-pointer ${
                  styleState.textAlign === btn.align ? activePillCls : idleBtnCls
                }`}
              >
                {btn.icon}
              </button>
            ))}

            <div className="w-px h-4 bg-[#22262E] mx-0.5" />

            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'spacing' ? null : 'spacing'))}
                title="Espaçamento de Linha e Parágrafo"
                className={`h-6 px-1.5 rounded border flex items-center gap-0.5 text-[10px] font-mono-tabular cursor-pointer ${idleBtnCls}`}
              >
                <MoveVertical className="w-3 h-3 text-[#00E5FF]" />
                <span>{styleState.lineHeight.toFixed(styleState.lineHeight % 1 === 0 ? 1 : 2)}</span>
                <ChevronDown className="w-2.5 h-2.5 text-[#8B949E]" />
              </button>
              {openMenu === 'spacing' && (
                <div className="absolute right-0 top-full mt-1 w-28 bg-[#121418] border border-[#22262E] rounded-md shadow-2xl p-1 z-50 text-[11px]">
                  {LINE_HEIGHTS.map((lh) => (
                    <button
                      key={lh}
                      type="button"
                      onClick={() => {
                        onChangeStyle({ lineHeight: lh });
                        setOpenMenu(null);
                      }}
                      className={`w-full text-left px-2 py-1 rounded hover:bg-[#1E242E] font-mono-tabular cursor-pointer ${
                        styleState.lineHeight === lh ? 'text-[#D4FF00] font-semibold' : 'text-[#E6EDF3]'
                      }`}
                    >
                      {lh.toFixed(lh % 1 === 0 ? 1 : 2)}x
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="text-[9px] font-mono-tabular uppercase tracking-wider text-[#8B949E] text-center pt-0.5">
          Parágrafo
        </div>
      </div>
    </div>
  );
};
