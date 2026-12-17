// frontend/src/components/MediaDrawer.jsx
import React, { useMemo } from 'react';
import { X, Link, Image, Paperclip } from 'lucide-react';
import { getAuthFileUrl } from '../utils/sanitize';

export default function MediaDrawer({ messages, apiBase, token, onClose }) {
    const links = useMemo(
        () =>
            messages.filter((m) => {
                if (!m.message_text) return false;
                return /https?:\/\/[^\s<>"']+/.test(m.message_text);
            }),
        [messages]
    );

    const photos = useMemo(
        () => messages.filter((m) => m.file_url && /\.(jpg|jpeg|png|gif|webp)$/i.test(m.file_url)),
        [messages]
    );

    const files = useMemo(
        () => messages.filter((m) => m.file_url && !/\.(jpg|jpeg|png|gif|webp)$/i.test(m.file_url)),
        [messages]
    );

    const urlRegex = /https?:\/\/[^\s<>"']+/g;

    return (
        <div className="w-72 bg-slate-900 border-l border-slate-800 flex flex-col h-full shrink-0">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                <span className="font-bold text-slate-200 text-sm">Media & Links</span>
                <button onClick={onClose} className="text-slate-400 hover:text-white">
                    <X className="h-4 w-4" />
                </button>
            </div>

            <div className="overflow-y-auto flex-1 p-4 space-y-6">
                <div>
                    <p className="text-[10px] uppercase tracking-widest font-bold text-slate-500 mb-2 flex items-center gap-1">
                        <Link className="h-3 w-3" /> Links ({links.length})
                    </p>
                    {links.length === 0 ? (
                        <p className="text-xs text-slate-600">No links yet</p>
                    ) : (
                        links.map((m) => {
                            const found = m.message_text.match(urlRegex);
                            return found?.map((url, i) => (
                                <a
                                    key={`${m.id}-${i}`}
                                    href={url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="block text-xs text-blue-400 underline truncate mb-1 hover:text-blue-300"
                                >
                                    {url}
                                </a>
                            ));
                        })
                    )}
                </div>

                <div>
                    <p className="text-[10px] uppercase tracking-widest font-bold text-slate-500 mb-2 flex items-center gap-1">
                        <Image className="h-3 w-3" /> Photos ({photos.length})
                    </p>
                    {photos.length === 0 ? (
                        <p className="text-xs text-slate-600">No photos yet</p>
                    ) : (
                        <div className="grid grid-cols-3 gap-1.5">
                            {photos.map((m) => {
                                const authUrl = getAuthFileUrl(apiBase, m.file_url, token);
                                return (
                                    <a key={m.id} href={authUrl} target="_blank" rel="noreferrer">
                                        <img
                                            src={authUrl}
                                            alt={m.file_name}
                                            className="w-full h-16 object-cover rounded-lg border border-slate-700 hover:opacity-80 transition"
                                        />
                                    </a>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div>
                    <p className="text-[10px] uppercase tracking-widest font-bold text-slate-500 mb-2 flex items-center gap-1">
                        <Paperclip className="h-3 w-3" /> Files ({files.length})
                    </p>
                    {files.length === 0 ? (
                        <p className="text-xs text-slate-600">No files yet</p>
                    ) : (
                        files.map((m) => {
                            const authUrl = getAuthFileUrl(apiBase, m.file_url, token, true);
                            return (
                                <a
                                    key={m.id}
                                    href={authUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="flex items-center gap-2 text-xs text-slate-300 hover:text-blue-300 mb-1.5"
                                >
                                    <Paperclip className="h-3 w-3 shrink-0 text-slate-500" />
                                    <span className="truncate">{m.file_name}</span>
                                </a>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
}