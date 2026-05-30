import React, { useState, useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import { UserPlus, ShieldCheck } from 'lucide-react';
import Sidebar from './Sidebar';
import ChatBox from './ChatBox';
import InputBar from './InputBar';
import MediaDrawer from './MediaDrawer';
import EmojiPicker from 'emoji-picker-react';
import AddEmployeeForm from './AddEmployeeForm';
import NotificationManager from './NotificationManager';
import DeadlineBanner from './DeadlineBanner';

export default function Dashboard({ user, onLogout }) {

    // ── Core state ──────────────────────────────────────────
    const [rooms,         setRooms]         = useState([]);
    const [allUsers,      setAllUsers]      = useState([]);
    const [activeRoom,    setActiveRoom]    = useState(1);
    const [messages,      setMessages]      = useState([]);
    const [typedMessage,  setTypedMessage]  = useState('');
    const [selectedFile,  setSelectedFile]  = useState(null);
    const [socket,        setSocket]        = useState(null);

    // ── Modal / UI toggles ───────────────────────────────────
    const [showRoomModal,       setShowRoomModal]       = useState(false);
    const [showMemberModal,     setShowMemberModal]     = useState(false);
    const [showAdminPanel,      setShowAdminPanel]      = useState(false);
    const [showMediaDrawer,     setShowMediaDrawer]     = useState(false);
    const [showRoomManageModal, setShowRoomManageModal] = useState(false);
    const [isDragActive,        setIsDragActive]        = useState(false);
    const [showEmojiPicker,     setShowEmojiPicker]     = useState(false);

    // ── Room create form ─────────────────────────────────────
    const [newRoomName,      setNewRoomName]      = useState('');
    const [parentRoomId,     setParentRoomId]     = useState('');
    const [selectedMemberId, setSelectedMemberId] = useState('');

    // ── Room management ──────────────────────────────────────
    const [roomMembers,  setRoomMembers]  = useState([]);
    const [editRoomName, setEditRoomName] = useState('');

    const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';
    const token    = localStorage.getItem('wizechat_token');

    // ── Fetch all data ───────────────────────────────────────
    const syncDatabaseLayer = useCallback(async () => {
        if (!token) return;
        try {
            const rRes = await fetch(`${API_BASE}/api/messages/rooms/my-rooms`,
                { headers: { Authorization: `Bearer ${token}` } });
            const rData = await rRes.json();
            if (rData.success) setRooms(rData.rooms || []);

            const uRes = await fetch(`${API_BASE}/api/messages/users/all`,
                { headers: { Authorization: `Bearer ${token}` } });
            const uData = await uRes.json();
            if (uData.success) setAllUsers(uData.users || []);

            const mRes = await fetch(`${API_BASE}/api/messages/rooms/${activeRoom}/messages`,
                { headers: { Authorization: `Bearer ${token}` } });
            const mData = await mRes.json();
            if (mData.success) setMessages(mData.messages || []);
        } catch (err) { console.error(err); }
    }, [activeRoom, API_BASE, token]);

    // ── Socket.io ────────────────────────────────────────────
    useEffect(() => {
        const s = io(API_BASE);
        setSocket(s);

        s.emit('set_user_online', user.id);
        s.emit('join_room', activeRoom);

        s.on('receive_message', (msg) => {
            if (Number(msg.room_id) === Number(activeRoom)) {
                setMessages(p => p.some(m => m.id === msg.id) ? p : [...p, msg]);
            }
        });

        s.on('message_deleted', (d) => {
            if (Number(d.room_id) === Number(activeRoom))
                setMessages(p => p.filter(m => m.id !== d.id));
        });

        s.on('message_edited_live', (updatedMsg) => {
            if (Number(updatedMsg.room_id) === Number(activeRoom))
                setMessages(p => p.map(m => m.id === updatedMsg.id ? { ...m, ...updatedMsg } : m));
        });

        s.on('new_room_created', () => syncDatabaseLayer());

        s.on('force_logout', (data) => {
            if (Number(data.userId) === Number(user.id)) {
            alert('Your account has been disabled by admin.');
            onLogout();
            }
        });

        // Room management events
        s.on('room_deleted', (d) => {
            if (Number(d.id) === Number(activeRoom)) setActiveRoom(1);
            syncDatabaseLayer();
        });
        s.on('room_updated',   () => syncDatabaseLayer());
        s.on('member_removed', () => syncDatabaseLayer());

        return () => {
            s.emit('leave_room', activeRoom);
            s.disconnect();
        };
    }, [activeRoom, API_BASE]);

    useEffect(() => { syncDatabaseLayer(); }, [syncDatabaseLayer]);

    // ── Notification click → open chat ──────────────────────
    useEffect(() => {
        const handler = (e) => {
            if (e.detail?.room_id) setActiveRoom(Number(e.detail.room_id));
        };
        window.addEventListener('openChatFromNotification', handler);
        return () => window.removeEventListener('openChatFromNotification', handler);
    }, []);

    // ── Clipboard paste (images) ─────────────────────────────
    useEffect(() => {
        const handlePaste = (e) => {
            const items = e.clipboardData?.items;
            if (!items) return;
            for (let i = 0; i < items.length; i++) {
                if (items[i].type.startsWith('image')) {
                    setSelectedFile(items[i].getAsFile());
                }
            }
        };
        window.addEventListener('paste', handlePaste);
        return () => window.removeEventListener('paste', handlePaste);
    }, []);

    // ── Drag & drop ──────────────────────────────────────────
    const handleDragOver  = (e) => { e.preventDefault(); setIsDragActive(true); };
    const handleDragLeave = ()  => setIsDragActive(false);
    const handleDrop      = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragActive(false);
        const files = e.dataTransfer.files;
        if (files?.length > 0) setSelectedFile(files[0]);
    };

    // ── Room management helpers ──────────────────────────────
    const canManageRoom = (room) => {
    if (!room) return false;
    if (user.role === 'admin') return true;
    // created_by NULL hai (purana room) — creator ko allow karo
    // Ya jo bhi pehla member hai
    if (room.created_by === null || room.created_by === undefined) {
        // Purane rooms ke liye — admin hi manage kar sakta hai
        return false;
    }
    return room.created_by === user.id;
};

    const fetchRoomMembers = async (roomId) => {
        const res  = await fetch(`${API_BASE}/api/messages/rooms/${roomId}/members`,
            { headers: { Authorization: `Bearer ${token}` } });
        const data = await res.json();
        if (data.success) setRoomMembers(data.members);
    };

    const handleDeleteRoom = async (roomId) => {
        if (!window.confirm('Delete this room? All messages will be lost.')) return;
        const res  = await fetch(`${API_BASE}/api/messages/rooms/delete/${roomId}`, {
            method:  'DELETE',
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (data.success) { setActiveRoom(1); syncDatabaseLayer(); }
        else alert(data.error);
    };

    const handleRenameRoom = async () => {
        const res  = await fetch(`${API_BASE}/api/messages/rooms/edit/${activeRoom}`, {
            method:  'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body:    JSON.stringify({ name: editRoomName })
        });
        const data = await res.json();
        if (data.success) { setShowRoomManageModal(false); syncDatabaseLayer(); }
        else alert(data.error);
    };

    const handleRemoveMember = async (userId) => {
    if (!window.confirm('Remove this member from room?')) return;
    try {
        const res = await fetch(
            `${API_BASE}/api/messages/rooms/${activeRoom}/member/${userId}`,
            {
                method: 'DELETE',
                headers: { 
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}` 
                }
            }
        );
        const data = await res.json();
        if (data.success) {
            // Refresh room members list immediately
            await fetchRoomMembers(activeRoom);
            syncDatabaseLayer();
        } else {
            alert(data.error || 'Could not remove member.');
        }
    } catch (err) { 
        console.error(err); 
    }
};

    // ── Create room ──────────────────────────────────────────
    const handleCreateRoomSubmit = async (e) => {
        e.preventDefault();
        try {
            const res = await fetch(`${API_BASE}/api/messages/rooms/create`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body:    JSON.stringify({
                    name:           newRoomName.trim().toLowerCase().replace(/\s+/g, '-'),
                    parent_room_id: parentRoomId || null
                })
            });
            if ((await res.json()).success) {
                setNewRoomName(''); setParentRoomId(''); setShowRoomModal(false);
                syncDatabaseLayer();
            }
        } catch (err) { console.error(err); }
    };

    // ── Add member ───────────────────────────────────────────
    const handleAddMemberSubmit = async (e) => {
        e.preventDefault();
        try {
            const res  = await fetch(`${API_BASE}/api/messages/rooms/add-member`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body:    JSON.stringify({ room_id: activeRoom, user_id: selectedMemberId })
            });
            const data = await res.json();
            if (data.success) { alert('Employee added!'); setShowMemberModal(false); syncDatabaseLayer(); }
            else alert(data.error);
        } catch (err) { console.error(err); }
    };

    // ── Send message ─────────────────────────────────────────
    const handleSendMessage = async (e, htmlContent = null) => {
        e.preventDefault();

        if (selectedFile) {
            const fd = new FormData();
            fd.append('chatAttachment', selectedFile);
            fd.append('room_id', activeRoom);
            const res = await fetch(`${API_BASE}/api/upload/file`, {
                method:  'POST',
                headers: { Authorization: `Bearer ${token}` },
                body:    fd
            });
            if ((await res.json()).success) setSelectedFile(null);
            return;
        }

        const contentToSend = (htmlContent || typedMessage || '').replace(/&nbsp;/g, ' ').trim();
        if (!contentToSend) return;

        await fetch(`${API_BASE}/api/messages/send`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body:    JSON.stringify({ room_id: activeRoom, message_text: contentToSend })
        });
        setTypedMessage('');
    };

    // ── Delete / Edit message ────────────────────────────────
    const handleDeleteMessage = async (msgId) => {
        try {
            const res  = await fetch(`${API_BASE}/api/messages/delete/${msgId}`, {
                method:  'DELETE',
                headers: { Authorization: `Bearer ${token}` }
            });
            const data = await res.json();
            if (!data.success) alert(data.error || 'Cannot delete this message.');
        } catch (err) { console.error(err); }
    };

    const handleEditMessage = async (msgId, newText) => {
        try {
            const res  = await fetch(`${API_BASE}/api/messages/edit/${msgId}`, {
                method:  'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body:    JSON.stringify({ message_text: newText })
            });
            const data = await res.json();
            if (!data.success) alert(data.error || 'Cannot edit this message.');
        } catch (err) { console.error(err); }
    };
// disable user ....
    const handleDisableUser = async (userId) => {
    if (!window.confirm('Disable this user? They will be logged out immediately.')) return;
    try {
        const res  = await fetch(`${API_BASE}/api/messages/admin/disable-user`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body:    JSON.stringify({ userId })
        });
        const data = await res.json();
        if (data.success) { alert(data.message);
            socket.emit('force_logout', { userId }); 
            syncDatabaseLayer(); }
        else alert(data.error);
    } catch (err) { console.error(err); }
};

// Enable user....
const handleEnableUser = async (userId) => {
    try {
        const res  = await fetch(`${API_BASE}/api/messages/admin/enable-user`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body:    JSON.stringify({ userId })
        });
        const data = await res.json();
        if (data.success) { alert(data.message); syncDatabaseLayer(); }
        else alert(data.error);
    } catch (err) { console.error(err); }
};

    // ── Admin: approve password reset ────────────────────────
    const handleApproveReset = async (id) => {
        await fetch(`${API_BASE}/api/messages/admin/approve-reset`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body:    JSON.stringify({ userId: id })
        });
        alert('Password verified & committed.');
        syncDatabaseLayer();
    };

    // ── Network path copy ────────────────────────────────────
    const openLocalNetworkPath = (pathString) => {
        navigator.clipboard.writeText(pathString);
    };

    // ── Start private DM ─────────────────────────────────────
    const startPrivateChat = async (u) => {
        const res  = await fetch(`${API_BASE}/api/messages/rooms/private`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body:    JSON.stringify({ targetUserId: u.id })
        });
        const data = await res.json();
        if (data.success) setActiveRoom(data.data.id);
        else alert(data.error || 'Cannot start DM with this user.');
    };

    const activeRoomObj = rooms.find(r => r.id === activeRoom);

    // ── Render ───────────────────────────────────────────────
    return (
        <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`flex h-screen w-screen bg-slate-950 font-sans text-slate-100 overflow-hidden relative
                ${isDragActive ? 'ring-4 ring-blue-500/50 ring-inset' : ''}`}
        >
            {/* Drag overlay */}
            {isDragActive && (
                <div className="absolute inset-0 bg-blue-600/10 backdrop-blur-xs z-50 flex items-center justify-center pointer-events-none">
                    <p className="text-xl font-bold bg-slate-900 border border-blue-500/40 p-6 rounded-2xl shadow-2xl">
                        Drop file to upload to WizeChat...
                    </p>
                </div>
            )}

            {/* Background notification manager */}
            <NotificationManager
                socket={socket}
                currentUser={user}
                rooms={rooms}
                activeRoom={activeRoom}
            />

            {/* Sidebar */}
            <Sidebar
                user={user}
                rooms={rooms}
                activeRoom={activeRoom}
                setActiveRoom={setActiveRoom}
                onLogout={onLogout}
                allUsers={allUsers}
                startPrivateChat={startPrivateChat}
                setShowRoomModal={setShowRoomModal}
            />

            {/* Main area */}
            <div className="flex-1 flex flex-col bg-slate-950 min-w-0">

                {/* Top header bar */}
                <div className="h-14 border-b border-slate-800/60 bg-slate-900/40 px-6 flex items-center justify-between shrink-0">
                    <span className="font-bold text-slate-200 truncate">
                        {activeRoomObj?.name === 'general-chat' || activeRoomObj?.id === 1
                            ? '🌐 Global Corporate Channel'
                            : `📁 Channel: #${activeRoomObj?.name}`}
                    </span>

                    <div className="flex gap-2 shrink-0">
                        {/* Media drawer */}
                        <button
                            onClick={() => setShowMediaDrawer(p => !p)}
                            className="flex items-center gap-1 text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-xl transition">
                            📎 Media & Links
                        </button>

                        {/* Admin panel */}
                        {user.role === 'admin' && (
                            <button
                                onClick={() => setShowAdminPanel(p => !p)}
                                className="flex items-center gap-1 text-xs bg-amber-600/10 border border-amber-500/30 hover:bg-amber-500/20 text-amber-400 px-3 py-1.5 rounded-xl transition">
                                <ShieldCheck className="h-3.5 w-3.5" /> Admin
                            </button>
                        )}

                        {/* Manage room — only admin or creator of group room */}
                        {activeRoomObj?.is_group && activeRoomObj?.id !== 1 && canManageRoom(activeRoomObj) && (
                            <button
                                onClick={() => {
                                    setEditRoomName(activeRoomObj.name);
                                    fetchRoomMembers(activeRoom);
                                    setShowRoomManageModal(true);
                                }}
                                className="flex items-center gap-1 text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700 text-purple-400 px-3 py-1.5 rounded-xl transition">
                                ⚙️ Manage Room
                            </button>
                        )}

                        {/* Add employee to room — only for group rooms */}
                        {activeRoomObj?.is_group && activeRoomObj?.id !== 1 && canManageRoom(activeRoomObj) && (
                            <button
                                onClick={() => setShowMemberModal(true)}
                                className="flex items-center gap-1 text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700 text-blue-400 px-3 py-1.5 rounded-xl transition">
                                <UserPlus className="h-3.5 w-3.5" /> Add Member
                            </button>
                        )}
                    </div>
                </div>

                {/* Chat + deadline area */}
                <div className="flex-1 overflow-hidden relative flex">

                    <div className="flex-1 flex flex-col min-w-0">
                        {showAdminPanel ? (
                            /* Admin panel */
                            <div className="flex-1 p-6 space-y-4 bg-slate-900/50 overflow-y-auto">
                                <h2 className="text-lg font-bold text-amber-400">
                                    Password Reset Requests
                                </h2>
                                <div className="space-y-2">
                                    {/* USER MANAGEMENT SECTION */}
<div className="mt-8">
    <h2 className="text-lg font-bold text-amber-400 mb-3">
        👥 User Management
    </h2>
    <div className="space-y-2">
        {allUsers.map(u => (
            <div key={u.id}
                className={`p-3 border rounded-xl flex justify-between items-center
                    ${u.is_active === false
                        ? 'bg-red-950/20 border-red-900/40'
                        : 'bg-slate-950 border-slate-800'}`}>

                <div className="flex flex-col">
                    <span className={`text-sm font-medium ${u.is_active === false ? 'text-slate-500' : 'text-slate-200'}`}>
                        {u.username}
                        {u.is_active === false && (
                            <span className="ml-2 text-[10px] bg-red-900/40 text-red-400 px-2 py-0.5 rounded-full">
                                DISABLED
                            </span>
                        )}
                    </span>
                    <span className="text-[11px] text-slate-600">{u.email}</span>
                </div>

                {u.is_active === false ? (
                    <button
                        onClick={() => handleEnableUser(u.id)}
                        className="bg-emerald-700 hover:bg-emerald-600 text-xs text-white px-3 py-1.5 rounded-lg transition">
                        ✅ Enable
                    </button>
                ) : (
                    <button
                        onClick={() => handleDisableUser(u.id)}
                        className="bg-red-900/40 hover:bg-red-800/60 border border-red-700/40 text-xs text-red-400 px-3 py-1.5 rounded-lg transition">
                        🚫 Disable
                    </button>
                )}
            </div>
        ))}
    </div>
</div>
                                    {allUsers.filter(u => u.reset_requested).length === 0
                                        ? <p className="text-xs text-slate-500">No pending requests.</p>
                                        : allUsers.filter(u => u.reset_requested).map(u => (
                                            <div key={u.id}
                                                className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex justify-between items-center">
                                                <span className="text-sm font-medium">
                                                    {u.username} ({u.email})
                                                </span>
                                                <button
                                                    onClick={() => handleApproveReset(u.id)}
                                                    className="bg-emerald-600 text-xs text-white px-3 py-1 rounded-lg">
                                                    Approve
                                                </button>
                                            </div>
                                        ))
                                    }
                                </div>

                                <div className="mt-6">
                                    <h2 className="text-lg font-bold text-amber-400 mb-3">
                                        Add New Employee
                                    </h2>
                                    <AddEmployeeForm
                                        apiBase={API_BASE}
                                        token={token}
                                        onSuccess={syncDatabaseLayer}
                                    />
                                </div>
                            </div>
                        ) : (
                            <>
                                {/* Deadline banner — only sub-rooms */}
                                <DeadlineBanner
                                    room={activeRoomObj}
                                    currentUser={user}
                                    apiBase={API_BASE}
                                    token={token}
                                    onUpdate={syncDatabaseLayer}
                                />

                                {/* Messages */}
                                <ChatBox
                                    messages={messages}
                                    currentUser={user}
                                    apiBase={API_BASE}
                                    onNetworkPathClick={openLocalNetworkPath}
                                    onDeleteMessage={handleDeleteMessage}
                                    onEditMessage={handleEditMessage}
                                />
                            </>
                        )}
                    </div>

                    {/* Media drawer (side panel) */}
                    {showMediaDrawer && (
                        <MediaDrawer
                            messages={messages}
                            apiBase={API_BASE}
                            onClose={() => setShowMediaDrawer(false)}
                        />
                    )}
                </div>

                {/* Input bar */}
                <InputBar
                    typedMessage={typedMessage}
                    setTypedMessage={setTypedMessage}
                    selectedFile={selectedFile}
                    setSelectedFile={setSelectedFile}
                    onSubmit={handleSendMessage}
                />
            </div>

            {/* ── MODAL: Create Channel ── */}
            {showRoomModal && (
                <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
                    <form onSubmit={handleCreateRoomSubmit}
                        className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-sm space-y-4 shadow-2xl">
                        <h3 className="text-sm font-bold text-slate-100">
                            Create Channel / Sub-Project Room
                        </h3>
                        <input
                            type="text" required
                            value={newRoomName}
                            onChange={e => setNewRoomName(e.target.value)}
                            placeholder="e.g. module-alpha-tasks"
                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500 transition"
                        />
                        <select
                            value={parentRoomId}
                            onChange={e => setParentRoomId(e.target.value)}
                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none">
                            <option value="">None (Primary Channel)</option>
                            {rooms.filter(r => r.is_group && !r.parent_room_id).map(r => (
                                <option key={r.id} value={r.id}>Sub-room under: #{r.name}</option>
                            ))}
                        </select>
                        <div className="flex justify-end gap-2 text-xs font-bold pt-2">
                            <button type="button" onClick={() => setShowRoomModal(false)}
                                className="px-4 py-2 text-slate-400">Cancel</button>
                            <button type="submit"
                                className="px-4 py-2 bg-blue-600 text-white rounded-xl">Create</button>
                        </div>
                    </form>
                </div>
            )}

            {/* ── MODAL: Add Member ── */}
            {showMemberModal && (
                <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
                    <form onSubmit={handleAddMemberSubmit}
                        className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-sm space-y-4 shadow-2xl">
                        <h3 className="text-sm font-bold text-slate-100">
                            Add Team Member to Channel
                        </h3>
                        <select required
                            value={selectedMemberId}
                            onChange={e => setSelectedMemberId(e.target.value)}
                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none">
                            <option value="">Select Employee...</option>
                            {allUsers.map(u => (
                                <option key={u.id} value={u.id}>{u.username}</option>
                            ))}
                        </select>
                        <div className="flex justify-end gap-2 text-xs font-bold pt-2">
                            <button type="button" onClick={() => setShowMemberModal(false)}
                                className="px-4 py-2 text-slate-400">Cancel</button>
                            <button type="submit"
                                className="px-4 py-2 bg-blue-600 text-white rounded-xl">Add</button>
                        </div>
                    </form>
                </div>
            )}

            {/* ── MODAL: Manage Room ── */}
            {showRoomManageModal && (
                <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-sm space-y-4 shadow-2xl">
                        <h3 className="text-sm font-bold text-slate-100">⚙️ Manage Room</h3>

                        {/* Rename */}
                        <div>
                            <label className="text-xs text-slate-500 mb-1 block">Room Name</label>
                            <div className="flex gap-2">
                                <input
                                    value={editRoomName}
                                    onChange={e => setEditRoomName(e.target.value)}
                                    className="flex-1 p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                                />
                                <button onClick={handleRenameRoom}
                                    className="px-3 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold">
                                    Save
                                </button>
                            </div>
                        </div>

                        {/* Members list */}
                        <div>
                            <label className="text-xs text-slate-500 mb-2 block">Members</label>
                            <div className="space-y-1 max-h-40 overflow-y-auto">
                                {roomMembers.map(m => (
                                    <div key={m.id}
                                        className="flex items-center justify-between p-2 bg-slate-950 rounded-lg">
                                        <span className="text-sm text-slate-300">{m.username}</span>
                                        {m.id !== user.id && (
                                            <button onClick={() => handleRemoveMember(m.id)}
                                                className="text-xs text-red-400 hover:text-red-300 px-2 py-1 bg-red-500/10 rounded-lg">
                                                Remove
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Delete room */}
                        <button
                            onClick={() => { handleDeleteRoom(activeRoom); setShowRoomManageModal(false); }}
                            className="w-full py-2 bg-red-600/20 border border-red-500/30 text-red-400 rounded-xl text-xs font-bold hover:bg-red-600/30">
                            🗑️ Delete This Room
                        </button>

                        <button onClick={() => setShowRoomManageModal(false)}
                            className="w-full py-2 text-slate-500 text-xs">
                            Cancel
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}