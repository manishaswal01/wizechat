// frontend/src/components/InputBar.jsx
import React, { useState, useEffect, useRef } from 'react';
import { Send, Paperclip } from 'lucide-react';
import FormattingToolbar from './FormattingToolbar';
import EmojiPicker from 'emoji-picker-react';

export default function InputBar({
    typedMessage,
    setTypedMessage,
    selectedFile,
    setSelectedFile,
    preferences = {},
    onSubmit
}) {
    const [suggestions, setSuggestions] = useState([]);
    const [showToolbar, setShowToolbar] = useState(false);
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);
    const debounceRef = useRef(null);
    const editorRef = useRef(null);

    const enterToSend = preferences.enter_to_send !== false;
    const grammarEnabled = Boolean(preferences.show_grammar_suggestions);

    // Optional grammar check (disabled by default for internal company privacy)
    useEffect(() => {
        if (!grammarEnabled) {
            setSuggestions([]);
            return;
        }
        const text = typedMessage;
        if (!text.trim() || text.length < 10) {
            setSuggestions([]);
            return;
        }
        clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(async () => {
            try {
                const res = await fetch('https://api.languagetool.org/v2/check', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: `text=${encodeURIComponent(text)}&language=en-US`
                });
                const data = await res.json();
                setSuggestions(data.matches || []);
            } catch {
                /* silent */
            }
        }, 1200);
        return () => clearTimeout(debounceRef.current);
    }, [typedMessage, grammarEnabled]);

    const handleInput = () => {
        if (editorRef.current) setTypedMessage(editorRef.current.innerText);
    };

    const insertEmoji = (emoji) => {
        const editor = editorRef.current;
        if (!editor) return;
        editor.focus();

        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            if (editor.contains(range.commonAncestorContainer)) {
                range.deleteContents();
                const textNode = document.createTextNode(emoji);
                range.insertNode(textNode);
                range.setStartAfter(textNode);
                range.setEndAfter(textNode);
                sel.removeAllRanges();
                sel.addRange(range);
            } else {
                const textNode = document.createTextNode(emoji);
                editor.appendChild(textNode);
            }
        } else {
            editor.innerText = (editor.innerText || '') + emoji;
        }
        setTypedMessage(editor.innerText);
    };

    const applyFormat = (type, value) => {
        editorRef.current?.focus();
        if (type === 'bold') document.execCommand('bold');
        else if (type === 'italic') document.execCommand('italic');
        else if (type === 'underline') document.execCommand('underline');
        else if (type === 'color') document.execCommand('foreColor', false, value);
        else if (type === 'font') {
            const map = { Default: 'system-ui', Monospace: 'monospace', Serif: 'serif', Cursive: 'cursive' };
            document.execCommand('fontName', false, map[value]);
        } else if (type === 'size') {
            const map = { Small: '1', Normal: '3', Large: '5', Huge: '7' };
            document.execCommand('fontSize', false, map[value]);
        } else if (type === 'align-left') document.execCommand('justifyLeft');
        else if (type === 'align-center') document.execCommand('justifyCenter');
        else if (type === 'align-right') document.execCommand('justifyRight');
        else if (type === 'code') {
            const selected = (window.getSelection()?.toString() || 'code')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
            document.execCommand(
                'insertHTML',
                false,
                `<code style="background:#1e293b;padding:2px 6px;border-radius:4px;font-family:monospace;color:#60a5fa">${selected}</code>`
            );
        }

        setTimeout(() => {
            if (editorRef.current) setTypedMessage(editorRef.current.innerText);
        }, 10);
    };

    const applySuggestion = (match) => {
        if (!match.replacements?.length || !editorRef.current) return;
        const replacement = match.replacements[0].value;
        const text = editorRef.current.innerText;
        const newText = text.slice(0, match.offset) + replacement + text.slice(match.offset + match.length);
        editorRef.current.innerText = newText;
        setTypedMessage(newText);
        setSuggestions((prev) => prev.filter((m) => m.offset !== match.offset));
    };

    const handleSubmitInternal = (e) => {
        e?.preventDefault();
        if (editorRef.current) {
            const html = editorRef.current.innerHTML;
            const text = editorRef.current.innerText.trim();
            if (!selectedFile && !text) return;
            onSubmit(e || { preventDefault: () => {} }, html);
            editorRef.current.innerHTML = '';
            setTypedMessage('');
            setSuggestions([]);
        } else {
            onSubmit(e || { preventDefault: () => {} });
        }
        setShowEmojiPicker(false);
    };

    return (
        <div className="p-4 bg-slate-900/20 border-t border-slate-800/40">
            {suggestions.length > 0 && (
                <div className="max-w-4xl mx-auto mb-2 flex flex-wrap gap-1.5">
                    {suggestions.slice(0, 4).map((match, i) => (
                        <button
                            key={i}
                            onClick={() => applySuggestion(match)}
                            title={match.message}
                            className="text-[10px] bg-yellow-500/10 border border-yellow-500/30 text-yellow-300 px-2 py-1 rounded-lg hover:bg-yellow-500/20 transition"
                        >
                            💡 {match.replacements?.[0]?.value || match.message.slice(0, 30)}
                        </button>
                    ))}
                </div>
            )}

            <div className="max-w-4xl mx-auto flex flex-col gap-2 bg-slate-900 border border-slate-800 rounded-2xl p-2 focus-within:border-blue-500/80 transition relative">
                {showToolbar && <FormattingToolbar visible={showToolbar} onFormat={applyFormat} />}

                {showEmojiPicker && (
                    <div className="absolute bottom-full mb-2 left-0 z-50">
                        <EmojiPicker
                            onEmojiClick={(e) => insertEmoji(e.emoji)}
                            theme={document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'}
                            height={380}
                            width={320}
                        />
                    </div>
                )}

                {selectedFile && (
                    <div className="px-3 py-1.5 bg-blue-500/10 border border-blue-500/20 rounded-xl flex items-center justify-between text-xs text-blue-400">
                        <span className="truncate font-medium">📎 {selectedFile.name}</span>
                        <button
                            type="button"
                            onClick={() => setSelectedFile(null)}
                            className="hover:text-red-400 font-bold ml-2"
                        >
                            ✕
                        </button>
                    </div>
                )}

                <div
                    ref={editorRef}
                    contentEditable={!selectedFile}
                    suppressContentEditableWarning
                    onInput={handleInput}
                    onKeyDown={(e) => {
                        if (enterToSend && e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSubmitInternal(e);
                        } else if (!enterToSend && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                            e.preventDefault();
                            handleSubmitInternal(e);
                        }
                    }}
                    data-placeholder={
                        selectedFile
                            ? 'File attached — press send...'
                            : enterToSend
                                ? 'Type a message... (Enter to send, Shift+Enter for new line)'
                                : 'Type a message... (Ctrl+Enter or click Send)'
                    }
                    className="flex-1 min-h-[36px] max-h-[120px] overflow-y-auto bg-transparent text-sm text-white p-2 focus:outline-none empty:before:content-[attr(data-placeholder)] empty:before:text-slate-500"
                />

                <div className="flex items-center gap-1 px-1">
                    <label
                        className="p-1.5 text-slate-400 hover:text-blue-400 hover:bg-slate-800 rounded-lg cursor-pointer transition"
                        title="Attach file"
                    >
                        <Paperclip className="h-4 w-4" />
                        <input
                            type="file"
                            className="hidden"
                            onChange={(e) => {
                                if (e.target.files?.[0]) setSelectedFile(e.target.files[0]);
                                e.target.value = '';
                            }}
                        />
                    </label>

                    <button
                        type="button"
                        onClick={() => { setShowEmojiPicker((p) => !p); setShowToolbar(false); }}
                        className={`p-1.5 rounded-lg transition text-lg leading-none ${
                            showEmojiPicker
                                ? 'bg-yellow-500/20 text-yellow-300'
                                : 'text-slate-400 hover:text-yellow-300 hover:bg-slate-800'
                        }`}
                        title="Emoji"
                    >
                        😊
                    </button>

                    <button
                        type="button"
                        onClick={() => { setShowToolbar((p) => !p); setShowEmojiPicker(false); }}
                        className={`p-1.5 rounded-lg transition font-black text-sm w-7 h-7 flex items-center justify-center ${
                            showToolbar
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-400 hover:text-white hover:bg-slate-800'
                        }`}
                        title="Text Formatting"
                    >
                        A
                    </button>

                    <div className="flex-1" />

                    <button
                        type="button"
                        onClick={handleSubmitInternal}
                        className="p-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl shadow-md transition"
                        title="Send message"
                    >
                        <Send className="h-4 w-4" />
                    </button>
                </div>
            </div>
        </div>
    );
}