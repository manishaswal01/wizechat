// frontend/src/components/Dashboard.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import { UserPlus, ShieldCheck, Bell, Check } from 'lucide-react';
import Sidebar from './Sidebar';
import ChatBox from './ChatBox';
import InputBar from './InputBar';
import MediaDrawer from './MediaDrawer';
import AddEmployeeForm from './AddEmployeeForm';
import NotificationManager from './NotificationManager';
import DeadlineBanner from './DeadlineBanner';
import ProjectsView from './ProjectsView';
import SettingsView from './SettingsView';
import { applyThemePreference } from '../utils/sanitize';

export default function Dashboard({ user, token: propToken, onLogout, onUserUpdated }) {
    const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';
    const token = propToken || localStorage.getItem('wizechat_token');

    // Core navigation & state
    const [activeView, setActiveView] = useState('chat'); // 'chat' | 'projects' | 'settings' | 'admin'
    const [selectedProjectId, setSelectedProjectId] = useState(null);
    const [rooms, setRooms] = useState([]);
    const [allUsers, setAllUsers] = useState([]);
    const [activeRoom, setActiveRoom] = useState(1);
    const [messages, setMessages] = useState([]);
    const [typedMessage, setTypedMessage] = useState('');
    const [selectedFile, setSelectedFile] = useState(null);
    const [socket, setSocket] = useState(null);
    const [preferences, setPreferences] = useState({});
    const [notifications, setNotifications] = useState([]);
    const [showNotifDropdown, setShowNotifDropdown] = useState(false);

    // Modals & UI toggles
    const [showRoomModal, setShowRoomModal] = useState(false);
    const [showMemberModal, setShowMemberModal] = useState(false);
    const [showMediaDrawer, setShowMediaDrawer] = useState(false);
    const [showRoomManageModal, setShowRoomManageModal] = useState(false);
    const [isDragActive, setIsDragActive] = useState(false);

    // Room create / manage form
    const [newRoomName, setNewRoomName] = useState('');
    const [parentRoomId, setParentRoomId] = useState('');
    const [newRoomIsProject, setNewRoomIsProject] = useState(false);
    const [newRoomDeadline, setNewRoomDeadline] = useState('');
    const [selectedMemberId, setSelectedMemberId] = useState('');
    const [roomMembers, setRoomMembers] = useState([]);
    const [editRoomName, setEditRoomName] = useState('');

    // Admin edit employee modal
    const [editingEmployee, setEditingEmployee] = useState(null);

    // Load user preferences & notifications on startup
    const loadPreferencesAndNotifications = useCallback(async () => {
        if (!token) return;
        try {
            const [sRes, nRes] = await Promise.all([
                fetch(`${API_BASE}/api/settings/me`, { headers: { Authorization: `Bearer ${token}` } }),
                fetch(`${API_BASE}/api/settings/notifications`, { headers: { Authorization: `Bearer ${token}` } })
            ]);
            const sData = await sRes.json();
            if (sData.success && sData.preferences) {
                setPreferences(sData.preferences);
                applyThemePreference(sData.preferences.theme);
            }
            const nData = await nRes.json();
            if (nData.success) setNotifications(nData.notifications || []);
        } catch (err) {
            console.error(err);
        }
    }, [API_BASE, token]);

    // Sync rooms, users, and current room messages
    const syncDatabaseLayer = useCallback(async () => {
        if (!token) return;
        try {
            const [rRes, uRes] = await Promise.all([
                fetch(`${API_BASE}/api/messages/rooms/my-rooms`, { headers: { Authorization: `Bearer ${token}` } }),
                fetch(`${API_BASE}/api/messages/users/all`, { headers: { Authorization: `Bearer ${token}` } })
            ]);

            if (rRes.status === 401 || rRes.status === 403) {
                onLogout();
                return;
            }

            const rData = await rRes.json();
            if (rData.success) {
                const fetchedRooms = rData.rooms || [];
                setRooms(fetchedRooms);
                if (fetchedRooms.length > 0 && !fetchedRooms.some((r) => r.id === activeRoom)) {
                    const general = fetchedRooms.find((r) => r.name === 'general-chat') || fetchedRooms[0];
                    setActiveRoom(general.id);
                }
            }

            const uData = await uRes.json();
            if (uData.success) setAllUsers(uData.users || []);

            if (activeRoom) {
                const mRes = await fetch(`${API_BASE}/api/messages/rooms/${activeRoom}/messages`, {
                    headers: { Authorization: `Bearer ${token}` }
                });
                const mData = await mRes.json();
                if (mData.success) setMessages(mData.messages || []);
            }
        } catch (err) {
            console.error(err);
        }
    }, [activeRoom, API_BASE, token, onLogout]);

    // Authenticated Socket.IO connection
    useEffect(() => {
        if (!token) return;
        const s = io(API_BASE, { auth: { token } });
        setSocket(s);

        s.on('connect', () => {
            if (activeRoom) s.emit('join_room', activeRoom);
        });

        s.on('receive_message', (msg) => {
            if (Number(msg.room_id) === Number(activeRoom)) {
                setMessages((p) => (p.some((m) => m.id === msg.id) ? p : [...p, msg]));
            }
        });

        s.on('message_deleted', (d) => {
            if (Number(d.room_id) === Number(activeRoom)) {
                setMessages((p) => p.filter((m) => m.id !== d.id));
            }
        });

        s.on('message_edited_live', (updatedMsg) => {
            if (Number(updatedMsg.room_id) === Number(activeRoom)) {
                setMessages((p) => p.map((m) => (m.id === updatedMsg.id ? { ...m, ...updatedMsg } : m)));
            }
        });

        s.on('message_reacted', (payload) => {
            if (Number(payload.room_id) === Number(activeRoom)) {
                setMessages((p) => p.map((m) => (m.id === payload.id ? { ...m, reactions: payload.reactions } : m)));
            }
        });

        s.on('new_room_created', () => syncDatabaseLayer());
        s.on('room_updated', () => syncDatabaseLayer());
        s.on('member_removed', () => syncDatabaseLayer());
        s.on('room_deleted', (d) => {
            if (Number(d.id) === Number(activeRoom)) setActiveRoom(1);
            syncDatabaseLayer();
        });

        s.on('force_logout', (data) => {
            if (Number(data.userId) === Number(user.id)) {
                alert(data.reason || 'Your session has been terminated.');
                onLogout();
            }
        });

        return () => {
            if (activeRoom) s.emit('leave_room', activeRoom);
            s.disconnect();
        };
    }, [activeRoom, API_BASE, token, user.id, onLogout, syncDatabaseLayer]);

    useEffect(() => {
        syncDatabaseLayer();
    }, [syncDatabaseLayer]);

    useEffect(() => {
        loadPreferencesAndNotifications();
    }, [loadPreferencesAndNotifications]);

    useEffect(() => {
        const handler = (e) => {
            if (e.detail?.room_id) {
                setActiveRoom(Number(e.detail.room_id));
                setActiveView('chat');
            }
        };
        window.addEventListener('openChatFromNotification', handler);
        return () => window.removeEventListener('openChatFromNotification', handler);
    }, []);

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

    const handleDragOver = (e) => { e.preventDefault(); setIsDragActive(true); };
    const handleDragLeave = () => setIsDragActive(false);
    const handleDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragActive(false);
        const files = e.dataTransfer.files;
        if (files?.length > 0) setSelectedFile(files[0]);
    };

    const canManageRoom = (room) => {
        if (!room) return false;
        if (user.role === 'admin') return true;
        return room.created_by === user.id;
    };

    const fetchRoomMembers = async (roomId) => {
        const res = await fetch(`${API_BASE}/api/messages/rooms/${roomId}/members`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (data.success) setRoomMembers(data.members);
    };

    const handleDeleteRoom = async (roomId) => {
        if (!window.confirm('Archive this room? Its history will be preserved safely in the database.')) return;
        const res = await fetch(`${API_BASE}/api/messages/rooms/delete/${roomId}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (data.success) { setActiveRoom(1); syncDatabaseLayer(); }
        else alert(data.error);
    };

    const handleRenameRoom = async () => {
        const res = await fetch(`${API_BASE}/api/messages/rooms/edit/${activeRoom}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ name: editRoomName })
        });
        const data = await res.json();
        if (data.success) { setShowRoomManageModal(false); syncDatabaseLayer(); }
        else alert(data.error);
    };

    const handleRemoveMember = async (userId) => {
        if (!window.confirm('Remove this member from room?')) return;
        const res = await fetch(`${API_BASE}/api/messages/rooms/${activeRoom}/member/${userId}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (data.success) {
            await fetchRoomMembers(activeRoom);
            syncDatabaseLayer();
        } else {
            alert(data.error || 'Could not remove member.');
        }
    };

    const handleCreateRoomSubmit = async (e) => {
        e.preventDefault();
        const res = await fetch(`${API_BASE}/api/messages/rooms/create`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
                name: newRoomName.trim().toLowerCase().replace(/\s+/g, '-'),
                parent_room_id: parentRoomId || null,
                is_project: newRoomIsProject || Boolean(parentRoomId) || Boolean(newRoomDeadline),
                deadline: newRoomDeadline || null
            })
        });
        const data = await res.json();
        if (data.success) {
            setNewRoomName('');
            setParentRoomId('');
            setNewRoomIsProject(false);
            setNewRoomDeadline('');
            setShowRoomModal(false);
            syncDatabaseLayer();
        } else {
            alert(data.error || 'Failed to create room.');
        }
    };

    const handleAddMemberSubmit = async (e) => {
        e.preventDefault();
        const res = await fetch(`${API_BASE}/api/messages/rooms/add-member`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ room_id: activeRoom, user_id: selectedMemberId })
        });
        const data = await res.json();
        if (data.success) {
            setSelectedMemberId('');
            setShowMemberModal(false);
            syncDatabaseLayer();
        } else {
            alert(data.error || 'Could not add employee.');
        }
    };

    const handleSendMessage = async (e, htmlContent = null) => {
        e.preventDefault();

        if (selectedFile) {
            const fd = new FormData();
            fd.append('chatAttachment', selectedFile);
            fd.append('room_id', activeRoom);
            const res = await fetch(`${API_BASE}/api/upload/file`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                body: fd
            });
            const data = await res.json();
            if (data.success) setSelectedFile(null);
            else alert(data.error || 'File upload failed.');
            return;
        }

        const contentToSend = (htmlContent || typedMessage || '').replace(/&nbsp;/g, ' ').trim();
        if (!contentToSend) return;

        const res = await fetch(`${API_BASE}/api/messages/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ room_id: activeRoom, message_text: contentToSend })
        });
        const data = await res.json();
        if (!data.success) alert(data.error || 'Failed to send message.');
        setTypedMessage('');
    };

    const handleDeleteMessage = async (msgId) => {
        const res = await fetch(`${API_BASE}/api/messages/delete/${msgId}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (!data.success) alert(data.error || 'Cannot delete this message.');
    };

    const handleEditMessage = async (msgId, newText) => {
        const res = await fetch(`${API_BASE}/api/messages/edit/${msgId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ message_text: newText })
        });
        const data = await res.json();
        if (!data.success) alert(data.error || 'Cannot edit this message.');
    };

    const handleReactMessage = async (msgId, emoji) => {
        const res = await fetch(`${API_BASE}/api/messages/react/${msgId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ emoji })
        });
        const data = await res.json();
        if (data.success && data.data) {
            setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, reactions: data.data.reactions } : m)));
        }
    };

    // Admin actions
    const handleDisableUser = async (userId) => {
        if (!window.confirm('Disable this user? They will be logged out immediately.')) return;
        const res = await fetch(`${API_BASE}/api/messages/admin/disable-user`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ userId })
        });
        const data = await res.json();
        if (data.success) syncDatabaseLayer();
        else alert(data.error);
    };

    const handleEnableUser = async (userId) => {
        const res = await fetch(`${API_BASE}/api/messages/admin/enable-user`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ userId })
        });
        const data = await res.json();
        if (data.success) syncDatabaseLayer();
        else alert(data.error);
    };

    const handleApproveUser = async (userId) => {
        const res = await fetch(`${API_BASE}/api/messages/admin/approve-user`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ userId })
        });
        const data = await res.json();
        if (data.success) syncDatabaseLayer();
        else alert(data.error);
    };

    const handleSaveEditedEmployee = async (e) => {
        e.preventDefault();
        if (!editingEmployee) return;
        const res = await fetch(`${API_BASE}/api/messages/admin/users/${editingEmployee.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify(editingEmployee)
        });
        const data = await res.json();
        if (data.success) {
            setEditingEmployee(null);
            syncDatabaseLayer();
        } else {
            alert(data.error || 'Failed to update employee.');
        }
    };

    const handleApproveReset = async (id) => {
        await fetch(`${API_BASE}/api/messages/admin/approve-reset`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ userId: id })
        });
        syncDatabaseLayer();
    };

    const handleRejectReset = async (id) => {
        await fetch(`${API_BASE}/api/messages/admin/reject-reset`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ userId: id })
        });
        syncDatabaseLayer();
    };

    const handleMarkAllRead = async () => {
        await fetch(`${API_BASE}/api/settings/notifications/read`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({})
        });
        setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    };

    const openLocalNetworkPath = (pathString) => {
        navigator.clipboard?.writeText(pathString);
    };

    const startPrivateChat = async (u) => {
        const res = await fetch(`${API_BASE}/api/messages/rooms/private`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ targetUserId: u.id })
        });
        const data = await res.json();
        if (data.success) {
            setActiveRoom(data.data.id);
            setActiveView('chat');
            syncDatabaseLayer();
        } else {
            alert(data.error || 'Cannot start DM with this user.');
        }
    };

    const activeRoomObj = rooms.find((r) => r.id === activeRoom);
    const unreadNotifCount = notifications.filter((n) => !n.is_read).length;
    const overdueCount = rooms.filter((r) => r.is_overdue).length;

    return (
        <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`flex h-screen w-screen bg-slate-950 font-sans text-slate-100 overflow-hidden relative ${
                isDragActive ? 'ring-4 ring-blue-500/50 ring-inset' : ''
            }`}
        >
            {isDragActive && (
                <div className="absolute inset-0 bg-blue-600/10 backdrop-blur-xs z-50 flex items-center justify-center pointer-events-none">
                    <p className="text-xl font-bold bg-slate-900 border border-blue-500/40 p-6 rounded-2xl shadow-2xl">
                        Drop file to upload to WizeChat...
                    </p>
                </div>
            )}

            <NotificationManager
                socket={socket}
                currentUser={user}
                rooms={rooms}
                activeRoom={activeRoom}
                preferences={preferences}
                onNewNotification={(n) => setNotifications((prev) => [n, ...prev])}
            />

            <Sidebar
                user={user}
                rooms={rooms}
                activeRoom={activeRoom}
                activeView={activeView}
                setActiveRoom={setActiveRoom}
                setActiveView={setActiveView}
                onLogout={onLogout}
                allUsers={allUsers}
                startPrivateChat={startPrivateChat}
                setShowRoomModal={setShowRoomModal}
                overdueCount={overdueCount}
            />

            <div className="flex-1 flex flex-col bg-slate-950 min-w-0">
                {/* Top Header */}
                <div className="h-14 border-b border-slate-800/60 bg-slate-900/40 px-6 flex items-center justify-between shrink-0 relative">
                    <span className="font-bold text-slate-200 truncate">
                        {activeView === 'projects' && '📁 Projects & Submission Deadlines'}
                        {activeView === 'settings' && '⚙️ Workspace & Account Settings'}
                        {activeView === 'admin' && '🛡️ Administrator Control Panel'}
                        {activeView === 'chat' && (
                            activeRoomObj?.name === 'general-chat'
                                ? '🌐 Global Corporate Channel'
                                : activeRoomObj?.is_group
                                    ? `📁 Channel: #${activeRoomObj?.name}`
                                    : `💬 Direct Message`
                        )}
                    </span>

                    <div className="flex items-center gap-2 shrink-0">
                        {/* Notifications Bell */}
                        <div className="relative">
                            <button
                                onClick={() => setShowNotifDropdown((p) => !p)}
                                className="relative flex items-center gap-1 text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-300 px-2.5 py-1.5 rounded-xl transition"
                                title="Notifications"
                            >
                                <Bell className="h-3.5 w-3.5" />
                                {unreadNotifCount > 0 && (
                                    <span className="text-[10px] font-bold bg-red-600 text-white px-1.5 rounded-full">
                                        {unreadNotifCount}
                                    </span>
                                )}
                            </button>

                            {showNotifDropdown && (
                                <div className="absolute right-0 mt-2 w-80 bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl z-50 overflow-hidden">
                                    <div className="p-3 border-b border-slate-800 flex items-center justify-between">
                                        <span className="text-xs font-bold text-slate-200">Notifications</span>
                                        {unreadNotifCount > 0 && (
                                            <button
                                                onClick={handleMarkAllRead}
                                                className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1"
                                            >
                                                <Check className="h-3 w-3" /> Mark all read
                                            </button>
                                        )}
                                    </div>
                                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/60">
                                        {notifications.length === 0 ? (
                                            <p className="p-4 text-xs text-slate-500 text-center">No notifications yet.</p>
                                        ) : (
                                            notifications.map((n) => (
                                                <button
                                                    key={n.id}
                                                    onClick={() => {
                                                        if (n.room_id) {
                                                            setActiveRoom(Number(n.room_id));
                                                            setActiveView('chat');
                                                        }
                                                        setShowNotifDropdown(false);
                                                    }}
                                                    className={`w-full text-left p-3 hover:bg-slate-800/50 transition ${
                                                        !n.is_read ? 'bg-blue-600/10' : ''
                                                    }`}
                                                >
                                                    <p className="text-xs font-semibold text-slate-200">{n.title}</p>
                                                    <p className="text-[11px] text-slate-400 mt-0.5">{n.body}</p>
                                                </button>
                                            ))
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        {activeView === 'chat' && (
                            <button
                                onClick={() => setShowMediaDrawer((p) => !p)}
                                className="flex items-center gap-1 text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-xl transition"
                            >
                                📎 Media & Links
                            </button>
                        )}

                        {user.role === 'admin' && (
                            <button
                                onClick={() => setActiveView(activeView === 'admin' ? 'chat' : 'admin')}
                                className={`flex items-center gap-1 text-xs border px-3 py-1.5 rounded-xl transition ${
                                    activeView === 'admin'
                                        ? 'bg-amber-600 text-white border-amber-500'
                                        : 'bg-amber-600/10 border-amber-500/30 hover:bg-amber-500/20 text-amber-400'
                                }`}
                            >
                                <ShieldCheck className="h-3.5 w-3.5" /> Admin
                            </button>
                        )}

                        {activeView === 'chat' && activeRoomObj?.is_group && activeRoomObj?.name !== 'general-chat' && canManageRoom(activeRoomObj) && (
                            <>
                                <button
                                    onClick={() => {
                                        setEditRoomName(activeRoomObj.name);
                                        fetchRoomMembers(activeRoom);
                                        setShowRoomManageModal(true);
                                    }}
                                    className="flex items-center gap-1 text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700 text-purple-400 px-3 py-1.5 rounded-xl transition"
                                >
                                    ⚙️ Manage Room
                                </button>
                                <button
                                    onClick={() => setShowMemberModal(true)}
                                    className="flex items-center gap-1 text-xs bg-slate-800 border border-slate-700 hover:bg-slate-700 text-blue-400 px-3 py-1.5 rounded-xl transition"
                                >
                                    <UserPlus className="h-3.5 w-3.5" /> Add Member
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {/* Main Workspace Content */}
                <div className="flex-1 overflow-hidden relative flex">
                    {activeView === 'projects' && (
                        <ProjectsView
                            currentUser={user}
                            apiBase={API_BASE}
                            token={token}
                            allUsers={allUsers}
                            rooms={rooms}
                            initialProjectId={selectedProjectId}
                            onOpenChatRoom={(roomId) => {
                                setActiveRoom(roomId);
                                setActiveView('chat');
                            }}
                            onRoomsChanged={syncDatabaseLayer}
                        />
                    )}

                    {activeView === 'settings' && (
                        <SettingsView
                            currentUser={user}
                            apiBase={API_BASE}
                            token={token}
                            onLogout={onLogout}
                            onPreferencesUpdated={setPreferences}
                            onUserUpdated={onUserUpdated}
                        />
                    )}

                    {activeView === 'admin' && user.role === 'admin' && (
                        <div className="flex-1 p-6 space-y-6 bg-slate-900/50 overflow-y-auto">
                            {/* Pending Account Approvals */}
                            {allUsers.some((u) => u.approved_by_admin === false) && (
                                <section className="space-y-2">
                                    <h2 className="text-base font-bold text-amber-400">Pending Account Approvals</h2>
                                    {allUsers.filter((u) => u.approved_by_admin === false).map((u) => (
                                        <div key={u.id} className="p-3 bg-slate-950 border border-amber-700/40 rounded-xl flex justify-between items-center">
                                            <div>
                                                <p className="text-sm font-medium text-slate-200">{u.username}</p>
                                                <p className="text-xs text-slate-500">{u.email}</p>
                                            </div>
                                            <button
                                                onClick={() => handleApproveUser(u.id)}
                                                className="bg-emerald-600 hover:bg-emerald-500 text-xs text-white px-3 py-1.5 rounded-lg"
                                            >
                                                Approve Account
                                            </button>
                                        </div>
                                    ))}
                                </section>
                            )}

                            {/* Password Reset Requests */}
                            <section className="space-y-2">
                                <h2 className="text-base font-bold text-amber-400">Password Reset Requests</h2>
                                {allUsers.filter((u) => u.reset_requested).length === 0 ? (
                                    <p className="text-xs text-slate-500">No pending password reset requests.</p>
                                ) : (
                                    allUsers.filter((u) => u.reset_requested).map((u) => (
                                        <div key={u.id} className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex justify-between items-center">
                                            <span className="text-sm font-medium">{u.username} ({u.email})</span>
                                            <div className="flex gap-2">
                                                <button onClick={() => handleApproveReset(u.id)} className="bg-emerald-600 text-xs text-white px-3 py-1 rounded-lg">
                                                    Approve
                                                </button>
                                                <button onClick={() => handleRejectReset(u.id)} className="bg-red-700 text-xs text-white px-3 py-1 rounded-lg">
                                                    Reject
                                                </button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </section>

                            {/* Employee Management */}
                            <section className="space-y-2">
                                <h2 className="text-base font-bold text-amber-400">Employee Management ({allUsers.length})</h2>
                                <div className="space-y-2">
                                    {allUsers.map((u) => (
                                        <div
                                            key={u.id}
                                            className={`p-3 border rounded-xl flex flex-wrap justify-between items-center gap-2 ${
                                                u.is_active === false ? 'bg-red-950/20 border-red-900/40' : 'bg-slate-950 border-slate-800'
                                            }`}
                                        >
                                            <div className="flex flex-col">
                                                <span className={`text-sm font-medium ${u.is_active === false ? 'text-slate-500' : 'text-slate-200'}`}>
                                                    {u.username}
                                                    <span className="ml-2 text-[10px] uppercase bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full">
                                                        {u.role}
                                                    </span>
                                                    {u.is_active === false && (
                                                        <span className="ml-2 text-[10px] bg-red-900/40 text-red-400 px-2 py-0.5 rounded-full">
                                                            DISABLED
                                                        </span>
                                                    )}
                                                </span>
                                                <span className="text-[11px] text-slate-500">
                                                    {u.email} {u.department ? `· ${u.department}` : ''}
                                                </span>
                                            </div>

                                            <div className="flex gap-2">
                                                <button
                                                    onClick={() => setEditingEmployee({ ...u })}
                                                    className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 px-3 py-1.5 rounded-lg"
                                                >
                                                    Edit
                                                </button>
                                                {u.is_active === false ? (
                                                    <button
                                                        onClick={() => handleEnableUser(u.id)}
                                                        className="bg-emerald-700 hover:bg-emerald-600 text-xs text-white px-3 py-1.5 rounded-lg"
                                                    >
                                                        Enable
                                                    </button>
                                                ) : u.role !== 'admin' ? (
                                                    <button
                                                        onClick={() => handleDisableUser(u.id)}
                                                        className="bg-red-900/40 hover:bg-red-800/60 border border-red-700/40 text-xs text-red-400 px-3 py-1.5 rounded-lg"
                                                    >
                                                        Disable
                                                    </button>
                                                ) : null}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </section>

                            {/* Add New Employee */}
                            <section className="space-y-2 max-w-md">
                                <h2 className="text-base font-bold text-amber-400">Add New Employee</h2>
                                <AddEmployeeForm apiBase={API_BASE} token={token} onSuccess={syncDatabaseLayer} />
                            </section>
                        </div>
                    )}

                    {activeView === 'chat' && (
                        <>
                            <div className="flex-1 flex flex-col min-w-0">
                                <DeadlineBanner
                                    room={activeRoomObj}
                                    currentUser={user}
                                    apiBase={API_BASE}
                                    token={token}
                                    onUpdate={syncDatabaseLayer}
                                    onOpenProject={(projId) => {
                                        setSelectedProjectId(projId);
                                        setActiveView('projects');
                                    }}
                                />

                                <ChatBox
                                    messages={messages}
                                    currentUser={user}
                                    apiBase={API_BASE}
                                    token={token}
                                    preferences={preferences}
                                    onNetworkPathClick={openLocalNetworkPath}
                                    onDeleteMessage={handleDeleteMessage}
                                    onEditMessage={handleEditMessage}
                                    onReactMessage={handleReactMessage}
                                />

                                <InputBar
                                    typedMessage={typedMessage}
                                    setTypedMessage={setTypedMessage}
                                    selectedFile={selectedFile}
                                    setSelectedFile={setSelectedFile}
                                    preferences={preferences}
                                    onSubmit={handleSendMessage}
                                />
                            </div>

                            {showMediaDrawer && (
                                <MediaDrawer
                                    messages={messages}
                                    apiBase={API_BASE}
                                    token={token}
                                    onClose={() => setShowMediaDrawer(false)}
                                />
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* MODAL: Create Channel / Project */}
            {showRoomModal && (
                <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
                    <form
                        onSubmit={handleCreateRoomSubmit}
                        className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-sm space-y-4 shadow-2xl"
                    >
                        <h3 className="text-sm font-bold text-slate-100">Create Channel / Project Room</h3>
                        <input
                            type="text"
                            required
                            value={newRoomName}
                            onChange={(e) => setNewRoomName(e.target.value)}
                            placeholder="e.g. module-alpha-tasks"
                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                        />
                        <select
                            value={parentRoomId}
                            onChange={(e) => setParentRoomId(e.target.value)}
                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                        >
                            <option value="">None (Primary Channel)</option>
                            {rooms.filter((r) => r.is_group && !r.parent_room_id).map((r) => (
                                <option key={r.id} value={r.id}>Sub-room under: #{r.name}</option>
                            ))}
                        </select>
                        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={newRoomIsProject}
                                onChange={(e) => setNewRoomIsProject(e.target.checked)}
                            />
                            Track as Project with Deadlines & Submissions
                        </label>
                        {(newRoomIsProject || parentRoomId) && (
                            <input
                                type="date"
                                value={newRoomDeadline}
                                onChange={(e) => setNewRoomDeadline(e.target.value)}
                                className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white outline-none"
                            />
                        )}
                        <div className="flex justify-end gap-2 text-xs font-bold pt-2">
                            <button type="button" onClick={() => setShowRoomModal(false)} className="px-4 py-2 text-slate-400">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-xl">
                                Create
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* MODAL: Add Member */}
            {showMemberModal && (
                <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
                    <form
                        onSubmit={handleAddMemberSubmit}
                        className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-sm space-y-4 shadow-2xl"
                    >
                        <h3 className="text-sm font-bold text-slate-100">Add Team Member to Channel</h3>
                        <select
                            required
                            value={selectedMemberId}
                            onChange={(e) => setSelectedMemberId(e.target.value)}
                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                        >
                            <option value="">Select Employee...</option>
                            {allUsers.filter((u) => u.is_active !== false).map((u) => (
                                <option key={u.id} value={u.id}>{u.username}</option>
                            ))}
                        </select>
                        <div className="flex justify-end gap-2 text-xs font-bold pt-2">
                            <button type="button" onClick={() => setShowMemberModal(false)} className="px-4 py-2 text-slate-400">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-xl">
                                Add
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* MODAL: Manage Room */}
            {showRoomManageModal && (
                <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-sm space-y-4 shadow-2xl">
                        <h3 className="text-sm font-bold text-slate-100">Manage Room</h3>
                        <div>
                            <label className="text-xs text-slate-500 mb-1 block">Room Name</label>
                            <div className="flex gap-2">
                                <input
                                    value={editRoomName}
                                    onChange={(e) => setEditRoomName(e.target.value)}
                                    className="flex-1 p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                                />
                                <button onClick={handleRenameRoom} className="px-3 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold">
                                    Save
                                </button>
                            </div>
                        </div>
                        <div>
                            <label className="text-xs text-slate-500 mb-2 block">Members</label>
                            <div className="space-y-1 max-h-40 overflow-y-auto">
                                {roomMembers.map((m) => (
                                    <div key={m.id} className="flex items-center justify-between p-2 bg-slate-950 rounded-lg">
                                        <span className="text-sm text-slate-300">{m.username}</span>
                                        {m.id !== user.id && (
                                            <button
                                                onClick={() => handleRemoveMember(m.id)}
                                                className="text-xs text-red-400 hover:text-red-300 px-2 py-1 bg-red-500/10 rounded-lg"
                                            >
                                                Remove
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                        <button
                            onClick={() => { handleDeleteRoom(activeRoom); setShowRoomManageModal(false); }}
                            className="w-full py-2 bg-red-600/20 border border-red-500/30 text-red-400 rounded-xl text-xs font-bold hover:bg-red-600/30"
                        >
                            Archive This Room
                        </button>
                        <button onClick={() => setShowRoomManageModal(false)} className="w-full py-2 text-slate-500 text-xs">
                            Cancel
                        </button>
                    </div>
                </div>
            )}

            {/* MODAL: Admin Edit Employee */}
            {editingEmployee && (
                <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
                    <form
                        onSubmit={handleSaveEditedEmployee}
                        className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-sm space-y-3 shadow-2xl"
                    >
                        <h3 className="text-sm font-bold text-slate-100">Edit Employee</h3>
                        <input
                            required
                            placeholder="Username"
                            value={editingEmployee.username || ''}
                            onChange={(e) => setEditingEmployee((p) => ({ ...p, username: e.target.value }))}
                            className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                        />
                        <input
                            required
                            type="email"
                            placeholder="Email"
                            value={editingEmployee.email || ''}
                            onChange={(e) => setEditingEmployee((p) => ({ ...p, email: e.target.value }))}
                            className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                        />
                        <input
                            placeholder="Department"
                            value={editingEmployee.department || ''}
                            onChange={(e) => setEditingEmployee((p) => ({ ...p, department: e.target.value }))}
                            className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                        />
                        <select
                            value={editingEmployee.role || 'employee'}
                            onChange={(e) => setEditingEmployee((p) => ({ ...p, role: e.target.value }))}
                            className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                        >
                            <option value="employee">Employee</option>
                            <option value="admin">Admin</option>
                        </select>
                        <div className="flex justify-end gap-2 pt-2 text-xs font-bold">
                            <button type="button" onClick={() => setEditingEmployee(null)} className="px-4 py-2 text-slate-400">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-xl">
                                Save Changes
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}