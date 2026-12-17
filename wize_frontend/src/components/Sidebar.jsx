// frontend/src/components/Sidebar.jsx
import React from 'react';
import { LogOut, Hash, Plus, User, Layers, FolderKanban, Settings } from 'lucide-react';

const formatLastSeen = (status, lastSeen) => {
    if (status === 'online') return null;
    if (status === 'hidden') return 'Status hidden';
    if (!lastSeen) return null;

    const date = new Date(lastSeen);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return 'Last seen: just now';
    if (diffMins < 60) return `Last seen: ${diffMins}m ago`;
    if (diffHours < 24) return `Last seen: ${diffHours}h ago`;
    if (diffDays === 1) return 'Last seen: yesterday';
    return `Last seen: ${date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`;
};

export default function Sidebar({
    user,
    rooms,
    activeRoom,
    activeView,
    setActiveRoom,
    setActiveView,
    onLogout,
    allUsers,
    startPrivateChat,
    setShowRoomModal,
    overdueCount = 0
}) {
    const primaryChannels = rooms.filter((r) => r.is_group && !r.parent_room_id);
    const subRooms = rooms.filter((r) => r.is_group && r.parent_room_id);

    const openRoom = (roomId) => {
        setActiveRoom(roomId);
        setActiveView('chat');
    };

    return (
        <div className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col justify-between h-full shrink-0">
            <div className="overflow-y-auto flex-1">
                {/* Header */}
                <div className="p-4 border-b border-slate-800 flex items-center justify-between sticky top-0 bg-slate-900 z-10">
                    <span className="font-extrabold tracking-wide text-blue-400 text-md truncate">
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

                {/* Primary Workspace Navigation: Projects & Deadlines */}
                <div className="px-4 pt-3 pb-1 space-y-1">
                    <button
                        onClick={() => setActiveView('projects')}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition ${
                            activeView === 'projects'
                                ? 'bg-blue-600 text-white shadow-md'
                                : 'text-slate-300 hover:bg-slate-800/60'
                        }`}
                    >
                        <span className="flex items-center gap-2">
                            <FolderKanban className="h-4 w-4 shrink-0" />
                            <span>Projects & Deadlines</span>
                        </span>
                        {overdueCount > 0 && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-600 text-white">
                                {overdueCount}
                            </span>
                        )}
                    </button>
                </div>

                {/* Group Channels */}
                <div className="p-4">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2">
                        Group Channels
                    </p>

                    <div className="space-y-2">
                        {primaryChannels.map((room) => {
                            const children = subRooms.filter(
                                (sub) => Number(sub.parent_room_id) === Number(room.id)
                            );

                            return (
                                <div key={room.id} className="space-y-1">
                                    <button
                                        onClick={() => openRoom(room.id)}
                                        className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-sm transition ${
                                            activeView === 'chat' && activeRoom === room.id
                                                ? 'bg-blue-600 font-medium text-white shadow-md'
                                                : 'text-slate-400 hover:bg-slate-800/60'
                                        }`}
                                    >
                                        <Hash className="h-3.5 w-3.5 opacity-60 shrink-0" />
                                        <span className="truncate flex-1 text-left">{room.name}</span>
                                        {room.is_overdue && (
                                            <span className="h-2 w-2 rounded-full bg-red-500 shrink-0" title="Overdue" />
                                        )}
                                    </button>

                                    {children.length > 0 && (
                                        <div className="pl-4 border-l border-slate-800 space-y-1 ml-4">
                                            {children.map((sub) => (
                                                <button
                                                    key={sub.id}
                                                    onClick={() => openRoom(sub.id)}
                                                    className={`w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs transition ${
                                                        activeView === 'chat' && activeRoom === sub.id
                                                            ? 'bg-indigo-600 text-white font-medium shadow-sm'
                                                            : 'text-slate-500 hover:bg-slate-800/40 hover:text-slate-300'
                                                    }`}
                                                >
                                                    <Layers className="h-3 w-3 opacity-40 shrink-0" />
                                                    <span className="truncate flex-1 text-left">{sub.name}</span>
                                                    {sub.is_overdue && (
                                                        <span className="h-1.5 w-1.5 rounded-full bg-red-500 shrink-0" title="Overdue" />
                                                    )}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Direct Messages */}
                <div className="p-4 border-t border-slate-800/40">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2">
                        Direct Messages (1-on-1)
                    </p>

                    <div className="space-y-1">
                        {allUsers.map((u) => {
                            const dmName1 = `dm-${user.id}-${u.id}`;
                            const dmName2 = `dm-${u.id}-${user.id}`;
                            const associatedRoom = rooms.find(
                                (r) => r.name === dmName1 || r.name === dmName2
                            );
                            const isSelected = activeView === 'chat' && associatedRoom && activeRoom === associatedRoom.id;
                            const lastSeenLabel = formatLastSeen(u.status, u.last_seen);

                            return (
                                <button
                                    key={u.id}
                                    onClick={() => {
                                        if (u.is_active !== false) {
                                            setActiveView('chat');
                                            startPrivateChat(u);
                                        }
                                    }}
                                    disabled={u.is_active === false}
                                    className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-sm transition ${
                                        u.is_active === false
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
                                        ) : lastSeenLabel ? (
                                            <span className="text-[10px] text-slate-500 truncate">{lastSeenLabel}</span>
                                        ) : null}
                                    </div>

                                    <div
                                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                            u.is_active === false
                                                ? 'bg-red-500'
                                                : u.status === 'online'
                                                    ? 'bg-emerald-400'
                                                    : 'bg-slate-600'
                                        }`}
                                    />
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>

            {/* Bottom user bar with Settings & Logout */}
            <div className="p-3 bg-slate-950/40 border-t border-slate-800 flex items-center justify-between gap-2 sticky bottom-0">
                <div className="flex flex-col truncate pr-1">
                    <span className="text-sm font-semibold truncate text-slate-200">{user.username}</span>
                    <span className="text-[11px] text-slate-500 font-mono uppercase">{user.role || 'employee'}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        onClick={() => setActiveView(activeView === 'settings' ? 'chat' : 'settings')}
                        className={`p-2 rounded-xl transition ${
                            activeView === 'settings'
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-400 hover:text-white hover:bg-slate-800'
                        }`}
                        title="Settings"
                    >
                        <Settings className="h-4 w-4" />
                    </button>
                    <button
                        onClick={onLogout}
                        className="p-2 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition"
                        title="Logout"
                    >
                        <LogOut className="h-4 w-4" />
                    </button>
                </div>
            </div>
        </div>
    );
}