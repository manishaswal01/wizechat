// frontend/src/components/DeadlineBanner.jsx
import React, { useState, useEffect } from 'react';
import { Calendar, Upload, FolderKanban, CheckCircle2 } from 'lucide-react';
import { parseLocalDate } from '../utils/sanitize';

const STATUS_LABELS = {
    not_started: { label: 'Not Started', cls: 'bg-slate-700 text-slate-200' },
    in_progress: { label: 'In Progress', cls: 'bg-blue-600/20 text-blue-300 border border-blue-500/30' },
    under_review: { label: 'Under Review', cls: 'bg-purple-600/20 text-purple-300 border border-purple-500/30' },
    completed: { label: 'Completed', cls: 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30' },
    on_hold: { label: 'On Hold', cls: 'bg-amber-600/20 text-amber-300 border border-amber-500/30' },
    overdue: { label: 'Overdue', cls: 'bg-red-600/20 text-red-300 border border-red-500/40' }
};

export default function DeadlineBanner({ room, currentUser, apiBase, token, onUpdate, onOpenProject }) {
    const [showForm, setShowForm] = useState(false);
    const [newDate, setNewDate] = useState('');
    const [saving, setSaving] = useState(false);
    const [feedback, setFeedback] = useState('');

    useEffect(() => {
        if (room?.deadline) {
            setNewDate(String(room.deadline).slice(0, 10));
        } else {
            setNewDate('');
        }
        setShowForm(false);
        setFeedback('');
    }, [room?.id, room?.deadline]);

    // Show on ANY project room, sub-room, or room with a deadline (never on general-chat or DMs)
    if (!room || !room.is_group || room.name === 'general-chat') return null;
    const isProjectRoom = Boolean(room.is_project || room.parent_room_id || room.deadline);
    const canManage = currentUser.role === 'admin' || room.created_by === currentUser.id;
    if (!isProjectRoom && !canManage) return null;

    const getCountdown = () => {
        if (!room.deadline) return null;
        const deadlineEnd = parseLocalDate(room.deadline);
        if (!deadlineEnd) return null;
        const diffMs = deadlineEnd.getTime() - Date.now();
        return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    };

    const daysLeft = getCountdown();
    const effectiveStatus = room.effective_status || (daysLeft !== null && daysLeft < 0 && room.project_status !== 'completed' ? 'overdue' : (room.project_status || 'not_started'));
    const statusBadge = STATUS_LABELS[effectiveStatus] || STATUS_LABELS.not_started;

    const getColor = (days) => {
        if (effectiveStatus === 'completed') {
            return { bg: 'bg-emerald-950/30', border: 'border-emerald-500/40', text: 'text-emerald-400', bar: 'bg-emerald-500', label: 'COMPLETED' };
        }
        if (days === null) return null;
        if (days < 0) return { bg: 'bg-red-950/60', border: 'border-red-500', text: 'text-red-400', bar: 'bg-red-500', label: 'OVERDUE' };
        if (days <= 2) return { bg: 'bg-red-950/40', border: 'border-red-500/50', text: 'text-red-400', bar: 'bg-red-500', label: 'CRITICAL' };
        if (days <= 7) return { bg: 'bg-orange-950/40', border: 'border-orange-500/50', text: 'text-orange-400', bar: 'bg-orange-500', label: 'URGENT' };
        if (days <= 14) return { bg: 'bg-yellow-950/40', border: 'border-yellow-500/50', text: 'text-yellow-400', bar: 'bg-yellow-500', label: 'DUE SOON' };
        return { bg: 'bg-emerald-950/30', border: 'border-emerald-500/30', text: 'text-emerald-400', bar: 'bg-emerald-500', label: 'ON TRACK' };
    };

    const colors = getColor(daysLeft);

    const handleSetDeadline = async () => {
        if (!newDate) return;
        setSaving(true);
        setFeedback('');
        try {
            const res = await fetch(`${apiBase}/api/messages/rooms/${room.id}/deadline`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ deadline: newDate })
            });
            const data = await res.json();
            if (data.success) {
                setShowForm(false);
                setFeedback('Deadline updated.');
                onUpdate();
            } else {
                setFeedback(data.error || 'Could not update deadline.');
            }
        } catch {
            setFeedback('Network error updating deadline.');
        } finally {
            setSaving(false);
        }
    };

    const getTimeElapsedPct = () => {
        if (!room.deadline || !room.created_at) return 0;
        const start = new Date(room.created_at).getTime();
        const end = parseLocalDate(room.deadline)?.getTime();
        if (!end || end <= start) return 100;
        const pct = ((Date.now() - start) / (end - start)) * 100;
        return Math.min(100, Math.max(0, Math.round(pct)));
    };

    const progressPct = typeof room.progress === 'number' ? room.progress : 0;
    const elapsedPct = getTimeElapsedPct();

    return (
        <div className={`mx-4 mt-3 rounded-2xl border p-3 ${colors ? `${colors.bg} ${colors.border}` : 'bg-slate-900 border-slate-800'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                    <Calendar className={`h-4 w-4 ${colors ? colors.text : 'text-slate-400'}`} />
                    <span className="text-xs font-bold text-slate-200">Project Deadline</span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${statusBadge.cls}`}>
                        {statusBadge.label}
                    </span>
                    {colors && effectiveStatus !== 'completed' && (
                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${colors.text} bg-black/20`}>
                            {colors.label}
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-1.5">
                    {onOpenProject && (
                        <button
                            onClick={() => onOpenProject(room.id)}
                            className="flex items-center gap-1 text-[11px] text-blue-300 hover:text-white px-2.5 py-1 bg-blue-600/20 border border-blue-500/30 rounded-lg transition"
                        >
                            {isProjectRoom ? <Upload className="h-3 w-3" /> : <FolderKanban className="h-3 w-3" />}
                            {isProjectRoom ? 'Submissions & Progress' : 'Manage Project'}
                        </button>
                    )}
                    {canManage && (
                        <button
                            onClick={() => setShowForm((p) => !p)}
                            className="text-[11px] text-slate-300 hover:text-white px-2.5 py-1 bg-slate-800 border border-slate-700 rounded-lg transition"
                        >
                            {room.deadline ? 'Update Date' : 'Set Deadline'}
                        </button>
                    )}
                </div>
            </div>

            {showForm && canManage && (
                <div className="mt-2.5 flex flex-wrap gap-2 items-center">
                    <input
                        type="date"
                        value={newDate}
                        onChange={(e) => setNewDate(e.target.value)}
                        className="flex-1 min-w-[160px] bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-blue-500"
                    />
                    <button
                        onClick={handleSetDeadline}
                        disabled={saving || !newDate}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold disabled:opacity-50"
                    >
                        {saving ? 'Saving...' : 'Save'}
                    </button>
                    <button
                        onClick={() => setShowForm(false)}
                        className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg text-xs"
                    >
                        Cancel
                    </button>
                </div>
            )}

            {feedback && <p className="text-[11px] text-blue-300 mt-1.5">{feedback}</p>}

            {room.deadline ? (
                <>
                    <div className="mt-2 flex items-center justify-between text-xs">
                        <span className={`font-bold flex items-center gap-1 ${colors?.text}`}>
                            {effectiveStatus === 'completed' ? (
                                <>
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Project Completed
                                </>
                            ) : daysLeft < 0 ? (
                                `${Math.abs(daysLeft)} day(s) overdue`
                            ) : daysLeft === 0 ? (
                                'Due Today!'
                            ) : (
                                `${daysLeft} day(s) remaining`
                            )}
                        </span>
                        <span className="text-[11px] text-slate-400">
                            Due: {parseLocalDate(room.deadline)?.toLocaleDateString('en-IN', {
                                day: '2-digit', month: 'short', year: 'numeric'
                            })} · Progress: {progressPct}%
                        </span>
                    </div>

                    <div className="mt-2 bg-black/30 rounded-full h-2 overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all ${colors?.bar || 'bg-blue-500'}`}
                            style={{ width: `${Math.max(progressPct, 4)}%` }}
                        />
                    </div>
                    <div className="flex justify-between mt-1 text-[10px] text-slate-500">
                        <span>Work Progress: {progressPct}%</span>
                        <span>Timeline Elapsed: {elapsedPct}%</span>
                    </div>
                </>
            ) : (
                <p className="text-xs text-slate-500 mt-1.5">
                    No deadline set yet. {canManage ? 'Click "Set Deadline" to schedule a submission date.' : ''}
                </p>
            )}
        </div>
    );
}