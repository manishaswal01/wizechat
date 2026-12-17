// frontend/src/components/ChatBox.jsx
import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Paperclip, Trash2, FolderTree, Pencil, Check, X, Smile, Download } from 'lucide-react';
import { sanitizeHtml, getAuthFileUrl } from '../utils/sanitize';

const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '👏', '🎉'];

const formatTime = (timestamp) => {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const isYesterday = date.toDateString() === yesterday.toDateString();

    const timeStr = date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    if (isToday) return timeStr;
    if (isYesterday) return `Yesterday, ${timeStr}`;
    return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + timeStr;
};

const getDateLabel = (timestamp) => {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);

    if (date.toDateString() === now.toDateString()) return 'Today';
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
};

const isImageFile = (url) => /\.(jpg|jpeg|png|gif|webp)$/i.test(url || '');

export default function ChatBox({
    messages,
    currentUser,
    apiBase,
    token,
    preferences = {},
    onNetworkPathClick,
    onDeleteMessage,
    onEditMessage,
    onReactMessage
}) {
    const bottomRef = useRef(null);
    const [copiedPath, setCopiedPath] = useState(null);
    const [editingMsgId, setEditingMsgId] = useState(null);
    const [editText, setEditText] = useState('');
    const [showReactionPicker, setShowReactionPicker] = useState(null);

    const compactMode = Boolean(preferences.compact_mode);
    const showTimestamps = preferences.show_timestamps !== false;

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    const canDelete = (msg) => {
        if (currentUser.role === 'admin') return true;
        if (msg.sender_id !== currentUser.id) return false;
        const diffMs = Date.now() - new Date(msg.created_at).getTime();
        return diffMs <= 60 * 1000;
    };

    const canEdit = (msg) => {
        if (msg.sender_id !== currentUser.id) return false;
        const diffMs = Date.now() - new Date(msg.created_at).getTime();
        return diffMs <= 5 * 60 * 1000;
    };

    const localNetworkPathRegex = /(?:[a-zA-Z]:\\[\\\w\s\-.()]+|\\\\[\\\w\s\-.()]+)/g;

    const handlePathClick = (path) => {
        onNetworkPathClick(path);
        setCopiedPath(path);
        setTimeout(() => setCopiedPath(null), 2000);
    };

    const handleReact = (msgId, emoji) => {
        if (onReactMessage) {
            onReactMessage(msgId, emoji);
        }
        setShowReactionPicker(null);
    };

    const renderMessageText = (text) => {
        if (!text) return null;
        if (/<[a-z][\s\S]*>/i.test(text)) {
            return (
                <div
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(text) }}
                    className="text-sm leading-relaxed break-words"
                />
            );
        }
        const parts = text.split(localNetworkPathRegex);
        const matches = text.match(localNetworkPathRegex);
        if (!matches) return <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{text}</p>;
        return (
            <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                {parts.map((part, index) => (
                    <React.Fragment key={index}>
                        {part}
                        {matches[index] && (
                            <button
                                onClick={() => handlePathClick(matches[index])}
                                className="inline-flex items-center gap-1 bg-black/40 hover:bg-black/60 text-blue-400 px-2 py-0.5 rounded-md font-mono text-xs border border-white/5 mx-1 transition"
                            >
                                <FolderTree className="h-3 w-3 text-blue-400 shrink-0" />
                                {matches[index]}
                                {copiedPath === matches[index] && (
                                    <span className="ml-2 text-green-400 text-[10px] font-semibold">✓ Copied</span>
                                )}
                            </button>
                        )}
                    </React.Fragment>
                ))}
            </p>
        );
    };

    let lastDateLabel = '';

    return (
        <div className={`flex-1 overflow-y-auto ${compactMode ? 'p-3 space-y-0.5' : 'p-6 space-y-1'} bg-slate-950`}>
            {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-600 gap-2">
                    <MessageSquare className="h-8 w-8 stroke-[1.5]" />
                    <p className="text-xs font-medium">No messages yet. Start the conversation below.</p>
                </div>
            ) : (
                messages.map((msg, index) => {
                    const isMe = msg.sender_id === currentUser.id;
                    const dateLabel = getDateLabel(msg.created_at);
                    const showDateSeparator = dateLabel !== lastDateLabel;
                    if (showDateSeparator) lastDateLabel = dateLabel;

                    const msgReactions = (msg.reactions && typeof msg.reactions === 'object') ? msg.reactions : {};
                    const hasReactions = Object.keys(msgReactions).length > 0;
                    const fileHref = getAuthFileUrl(apiBase, msg.file_url, token, false);
                    const fileDownloadHref = getAuthFileUrl(apiBase, msg.file_url, token, true);

                    return (
                        <React.Fragment key={msg.id || index}>
                            {showDateSeparator && (
                                <div className="flex items-center gap-3 my-4">
                                    <div className="flex-1 h-px bg-slate-800" />
                                    <span className="text-[10px] font-semibold text-slate-500 bg-slate-900 px-3 py-1 rounded-full border border-slate-800">
                                        {dateLabel}
                                    </span>
                                    <div className="flex-1 h-px bg-slate-800" />
                                </div>
                            )}

                            <div className={`flex flex-col max-w-[72%] ${compactMode ? 'mb-0.5' : 'mb-1.5'} ${isMe ? 'ml-auto items-end' : 'mr-auto items-start'}`}>
                                <span className="text-[11px] text-slate-500 mb-0.5 px-1 font-medium">
                                    {msg.username || 'Employee'}
                                </span>

                                <div className="relative group">
                                    <div
                                        className={`${compactMode ? 'px-3 py-2' : 'p-3'} rounded-2xl shadow-sm ${
                                            isMe
                                                ? 'bg-blue-600 text-white rounded-tr-none'
                                                : 'bg-slate-900 border border-slate-800 text-slate-200 rounded-tl-none'
                                        }`}
                                    >
                                        {editingMsgId === msg.id ? (
                                            <div className="flex gap-1 items-center">
                                                <input
                                                    value={editText}
                                                    onChange={(e) => setEditText(e.target.value)}
                                                    className="bg-blue-700 text-white text-sm px-2 py-1 rounded-lg outline-none border border-blue-400 min-w-[160px]"
                                                    autoFocus
                                                />
                                                <button
                                                    onClick={() => { onEditMessage(msg.id, editText); setEditingMsgId(null); }}
                                                    className="p-1 bg-green-600 rounded-lg hover:bg-green-500"
                                                    title="Save edit"
                                                >
                                                    <Check className="h-3 w-3 text-white" />
                                                </button>
                                                <button
                                                    onClick={() => setEditingMsgId(null)}
                                                    className="p-1 bg-slate-700 rounded-lg hover:bg-slate-600"
                                                    title="Cancel"
                                                >
                                                    <X className="h-3 w-3 text-white" />
                                                </button>
                                            </div>
                                        ) : (
                                            <>
                                                {renderMessageText(msg.message_text)}
                                                {msg.is_edited && (
                                                    <span className={`text-[9px] mt-0.5 block ${isMe ? 'text-blue-200' : 'text-slate-400'}`}>
                                                        (edited)
                                                    </span>
                                                )}
                                            </>
                                        )}

                                        {msg.file_url && (
                                            <div className="mt-2 space-y-1.5">
                                                {isImageFile(msg.file_url) && (
                                                    <a href={fileHref} target="_blank" rel="noreferrer" className="block">
                                                        <img
                                                            src={fileHref}
                                                            alt={msg.file_name || 'Attachment'}
                                                            className="max-h-48 rounded-xl border border-white/10 object-cover"
                                                        />
                                                    </a>
                                                )}
                                                <div className="p-2 bg-black/20 rounded-xl border border-white/10 flex items-center gap-2.5">
                                                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-blue-300" />
                                                    <a
                                                        href={fileHref}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="text-xs underline text-blue-200 font-medium hover:text-white truncate max-w-[200px]"
                                                    >
                                                        {msg.file_name || 'Download Attachment'}
                                                    </a>
                                                    <a
                                                        href={fileDownloadHref}
                                                        className="ml-auto p-1 rounded hover:bg-white/10 text-blue-200"
                                                        title="Download file"
                                                    >
                                                        <Download className="h-3.5 w-3.5" />
                                                    </a>
                                                </div>
                                            </div>
                                        )}

                                        {showTimestamps && (
                                            <div className={`flex items-center justify-end gap-1 mt-1 ${isMe ? 'text-blue-200' : 'text-slate-500'}`}>
                                                <span className="text-[10px]">{formatTime(msg.created_at)}</span>
                                            </div>
                                        )}
                                    </div>

                                    {/* Hover action buttons */}
                                    <div className={`absolute top-1 ${isMe ? '-left-24' : '-right-24'} opacity-0 group-hover:opacity-100 transition flex gap-1`}>
                                        <button
                                            onClick={() => setShowReactionPicker((p) => (p === msg.id ? null : msg.id))}
                                            className="bg-slate-800 border border-slate-700 text-yellow-400 hover:text-yellow-300 p-1.5 rounded-lg shadow text-xs"
                                            title="React"
                                        >
                                            <Smile className="h-3.5 w-3.5" />
                                        </button>

                                        {!msg.file_url && canEdit(msg) && (
                                            <button
                                                onClick={() => { setEditingMsgId(msg.id); setEditText(msg.message_text || ''); }}
                                                className="bg-slate-900 border border-slate-700 text-blue-400 hover:text-blue-300 p-1.5 rounded-lg shadow"
                                                title="Edit message"
                                            >
                                                <Pencil className="h-3.5 w-3.5" />
                                            </button>
                                        )}

                                        {canDelete(msg) && (
                                            <button
                                                onClick={() => onDeleteMessage(msg.id)}
                                                className="bg-slate-900 border border-slate-700 text-red-400 hover:text-red-300 p-1.5 rounded-lg shadow"
                                                title="Delete message"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        )}
                                    </div>

                                    {showReactionPicker === msg.id && (
                                        <div className={`absolute z-50 bottom-full mb-1 ${isMe ? 'right-0' : 'left-0'} bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl px-3 py-2 flex gap-1.5`}>
                                            {REACTIONS.map((emoji) => (
                                                <button
                                                    key={emoji}
                                                    onClick={() => handleReact(msg.id, emoji)}
                                                    className={`text-lg hover:scale-125 transition-transform rounded-lg p-0.5 ${
                                                        msgReactions[emoji]?.includes(currentUser.id) ? 'bg-blue-600/30 ring-1 ring-blue-500' : ''
                                                    }`}
                                                >
                                                    {emoji}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {hasReactions && (
                                    <div className="flex flex-wrap gap-1 mt-1 px-1">
                                        {Object.entries(msgReactions).map(([emoji, users]) => (
                                            <button
                                                key={emoji}
                                                onClick={() => handleReact(msg.id, emoji)}
                                                className={`flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition ${
                                                    Array.isArray(users) && users.includes(currentUser.id)
                                                        ? 'bg-blue-600/20 border-blue-500/40 text-blue-300'
                                                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                                                }`}
                                            >
                                                <span>{emoji}</span>
                                                <span className="text-[10px] font-semibold">{Array.isArray(users) ? users.length : 0}</span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </React.Fragment>
                    );
                })
            )}
            <div ref={bottomRef} />
        </div>
    );
}