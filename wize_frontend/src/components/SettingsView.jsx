// frontend/src/components/SettingsView.jsx
import React, { useState, useEffect, useCallback } from 'react';
import {
    User, Lock, Bell, Palette, MessageSquare, Shield, Sliders,
    RotateCcw, Save, LogOut, Trash2, Upload
} from 'lucide-react';
import { applyThemePreference, getAuthFileUrl } from '../utils/sanitize';

export default function SettingsView({
    currentUser,
    apiBase,
    token,
    onLogout,
    onPreferencesUpdated,
    onUserUpdated
}) {
    const isAdmin = currentUser.role === 'admin';
    const [activeTab, setActiveTab] = useState('account');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [feedback, setFeedback] = useState({ type: '', text: '' });

    // Profile state
    const [profile, setProfile] = useState({
        username: '',
        email: '',
        full_name: '',
        department: '',
        job_title: '',
        bio: '',
        avatar_url: ''
    });
    const [origProfile, setOrigProfile] = useState(null);

    // Preferences state
    const [prefs, setPrefs] = useState({
        show_online_status: true,
        show_last_seen: true,
        profile_visibility: 'company',
        allow_direct_messages: 'everyone',
        notify_private_messages: true,
        notify_group_messages: true,
        notify_project_assignments: true,
        notify_project_updates: true,
        notify_deadline_reminders: true,
        notify_submissions: true,
        notify_security: true,
        notification_sound: true,
        theme: 'dark',
        enter_to_send: true,
        compact_mode: false,
        show_timestamps: true,
        show_grammar_suggestions: false
    });
    const [origPrefs, setOrigPrefs] = useState(null);

    // Security state
    const [sessions, setSessions] = useState([]);
    const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });

    // Admin settings state
    const [adminSettings, setAdminSettings] = useState({
        company_name: 'WizeChat Workspace',
        require_admin_approval: false,
        allow_employee_room_creation: true,
        allow_employee_project_creation: false,
        default_deadline_reminder_days: 3,
        max_file_size_mb: 25,
        session_timeout_hours: 168
    });
    const [origAdminSettings, setOrigAdminSettings] = useState(null);

    const showMsg = (type, text) => {
        setFeedback({ type, text });
        setTimeout(() => setFeedback({ type: '', text: '' }), 4500);
    };

    const loadSettings = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch(`${apiBase}/api/settings/me`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            const data = await res.json();
            if (data.success) {
                const p = {
                    username: data.profile.username || '',
                    email: data.profile.email || '',
                    full_name: data.profile.full_name || '',
                    department: data.profile.department || '',
                    job_title: data.profile.job_title || '',
                    bio: data.profile.bio || '',
                    avatar_url: data.profile.avatar_url || ''
                };
                setProfile(p);
                setOrigProfile(p);
                setPrefs(data.preferences);
                setOrigPrefs(data.preferences);
                setSessions(data.sessions || []);
            }

            if (isAdmin) {
                const aRes = await fetch(`${apiBase}/api/settings/admin`, {
                    headers: { Authorization: `Bearer ${token}` }
                });
                const aData = await aRes.json();
                if (aData.success && aData.settings) {
                    setAdminSettings((prev) => ({ ...prev, ...aData.settings }));
                    setOrigAdminSettings((prev) => ({ ...prev, ...aData.settings }));
                }
            }
        } catch (err) {
            console.error(err);
            showMsg('error', 'Failed to load settings.');
        } finally {
            setLoading(false);
        }
    }, [apiBase, token, isAdmin]);

    useEffect(() => {
        loadSettings();
    }, [loadSettings]);

    const handleSaveProfile = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            const res = await fetch(`${apiBase}/api/settings/profile`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify(profile)
            });
            const data = await res.json();
            if (data.success) {
                setOrigProfile(profile);
                if (onUserUpdated) onUserUpdated(data.profile);
                showMsg('success', 'Account profile saved.');
            } else {
                showMsg('error', data.error || 'Could not update profile.');
            }
        } catch {
            showMsg('error', 'Server error saving profile.');
        } finally {
            setSaving(false);
        }
    };

    const handleAvatarUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const fd = new FormData();
        fd.append('avatar', file);
        try {
            const res = await fetch(`${apiBase}/api/settings/avatar`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                body: fd
            });
            const data = await res.json();
            if (data.success) {
                setProfile((p) => ({ ...p, avatar_url: data.avatar_url }));
                if (onUserUpdated) onUserUpdated({ avatar_url: data.avatar_url });
                showMsg('success', 'Profile picture updated.');
            } else {
                showMsg('error', data.error || 'Avatar upload failed.');
            }
        } catch {
            showMsg('error', 'Error uploading image.');
        }
    };

    const handleSavePreferences = async () => {
        setSaving(true);
        try {
            const res = await fetch(`${apiBase}/api/settings/preferences`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify(prefs)
            });
            const data = await res.json();
            if (data.success) {
                setPrefs(data.preferences);
                setOrigPrefs(data.preferences);
                applyThemePreference(data.preferences.theme);
                if (onPreferencesUpdated) onPreferencesUpdated(data.preferences);
                showMsg('success', 'Settings saved and persisted.');
            } else {
                showMsg('error', data.error || 'Failed to save preferences.');
            }
        } catch {
            showMsg('error', 'Network error saving preferences.');
        } finally {
            setSaving(false);
        }
    };

    const handleResetPreferences = async () => {
        if (!window.confirm('Reset all personal preferences to default values?')) return;
        try {
            const res = await fetch(`${apiBase}/api/settings/reset`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` }
            });
            const data = await res.json();
            if (data.success) {
                setPrefs(data.preferences);
                setOrigPrefs(data.preferences);
                applyThemePreference(data.preferences.theme);
                if (onPreferencesUpdated) onPreferencesUpdated(data.preferences);
                showMsg('success', 'Preferences reset to defaults.');
            }
        } catch {
            showMsg('error', 'Failed to reset preferences.');
        }
    };

    const handleChangePassword = async (e) => {
        e.preventDefault();
        if (pwForm.newPassword.length < 6) {
            showMsg('error', 'New password must be at least 6 characters.');
            return;
        }
        if (pwForm.newPassword !== pwForm.confirmPassword) {
            showMsg('error', 'New password and confirmation do not match.');
            return;
        }
        setSaving(true);
        try {
            const res = await fetch(`${apiBase}/api/auth/change-password`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({
                    currentPassword: pwForm.currentPassword,
                    newPassword: pwForm.newPassword
                })
            });
            const data = await res.json();
            if (data.success) {
                setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
                if (data.token && onUserUpdated) onUserUpdated({}, data.token);
                showMsg('success', 'Password changed and older sessions signed out.');
                loadSettings();
            } else {
                showMsg('error', data.error || 'Failed to change password.');
            }
        } catch {
            showMsg('error', 'Network error changing password.');
        } finally {
            setSaving(false);
        }
    };

    const handleRevokeSession = async (sessionId) => {
        try {
            const res = await fetch(`${apiBase}/api/settings/sessions/${sessionId}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${token}` }
            });
            const data = await res.json();
            if (data.success) {
                setSessions((prev) => prev.filter((s) => s.id !== sessionId));
                showMsg('success', 'Session revoked.');
            }
        } catch {
            showMsg('error', 'Failed to revoke session.');
        }
    };

    const handleLogoutAll = async () => {
        if (!window.confirm('Log out from all active devices including this one?')) return;
        try {
            await fetch(`${apiBase}/api/auth/logout-all`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` }
            });
            onLogout();
        } catch {
            showMsg('error', 'Failed to log out from all devices.');
        }
    };

    const handleSaveAdminSettings = async () => {
        setSaving(true);
        try {
            const res = await fetch(`${apiBase}/api/settings/admin`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify(adminSettings)
            });
            const data = await res.json();
            if (data.success) {
                setAdminSettings((prev) => ({ ...prev, ...data.settings }));
                setOrigAdminSettings((prev) => ({ ...prev, ...data.settings }));
                showMsg('success', 'Administrative settings saved.');
            } else {
                showMsg('error', data.error || 'Failed to save admin settings.');
            }
        } catch {
            showMsg('error', 'Network error saving admin settings.');
        } finally {
            setSaving(false);
        }
    };

    const tabs = [
        { id: 'account', label: 'Account', icon: User },
        { id: 'privacy', label: 'Privacy', icon: Lock },
        { id: 'notifications', label: 'Notifications', icon: Bell },
        { id: 'appearance', label: 'Appearance', icon: Palette },
        { id: 'chat', label: 'Chat', icon: MessageSquare },
        { id: 'security', label: 'Security', icon: Shield },
        ...(isAdmin ? [{ id: 'admin', label: 'Admin Settings', icon: Sliders }] : [])
    ];

    const ToggleRow = ({ label, desc, checked, onChange }) => (
        <div className="flex items-center justify-between gap-4 py-2.5 border-b border-slate-800/60 last:border-0">
            <div>
                <p className="text-sm font-medium text-slate-200">{label}</p>
                {desc && <p className="text-xs text-slate-500">{desc}</p>}
            </div>
            <input
                type="checkbox"
                checked={Boolean(checked)}
                onChange={(e) => onChange(e.target.checked)}
                className="h-4 w-4 accent-blue-600 cursor-pointer shrink-0"
            />
        </div>
    );

    return (
        <div className="flex-1 flex overflow-hidden bg-slate-950">
            {/* Settings Sidebar */}
            <div className="w-56 border-r border-slate-800 bg-slate-900/40 p-4 space-y-1 shrink-0">
                <h2 className="text-xs font-bold uppercase tracking-widest text-slate-500 px-3 mb-3">
                    Settings
                </h2>
                {tabs.map((t) => {
                    const Icon = t.icon;
                    return (
                        <button
                            key={t.id}
                            onClick={() => setActiveTab(t.id)}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition ${
                                activeTab === t.id
                                    ? 'bg-blue-600 text-white shadow-md'
                                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                            }`}
                        >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span>{t.label}</span>
                        </button>
                    );
                })}
            </div>

            {/* Settings Content */}
            <div className="flex-1 overflow-y-auto p-6 max-w-3xl space-y-5">
                {feedback.text && (
                    <div
                        className={`p-3 rounded-xl text-xs border ${
                            feedback.type === 'success'
                                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                                : 'bg-red-950/60 border-red-500/40 text-red-300'
                        }`}
                    >
                        {feedback.text}
                    </div>
                )}

                {loading ? (
                    <p className="text-xs text-slate-500">Loading settings...</p>
                ) : (
                    <>
                        {/* A. ACCOUNT SETTINGS */}
                        {activeTab === 'account' && (
                            <form onSubmit={handleSaveProfile} className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                                <h3 className="text-base font-bold text-slate-100">Account Settings</h3>

                                <div className="flex items-center gap-4">
                                    <div className="h-14 w-14 rounded-full bg-slate-800 border border-slate-700 overflow-hidden flex items-center justify-center text-lg font-bold text-blue-400">
                                        {profile.avatar_url ? (
                                            <img
                                                src={getAuthFileUrl(apiBase, profile.avatar_url, token)}
                                                alt="Avatar"
                                                className="h-full w-full object-cover"
                                            />
                                        ) : (
                                            (profile.username || 'U')[0].toUpperCase()
                                        )}
                                    </div>
                                    <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer border border-slate-700">
                                        <Upload className="h-3.5 w-3.5" /> Change Profile Picture
                                        <input type="file" accept="image/*" className="hidden" onChange={handleAvatarUpload} />
                                    </label>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Username</label>
                                        <input
                                            required
                                            value={profile.username}
                                            onChange={(e) => setProfile((p) => ({ ...p, username: e.target.value }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Email Address</label>
                                        <input
                                            required
                                            type="email"
                                            value={profile.email}
                                            onChange={(e) => setProfile((p) => ({ ...p, email: e.target.value }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Full Name</label>
                                        <input
                                            value={profile.full_name}
                                            onChange={(e) => setProfile((p) => ({ ...p, full_name: e.target.value }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Department</label>
                                        <input
                                            value={profile.department}
                                            onChange={(e) => setProfile((p) => ({ ...p, department: e.target.value }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Job Title</label>
                                        <input
                                            value={profile.job_title}
                                            onChange={(e) => setProfile((p) => ({ ...p, job_title: e.target.value }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Account Role</label>
                                        <input
                                            disabled
                                            value={currentUser.role?.toUpperCase() || 'EMPLOYEE'}
                                            className="w-full p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-sm text-slate-500"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="text-xs text-slate-400 block mb-1">Bio</label>
                                    <textarea
                                        rows={2}
                                        value={profile.bio}
                                        onChange={(e) => setProfile((p) => ({ ...p, bio: e.target.value }))}
                                        className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                    />
                                </div>

                                <div className="flex justify-end gap-2 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => origProfile && setProfile(origProfile)}
                                        className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold disabled:opacity-50"
                                    >
                                        <Save className="h-3.5 w-3.5" /> Save Changes
                                    </button>
                                </div>
                            </form>
                        )}

                        {/* B. PRIVACY SETTINGS */}
                        {activeTab === 'privacy' && (
                            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                                <h3 className="text-base font-bold text-slate-100">Privacy Settings</h3>
                                <p className="text-xs text-slate-400">All privacy rules are enforced directly by the backend API.</p>

                                <ToggleRow
                                    label="Show Online Status"
                                    desc="Allow other employees to see when you are currently online."
                                    checked={prefs.show_online_status}
                                    onChange={(v) => setPrefs((p) => ({ ...p, show_online_status: v }))}
                                />
                                <ToggleRow
                                    label="Show Last Seen Timestamp"
                                    desc="Display your last active time when offline."
                                    checked={prefs.show_last_seen}
                                    onChange={(v) => setPrefs((p) => ({ ...p, show_last_seen: v }))}
                                />

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Profile Information Visibility</label>
                                        <select
                                            value={prefs.profile_visibility}
                                            onChange={(e) => setPrefs((p) => ({ ...p, profile_visibility: e.target.value }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                                        >
                                            <option value="company">Everyone in Company</option>
                                            <option value="team">Shared Team Members</option>
                                            <option value="private">Private (Admins Only)</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Who Can Start Direct Messages</label>
                                        <select
                                            value={prefs.allow_direct_messages}
                                            onChange={(e) => setPrefs((p) => ({ ...p, allow_direct_messages: e.target.value }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                                        >
                                            <option value="everyone">Anyone in Company</option>
                                            <option value="team">Only Shared Group Members</option>
                                            <option value="admin_only">Administrators Only</option>
                                        </select>
                                    </div>
                                </div>

                                <div className="flex justify-between pt-3">
                                    <button
                                        type="button"
                                        onClick={handleResetPreferences}
                                        className="flex items-center gap-1 text-xs text-slate-400 hover:text-white"
                                    >
                                        <RotateCcw className="h-3.5 w-3.5" /> Reset Defaults
                                    </button>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            onClick={() => origPrefs && setPrefs(origPrefs)}
                                            className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={handleSavePreferences}
                                            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                                        >
                                            Save Changes
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* C. NOTIFICATION SETTINGS */}
                        {activeTab === 'notifications' && (
                            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
                                <h3 className="text-base font-bold text-slate-100 mb-2">Notification Settings</h3>
                                <ToggleRow
                                    label="Private Message Notifications"
                                    desc="Alert when you receive a direct 1-on-1 message."
                                    checked={prefs.notify_private_messages}
                                    onChange={(v) => setPrefs((p) => ({ ...p, notify_private_messages: v }))}
                                />
                                <ToggleRow
                                    label="Group Message Notifications"
                                    desc="Alert for new messages in channels and project rooms."
                                    checked={prefs.notify_group_messages}
                                    onChange={(v) => setPrefs((p) => ({ ...p, notify_group_messages: v }))}
                                />
                                <ToggleRow
                                    label="Project Assignment Notifications"
                                    desc="Notify when you are assigned to a new project."
                                    checked={prefs.notify_project_assignments}
                                    onChange={(v) => setPrefs((p) => ({ ...p, notify_project_assignments: v }))}
                                />
                                <ToggleRow
                                    label="Project Update Notifications"
                                    desc="Notify when project status or progress changes."
                                    checked={prefs.notify_project_updates}
                                    onChange={(v) => setPrefs((p) => ({ ...p, notify_project_updates: v }))}
                                />
                                <ToggleRow
                                    label="Project Deadline Reminders"
                                    desc="Receive reminders for upcoming and overdue project deadlines."
                                    checked={prefs.notify_deadline_reminders}
                                    onChange={(v) => setPrefs((p) => ({ ...p, notify_deadline_reminders: v }))}
                                />
                                <ToggleRow
                                    label="Submission & Review Notifications"
                                    desc="Notify on deliverable uploads and admin review outcomes."
                                    checked={prefs.notify_submissions}
                                    onChange={(v) => setPrefs((p) => ({ ...p, notify_submissions: v }))}
                                />
                                <ToggleRow
                                    label="Security Notifications"
                                    desc="Alert on password changes and account security events."
                                    checked={prefs.notify_security}
                                    onChange={(v) => setPrefs((p) => ({ ...p, notify_security: v }))}
                                />
                                <ToggleRow
                                    label="Notification Sound"
                                    desc="Play subtle chime on incoming notifications."
                                    checked={prefs.notification_sound}
                                    onChange={(v) => setPrefs((p) => ({ ...p, notification_sound: v }))}
                                />

                                <div className="flex justify-between pt-4">
                                    <button type="button" onClick={handleResetPreferences} className="flex items-center gap-1 text-xs text-slate-400 hover:text-white">
                                        <RotateCcw className="h-3.5 w-3.5" /> Reset Defaults
                                    </button>
                                    <div className="flex gap-2">
                                        <button type="button" onClick={() => origPrefs && setPrefs(origPrefs)} className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold">
                                            Cancel
                                        </button>
                                        <button type="button" disabled={saving} onClick={handleSavePreferences} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold">
                                            Save Changes
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* D. APPEARANCE SETTINGS */}
                        {activeTab === 'appearance' && (
                            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                                <h3 className="text-base font-bold text-slate-100">Appearance Settings</h3>
                                <div className="grid grid-cols-3 gap-3">
                                    {[
                                        { id: 'dark', label: 'Dark Mode', desc: 'Default Slate-950 workspace' },
                                        { id: 'light', label: 'Light Mode', desc: 'Clean bright workspace' },
                                        { id: 'system', label: 'System Default', desc: 'Matches OS appearance' }
                                    ].map((opt) => (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            onClick={() => {
                                                setPrefs((p) => ({ ...p, theme: opt.id }));
                                                applyThemePreference(opt.id);
                                            }}
                                            className={`p-4 rounded-2xl border text-left transition ${
                                                prefs.theme === opt.id
                                                    ? 'border-blue-500 bg-blue-600/15'
                                                    : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                                            }`}
                                        >
                                            <p className="text-sm font-bold text-slate-100">{opt.label}</p>
                                            <p className="text-[11px] text-slate-500 mt-1">{opt.desc}</p>
                                        </button>
                                    ))}
                                </div>
                                <div className="flex justify-end gap-2 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (origPrefs) {
                                                setPrefs(origPrefs);
                                                applyThemePreference(origPrefs.theme);
                                            }
                                        }}
                                        className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={handleSavePreferences}
                                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                                    >
                                        Save Theme
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* E. CHAT SETTINGS */}
                        {activeTab === 'chat' && (
                            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2">
                                <h3 className="text-base font-bold text-slate-100 mb-2">Chat Settings</h3>
                                <ToggleRow
                                    label="Press Enter to Send"
                                    desc="When disabled, press Ctrl+Enter or click Send to send messages."
                                    checked={prefs.enter_to_send}
                                    onChange={(v) => setPrefs((p) => ({ ...p, enter_to_send: v }))}
                                />
                                <ToggleRow
                                    label="Compact Message Display"
                                    desc="Reduce padding between message bubbles to fit more history on screen."
                                    checked={prefs.compact_mode}
                                    onChange={(v) => setPrefs((p) => ({ ...p, compact_mode: v }))}
                                />
                                <ToggleRow
                                    label="Show Message Timestamps"
                                    desc="Display sent time inside every message bubble."
                                    checked={prefs.show_timestamps}
                                    onChange={(v) => setPrefs((p) => ({ ...p, show_timestamps: v }))}
                                />
                                <ToggleRow
                                    label="External Grammar Suggestions"
                                    desc="Optional: check message drafts via LanguageTool (off by default for internal privacy)."
                                    checked={prefs.show_grammar_suggestions}
                                    onChange={(v) => setPrefs((p) => ({ ...p, show_grammar_suggestions: v }))}
                                />

                                <div className="flex justify-end gap-2 pt-4">
                                    <button type="button" onClick={() => origPrefs && setPrefs(origPrefs)} className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold">
                                        Cancel
                                    </button>
                                    <button type="button" disabled={saving} onClick={handleSavePreferences} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold">
                                        Save Changes
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* F. SECURITY SETTINGS */}
                        {activeTab === 'security' && (
                            <div className="space-y-4">
                                <form onSubmit={handleChangePassword} className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                                    <h3 className="text-base font-bold text-slate-100">Change Password</h3>
                                    <input
                                        type="password"
                                        required
                                        placeholder="Current Password"
                                        value={pwForm.currentPassword}
                                        onChange={(e) => setPwForm((p) => ({ ...p, currentPassword: e.target.value }))}
                                        className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                    />
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                        <input
                                            type="password"
                                            required
                                            minLength={6}
                                            placeholder="New Password (min 6 chars)"
                                            value={pwForm.newPassword}
                                            onChange={(e) => setPwForm((p) => ({ ...p, newPassword: e.target.value }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                        />
                                        <input
                                            type="password"
                                            required
                                            minLength={6}
                                            placeholder="Confirm New Password"
                                            value={pwForm.confirmPassword}
                                            onChange={(e) => setPwForm((p) => ({ ...p, confirmPassword: e.target.value }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                        />
                                    </div>
                                    <div className="flex justify-end">
                                        <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold">
                                            Update Password
                                        </button>
                                    </div>
                                </form>

                                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                        <h3 className="text-base font-bold text-slate-100">Active Sessions ({sessions.length})</h3>
                                        <div className="flex gap-2">
                                            <button
                                                type="button"
                                                onClick={onLogout}
                                                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                                            >
                                                <LogOut className="h-3.5 w-3.5" /> Logout
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleLogoutAll}
                                                className="px-3 py-1.5 rounded-xl bg-red-600/20 border border-red-500/40 hover:bg-red-600/30 text-red-400 text-xs font-semibold"
                                            >
                                                Logout All Devices
                                            </button>
                                        </div>
                                    </div>
                                    <div className="space-y-2">
                                        {sessions.map((s) => (
                                            <div key={s.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
                                                <div className="min-w-0">
                                                    <p className="text-xs font-semibold text-slate-200 truncate">
                                                        {s.user_agent || 'Browser Session'}
                                                        {s.is_current && (
                                                            <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-emerald-600/20 text-emerald-400">
                                                                Current
                                                            </span>
                                                        )}
                                                    </p>
                                                    <p className="text-[11px] text-slate-500">
                                                        IP: {s.ip_address} · Last active: {new Date(s.last_active_at).toLocaleString('en-IN')}
                                                    </p>
                                                </div>
                                                {!s.is_current && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRevokeSession(s.id)}
                                                        className="p-1.5 rounded-lg bg-red-900/30 text-red-400 hover:bg-red-900/50"
                                                        title="Revoke session"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* G. ADMIN SETTINGS (ADMIN ONLY) */}
                        {activeTab === 'admin' && isAdmin && (
                            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                                <h3 className="text-base font-bold text-amber-400">Administrator Workspace Settings</h3>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Workspace / Company Name</label>
                                        <input
                                            value={adminSettings.company_name || ''}
                                            onChange={(e) => setAdminSettings((p) => ({ ...p, company_name: e.target.value }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Deadline Reminder Lead Days (1–30)</label>
                                        <input
                                            type="number"
                                            min={1}
                                            max={30}
                                            value={adminSettings.default_deadline_reminder_days}
                                            onChange={(e) => setAdminSettings((p) => ({ ...p, default_deadline_reminder_days: Number(e.target.value) }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Max File Upload Size (MB)</label>
                                        <input
                                            type="number"
                                            min={1}
                                            max={100}
                                            value={adminSettings.max_file_size_mb}
                                            onChange={(e) => setAdminSettings((p) => ({ ...p, max_file_size_mb: Number(e.target.value) }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">JWT Session Timeout (Hours)</label>
                                        <input
                                            type="number"
                                            min={1}
                                            max={720}
                                            value={adminSettings.session_timeout_hours}
                                            onChange={(e) => setAdminSettings((p) => ({ ...p, session_timeout_hours: Number(e.target.value) }))}
                                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                                        />
                                    </div>
                                </div>

                                <ToggleRow
                                    label="Require Admin Approval for Self-Registered Accounts"
                                    desc="New employee registrations remain pending until approved in the Admin panel."
                                    checked={adminSettings.require_admin_approval}
                                    onChange={(v) => setAdminSettings((p) => ({ ...p, require_admin_approval: v }))}
                                />
                                <ToggleRow
                                    label="Allow Employees to Create Group Channels"
                                    desc="Disable to restrict channel creation to administrators only."
                                    checked={adminSettings.allow_employee_room_creation}
                                    onChange={(v) => setAdminSettings((p) => ({ ...p, allow_employee_room_creation: v }))}
                                />
                                <ToggleRow
                                    label="Allow Employees to Create Projects"
                                    desc="Disable so only administrators can create and assign formal projects."
                                    checked={adminSettings.allow_employee_project_creation}
                                    onChange={(v) => setAdminSettings((p) => ({ ...p, allow_employee_project_creation: v }))}
                                />

                                <div className="flex justify-end gap-2 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => origAdminSettings && setAdminSettings(origAdminSettings)}
                                        className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={handleSaveAdminSettings}
                                        className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
                                    >
                                        Save Admin Settings
                                    </button>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
