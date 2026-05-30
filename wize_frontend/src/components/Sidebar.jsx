import React from 'react';
import { LogOut, Hash, Plus, User, Layers } from 'lucide-react';

const formatLastSeen = (status, lastSeen) => {
    if (status === 'online') return null;
    if (!lastSeen) return 'Last seen: unknown';

    const date = new Date(lastSeen);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1)   return 'Last seen: just now';
    if (diffMins < 60)  return `Last seen: ${diffMins}m ago`;
    if (diffHours < 24) return `Last seen: ${diffHours}h ago`;
    if (diffDays === 1) return 'Last seen: yesterday';
    return `Last seen: ${date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`;
};

export default function Sidebar({
    user,
    rooms,
    activeRoom,
    setActiveRoom,
    onLogout,
    allUsers,
    startPrivateChat,
    setShowRoomModal
}) {
    const primaryChannels = rooms.filter(r => r.is_group && !r.parent_room_id);
    const subRooms        = rooms.filter(r => r.is_group &&  r.parent_room_id);

    return (
        <div className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col justify-between h-full shrink-0">

            {/* ── Scrollable top section ── */}
            <div className="overflow-y-auto flex-1">

                {/* Header */}
                <div className="p-4 border-b border-slate-800 flex items-center justify-between sticky top-0 bg-slate-900 z-10">
                    <span className="font-extrabold tracking-wide text-blue-400 text-md">
                        WizeChat Workspace
                    </span>
                    <button
                        onClick={() => setShowRoomModal(true)}
                        className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white rounded transition"
                        title="Create new channel"
                    >
                        <Plus className="h-4 w-4" />
                    </button>
                </div>

                {/* ── Group Channels ── */}
                <div className="p-4">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2">
                        Group Channels
                    </p>

                    <div className="space-y-2">
                        {primaryChannels.map((room) => {
                            const children = subRooms.filter(
                                sub => Number(sub.parent_room_id) === Number(room.id)
                            );

                            return (
                                <div key={room.id} className="space-y-1">
                                    {/* Primary channel button */}
                                    <button
                                        onClick={() => setActiveRoom(room.id)}
                                        className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-sm transition
                                            ${activeRoom === room.id
                                                ? 'bg-blue-600 font-medium text-white shadow-md'
                                                : 'text-slate-400 hover:bg-slate-800/60'
                                            }`}
                                    >
                                        <Hash className="h-3.5 w-3.5 opacity-60 shrink-0" />
                                        <span className="truncate">{room.name}</span>
                                    </button>

                                    {/* Sub-rooms */}
                                    {children.length > 0 && (
                                        <div className="pl-4 border-l border-slate-800 space-y-1 ml-4">
                                            {children.map(sub => (
                                                <button
                                                    key={sub.id}
                                                    onClick={() => setActiveRoom(sub.id)}
                                                    className={`w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs transition
                                                        ${activeRoom === sub.id
                                                            ? 'bg-indigo-600 text-white font-medium shadow-sm'
                                                            : 'text-slate-500 hover:bg-slate-800/40 hover:text-slate-300'
                                                        }`}
                                                >
                                                    <Layers className="h-3 w-3 opacity-40 shrink-0" />
                                                    <span className="truncate">{sub.name}</span>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* ── Direct Messages ── */}
                <div className="p-4 border-t border-slate-800/40">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2">
                        Direct Messages (1-on-1)
                    </p>

                    <div className="space-y-1">
                        {allUsers.map((u) => {
                            const dmName1 = `dm-${user.id}-${u.id}`;
                            const dmName2 = `dm-${u.id}-${user.id}`;
                            const associatedRoom = rooms.find(
                                r => r.name === dmName1 || r.name === dmName2
                            );
                            const isSelected = associatedRoom && activeRoom === associatedRoom.id;

                            return (
                                <button
                                    key={u.id}
                                    onClick={() => u.is_active !== false && startPrivateChat(u)}
                                    disabled={u.is_active === false}
                                    className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-sm transition
                                    ${u.is_active === false
                                    ? 'opacity-40 cursor-not-allowed text-slate-600'
                                    : isSelected
                                    ? 'bg-indigo-600 font-medium text-white shadow-md'
                                    : 'text-slate-400 hover:bg-slate-800/60'
                                    }`}
                                >
                                    <User className="h-3.5 w-3.5 opacity-50 shrink-0" />

                                    <div className="flex flex-col items-start flex-1 min-w-0">
                                        <span className="truncate text-sm">{u.username}</span>
                                        {u.is_active === false ? (
                                        <span className="text-[10px] text-red-500">Account disabled</span>
                                            ) : u.status !== 'online' && (
                                            <span className="text-[10px] text-slate-600 truncate">
                                                {formatLastSeen(u.status, u.last_seen)}
                                            </span>
                                        )}
                                    </div>

                                    {/* Online dot */}
                                    <div className={`h-1.5 w-1.5 rounded-full
                                        ${u.is_active === false
                                        ? 'bg-red-500'
                                        : u.status === 'online'
                                        ? 'bg-emerald-400'
                                        : 'bg-slate-600'}`}
                                    />
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>

            {/* ── Bottom user bar ── */}
            <div className="p-4 bg-slate-950/40 border-t border-slate-800 flex items-center justify-between sticky bottom-0">
                <div className="flex flex-col truncate pr-2">
                    <span className="text-sm font-semibold truncate text-slate-200">
                        {user.username}
                    </span>
                    <span className="text-[11px] text-slate-500 font-mono">LAN Operator</span>
                </div>
                <button
                    onClick={onLogout}
                    className="p-2 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition"
                    title="Logout"
                >
                    <LogOut className="h-4 w-4" />
                </button>
            </div>
        </div>
    );
}