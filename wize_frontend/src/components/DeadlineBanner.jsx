import React, { useState } from 'react';
import { Calendar, Clock } from 'lucide-react';

export default function DeadlineBanner({ room, currentUser, apiBase, token, onUpdate }) {
    const [showForm, setShowForm] = useState(false);
    const [newDate, setNewDate] = useState('');

    // Sirf sub-rooms mein dikhao
    if (!room || !room.parent_room_id) return null;

    const canManage = currentUser.role === 'admin' || room.created_by === currentUser.id;

    const getCountdown = () => {
        if (!room.deadline) return null;
        const now = new Date();
        const deadline = new Date(room.deadline);
        deadline.setHours(23, 59, 59); // din ke end tak
        const diffMs = deadline - now;
        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
        return diffDays;
    };

    const daysLeft = getCountdown();

    // Color logic
    const getColor = (days) => {
        if (days === null) return null;
        if (days < 0)  return { bg: 'bg-red-950', border: 'border-red-500', text: 'text-red-400', bar: 'bg-red-500', label: 'OVERDUE' };
        if (days <= 2) return { bg: 'bg-red-950/50', border: 'border-red-500/50', text: 'text-red-400', bar: 'bg-red-500', label: 'CRITICAL' };
        if (days <= 7) return { bg: 'bg-orange-950/50', border: 'border-orange-500/50', text: 'text-orange-400', bar: 'bg-orange-500', label: 'URGENT' };
        if (days <= 14) return { bg: 'bg-yellow-950/50', border: 'border-yellow-500/50', text: 'text-yellow-400', bar: 'bg-yellow-500', label: 'DUE SOON' };
        return { bg: 'bg-emerald-950/30', border: 'border-emerald-500/30', text: 'text-emerald-400', bar: 'bg-emerald-500', label: 'ON TRACK' };
    };

    const colors = getColor(daysLeft);

    const handleSetDeadline = async () => {
        if (!newDate) return;
        const res = await fetch(`${apiBase}/api/messages/rooms/${room.id}/deadline`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ deadline: newDate })
        });
        const data = await res.json();
        if (data.success) { setShowForm(false); onUpdate(); }
        else alert(data.error);
    };

    // Calculate percentage
    const getPercentage = () => {
        if (!room.deadline || !room.created_at) return 0;
        const start = new Date(room.created_at);
        const end = new Date(room.deadline);
        const now = new Date();
        const total = end - start;
        const elapsed = now - start;
        const pct = Math.min(100, Math.max(0, (elapsed / total) * 100));
        return Math.round(pct);
    };

    const pct = getPercentage();

    return (
        <div className={`mx-4 mt-3 rounded-2xl border p-3 ${colors ? colors.bg + ' ' + colors.border : 'bg-slate-900 border-slate-800'}`}>
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Calendar className={`h-4 w-4 ${colors ? colors.text : 'text-slate-400'}`} />
                    <span className="text-xs font-bold text-slate-300">
                        Project Deadline
                    </span>
                    {colors && (
                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${colors.text} bg-black/20`}>
                            {colors.label}
                        </span>
                    )}
                </div>

                {canManage && (
                    <button onClick={() => setShowForm(p => !p)}
                        className="text-[10px] text-slate-500 hover:text-slate-300 px-2 py-1 bg-slate-800 rounded-lg">
                        {room.deadline ? 'Extend' : 'Set Date'}
                    </button>
                )}
            </div>

            {/* Date set form */}
            {showForm && canManage && (
                <div className="mt-2 flex gap-2">
                    <input type="date" value={newDate}
                        onChange={e => setNewDate(e.target.value)}
                        min={new Date().toISOString().split('T')[0]}
                        className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white outline-none"/>
                    <button onClick={handleSetDeadline}
                        className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold">
                        Save
                    </button>
                    <button onClick={() => setShowForm(false)}
                        className="px-3 py-1.5 bg-slate-800 text-slate-400 rounded-lg text-xs">
                        Cancel
                    </button>
                </div>
            )}

            {room.deadline ? (
                <>
                    <div className="mt-2 flex items-center justify-between">
                        <span className={`text-sm font-bold ${colors?.text}`}>
                            {daysLeft < 0
                                ? `${Math.abs(daysLeft)} days overdue`
                                : daysLeft === 0
                                ? 'Due Today!'
                                : `${daysLeft} days remaining`}
                        </span>
                        <span className="text-[11px] text-slate-500">
                            {new Date(room.deadline).toLocaleDateString('en-IN', {
                                day: '2-digit', month: 'short', year: 'numeric'
                            })}
                        </span>
                    </div>

                    {/* Progress bar */}
                    <div className="mt-2 bg-black/30 rounded-full h-2 overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all ${colors?.bar}`}
                            style={{ width: `${pct}%` }}
                        />
                    </div>
                    <div className="flex justify-between mt-1">
                        <span className="text-[10px] text-slate-600">Started</span>
                        <span className={`text-[10px] font-bold ${colors?.text}`}>{pct}% elapsed</span>
                        <span className="text-[10px] text-slate-600">Deadline</span>
                    </div>
                </>
            ) : (
                <p className="text-xs text-slate-600 mt-1">No deadline set yet.</p>
            )}
        </div>
    );
}