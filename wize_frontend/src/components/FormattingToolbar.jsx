import React from 'react';
import { Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight } from 'lucide-react';

const COLORS = ['#ffffff', '#60a5fa', '#34d399', '#f87171', '#fbbf24', '#a78bfa', '#fb923c'];
const FONTS = ['Default', 'Monospace', 'Serif', 'Cursive'];
const SIZES = ['Small', 'Normal', 'Large', 'Huge'];

export default function FormattingToolbar({ onFormat, visible }) {
    if (!visible) return null;

    return (
        <div className="absolute bottom-full mb-2 left-0 z-50 bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl p-3 flex flex-wrap gap-3 w-[340px]">
            
            {/* Row 1: Style Buttons */}
            <div className="flex gap-1 w-full">
                <button type="button" onClick={() => onFormat('bold')}
                    className="p-2 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white transition" title="Bold">
                    <Bold className="h-3.5 w-3.5"/>
                </button>
                <button type="button" onClick={() => onFormat('italic')}
                    className="p-2 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white transition" title="Italic">
                    <Italic className="h-3.5 w-3.5"/>
                </button>
                <button type="button" onClick={() => onFormat('underline')}
                    className="p-2 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white transition" title="Underline">
                    <Underline className="h-3.5 w-3.5"/>
                </button>

                <div className="w-px bg-slate-700 mx-1"/>

                <button type="button" onClick={() => onFormat('align-left')}
                    className="p-2 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white transition">
                    <AlignLeft className="h-3.5 w-3.5"/>
                </button>
                <button type="button" onClick={() => onFormat('align-center')}
                    className="p-2 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white transition">
                    <AlignCenter className="h-3.5 w-3.5"/>
                </button>
                <button type="button" onClick={() => onFormat('align-right')}
                    className="p-2 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white transition">
                    <AlignRight className="h-3.5 w-3.5"/>
                </button>

                <div className="w-px bg-slate-700 mx-1"/>

                {/* Code block */}
                <button type="button" onClick={() => onFormat('code')}
                    className="p-2 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white transition font-mono text-xs" title="Code">
                    {'</>'}
                </button>
            </div>

            {/* Row 2: Colors */}
            <div className="flex gap-1.5 items-center w-full">
                <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider w-10 shrink-0">Color</span>
                <div className="flex gap-1.5 flex-wrap">
                    {COLORS.map(color => (
                        <button
                            key={color}
                            type="button"
                            onClick={() => onFormat('color', color)}
                            className="h-5 w-5 rounded-full border-2 border-slate-600 hover:border-white transition hover:scale-110"
                            style={{ backgroundColor: color }}
                        />
                    ))}
                </div>
            </div>

            {/* Row 3: Font Family */}
            <div className="flex gap-1.5 items-center w-full">
                <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider w-10 shrink-0">Font</span>
                <div className="flex gap-1">
                    {FONTS.map(font => (
                        <button key={font} type="button"
                            onClick={() => onFormat('font', font)}
                            className="text-[10px] px-2 py-1 bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-lg transition">
                            {font}
                        </button>
                    ))}
                </div>
            </div>

            {/* Row 4: Font Size */}
            <div className="flex gap-1.5 items-center w-full">
                <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider w-10 shrink-0">Size</span>
                <div className="flex gap-1">
                    {SIZES.map(size => (
                        <button key={size} type="button"
                            onClick={() => onFormat('size', size)}
                            className="text-[10px] px-2 py-1 bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-lg transition">
                            {size}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}