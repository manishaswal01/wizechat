// frontend/src/components/ProjectsView.jsx
import React, { useState, useEffect, useCallback } from 'react';
import {
    FolderKanban, Plus, Calendar, Users, Upload, MessageSquare,
    CheckCircle2, XCircle, Clock, AlertTriangle, Archive, RefreshCw, Paperclip
} from 'lucide-react';
import { getAuthFileUrl, parseLocalDate } from '../utils/sanitize';

const STATUS_OPTIONS = [
    { value: 'not_started', label: 'Not Started' },
    { value: 'in_progress', label: 'In Progress' },
    { value: 'under_review', label: 'Under Review' },
    { value: 'completed', label: 'Completed' },
    { value: 'on_hold', label: 'On Hold' },
    { value: 'overdue', label: 'Overdue' }
];

const STATUS_BADGE = {
    not_started: 'bg-slate-700 text-slate-200',
    in_progress: 'bg-blue-600/20 text-blue-300 border border-blue-500/30',
    under_review: 'bg-purple-600/20 text-purple-300 border border-purple-500/30',
    completed: 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30',
    on_hold: 'bg-amber-600/20 text-amber-300 border border-amber-500/30',
    overdue: 'bg-red-600/20 text-red-300 border border-red-500/40'
};

export default function ProjectsView({
    currentUser,
    apiBase,
    token,
    allUsers,
    rooms,
    initialProjectId = null,
    onOpenChatRoom,
    onRoomsChanged
}) {
    const [projects, setProjects] = useState([]);
    const [selectedId, setSelectedId] = useState(initialProjectId);
    const [detail, setDetail] = useState(null);
    const [filter, setFilter] = useState('all');
    const [includeArchived, setIncludeArchived] = useState(false);
    const [loading, setLoading] = useState(true);
    const [feedback, setFeedback] = useState({ type: '', text: '' });

    // Create project modal
    const [showCreate, setShowCreate] = useState(false);
    const [createForm, setCreateForm] = useState({
        name: '',
        description: '',
        parent_room_id: '',
        deadline: '',
        project_status: 'not_started',
        member_ids: []
    });

    // Edit project state
    const [editState, setEditState] = useState({
        name: '',
        description: '',
        project_status: 'not_started',
        progress: 0,
        deadline: ''
    });

    // Assign member
    const [addMemberId, setAddMemberId] = useState('');

    // Submission form
    const [subTitle, setSubTitle] = useState('');
    const [subNotes, setSubNotes] = useState('');
    const [subFile, setSubFile] = useState(null);
    const [submitting, setSubmitting] = useState(false);

    // Review comment per submission
    const [reviewComments, setReviewComments] = useState({});

    const isAdmin = currentUser.role === 'admin';

    const fetchProjects = useCallback(async () => {
        setLoading(true);
        try {
            const url = `${apiBase}/api/projects${includeArchived ? '?includeArchived=true' : ''}`;
            const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
            const data = await res.json();
            if (data.success) {
                setProjects(data.projects || []);
                if (!selectedId && data.projects?.length > 0) {
                    setSelectedId(data.projects[0].id);
                }
            }
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    }, [apiBase, token, includeArchived, selectedId]);

    const fetchDetail = useCallback(async (projId) => {
        if (!projId) { setDetail(null); return; }
        try {
            const res = await fetch(`${apiBase}/api/projects/${projId}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            const data = await res.json();
            if (data.success) {
                setDetail(data);
                setEditState({
                    name: data.project.name || '',
                    description: data.project.description || '',
                    project_status: data.project.project_status || 'not_started',
                    progress: data.project.progress ?? 0,
                    deadline: data.project.deadline ? String(data.project.deadline).slice(0, 10) : ''
                });
            }
        } catch (err) {
            console.error(err);
        }
    }, [apiBase, token]);

    useEffect(() => {
        fetchProjects();
    }, [fetchProjects]);

    useEffect(() => {
        if (initialProjectId) setSelectedId(initialProjectId);
    }, [initialProjectId]);

    useEffect(() => {
        if (selectedId) fetchDetail(selectedId);
    }, [selectedId, fetchDetail]);

    const showMsg = (type, text) => {
        setFeedback({ type, text });
        setTimeout(() => setFeedback({ type: '', text: '' }), 4000);
    };

    const handleCreateProject = async (e) => {
        e.preventDefault();
        try {
            const res = await fetch(`${apiBase}/api/projects`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify(createForm)
            });
            const data = await res.json();
            if (data.success) {
                setShowCreate(false);
                setCreateForm({ name: '', description: '', parent_room_id: '', deadline: '', project_status: 'not_started', member_ids: [] });
                showMsg('success', 'Project created and assigned members notified.');
                await fetchProjects();
                setSelectedId(data.project.id);
                if (onRoomsChanged) onRoomsChanged();
            } else {
                showMsg('error', data.error || 'Failed to create project.');
            }
        } catch {
            showMsg('error', 'Server error while creating project.');
        }
    };

    const handleSaveProject = async (e) => {
        e.preventDefault();
        if (!selectedId) return;
        const isManager = isAdmin || detail?.project?.created_by === currentUser.id;
        const payload = isManager
            ? editState
            : { project_status: editState.project_status, progress: Number(editState.progress) };

        try {
            const res = await fetch(`${apiBase}/api/projects/${selectedId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (data.success) {
                showMsg('success', 'Project updated successfully.');
                await fetchDetail(selectedId);
                await fetchProjects();
                if (onRoomsChanged) onRoomsChanged();
            } else {
                showMsg('error', data.error || 'Failed to update project.');
            }
        } catch {
            showMsg('error', 'Network error updating project.');
        }
    };

    const handleArchiveToggle = async () => {
        if (!detail?.project) return;
        const nextArchived = !detail.project.is_archived;
        try {
            const res = await fetch(`${apiBase}/api/projects/${detail.project.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ is_archived: nextArchived })
            });
            const data = await res.json();
            if (data.success) {
                showMsg('success', nextArchived ? 'Project archived.' : 'Project restored.');
                await fetchDetail(detail.project.id);
                await fetchProjects();
                if (onRoomsChanged) onRoomsChanged();
            }
        } catch {
            showMsg('error', 'Failed to update archive status.');
        }
    };

    const handleAssignMember = async () => {
        if (!addMemberId || !selectedId) return;
        try {
            const res = await fetch(`${apiBase}/api/projects/${selectedId}/members`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ user_id: Number(addMemberId) })
            });
            const data = await res.json();
            if (data.success) {
                setAddMemberId('');
                showMsg('success', 'Employee assigned to project.');
                await fetchDetail(selectedId);
                await fetchProjects();
            } else {
                showMsg('error', data.error || 'Could not assign member.');
            }
        } catch {
            showMsg('error', 'Network error.');
        }
    };

    const handleRemoveMember = async (uid) => {
        if (!selectedId) return;
        try {
            const res = await fetch(`${apiBase}/api/projects/${selectedId}/members/${uid}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${token}` }
            });
            const data = await res.json();
            if (data.success) {
                showMsg('success', 'Member removed.');
                await fetchDetail(selectedId);
                await fetchProjects();
            }
        } catch {
            showMsg('error', 'Failed to remove member.');
        }
    };

    const handleSubmitDeliverable = async (e) => {
        e.preventDefault();
        if (!selectedId || !subTitle.trim()) return;
        setSubmitting(true);
        try {
            const fd = new FormData();
            fd.append('title', subTitle.trim());
            fd.append('notes', subNotes.trim());
            if (subFile) fd.append('submissionFile', subFile);

            const res = await fetch(`${apiBase}/api/projects/${selectedId}/submissions`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                body: fd
            });
            const data = await res.json();
            if (data.success) {
                setSubTitle('');
                setSubNotes('');
                setSubFile(null);
                showMsg('success', data.message || 'Submission uploaded.');
                await fetchDetail(selectedId);
                await fetchProjects();
            } else {
                showMsg('error', data.error || 'Submission failed.');
            }
        } catch {
            showMsg('error', 'Network error submitting deliverable.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleReviewSubmission = async (subId, status) => {
        try {
            const res = await fetch(`${apiBase}/api/projects/${selectedId}/submissions/${subId}/review`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ status, review_comment: reviewComments[subId] || '' })
            });
            const data = await res.json();
            if (data.success) {
                showMsg('success', `Submission marked as ${status.replace('_', ' ')}.`);
                await fetchDetail(selectedId);
                await fetchProjects();
                if (onRoomsChanged) onRoomsChanged();
            } else {
                showMsg('error', data.error || 'Review failed.');
            }
        } catch {
            showMsg('error', 'Network error during review.');
        }
    };

    const filteredProjects = projects.filter((p) => {
        const eff = p.effective_status || p.project_status || 'not_started';
        if (filter === 'overdue') return p.is_overdue || eff === 'overdue';
        if (filter === 'active') return eff !== 'completed' && !p.is_archived;
        if (filter === 'completed') return eff === 'completed';
        if (filter === 'under_review') return eff === 'under_review';
        return true;
    });

    const isManager = isAdmin || detail?.project?.created_by === currentUser.id;

    return (
        <div className="flex-1 flex overflow-hidden bg-slate-950">
            {/* Left List */}
            <div className="w-80 border-r border-slate-800 flex flex-col bg-slate-900/40 shrink-0">
                <div className="p-4 border-b border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                        <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                            <FolderKanban className="h-4 w-4 text-blue-400" />
                            Projects ({filteredProjects.length})
                        </h2>
                        <div className="flex gap-1.5">
                            <button
                                onClick={fetchProjects}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                                title="Refresh"
                            >
                                <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                            {isAdmin && (
                                <button
                                    onClick={() => setShowCreate(true)}
                                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                                >
                                    <Plus className="h-3.5 w-3.5" /> New
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-1">
                        {['all', 'active', 'overdue', 'under_review', 'completed'].map((tab) => (
                            <button
                                key={tab}
                                onClick={() => setFilter(tab)}
                                className={`text-[10px] px-2 py-1 rounded-lg font-semibold capitalize transition ${
                                    filter === tab
                                        ? 'bg-blue-600 text-white'
                                        : 'bg-slate-800 text-slate-400 hover:text-white'
                                }`}
                            >
                                {tab.replace('_', ' ')}
                            </button>
                        ))}
                    </div>

                    {isAdmin && (
                        <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includeArchived}
                                onChange={(e) => setIncludeArchived(e.target.checked)}
                            />
                            Show archived projects
                        </label>
                    )}
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                    {loading ? (
                        <p className="text-xs text-slate-500 p-3">Loading projects...</p>
                    ) : filteredProjects.length === 0 ? (
                        <p className="text-xs text-slate-500 p-3">No matching projects found.</p>
                    ) : (
                        filteredProjects.map((p) => {
                            const eff = p.effective_status || p.project_status || 'not_started';
                            return (
                                <button
                                    key={p.id}
                                    onClick={() => setSelectedId(p.id)}
                                    className={`w-full text-left p-3 rounded-xl border transition space-y-1.5 ${
                                        selectedId === p.id
                                            ? 'bg-blue-600/15 border-blue-500/60'
                                            : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-sm font-semibold text-slate-100 truncate">#{p.name}</span>
                                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold shrink-0 ${STATUS_BADGE[eff] || STATUS_BADGE.not_started}`}>
                                            {eff.replace('_', ' ')}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                                        <span className="flex items-center gap-1">
                                            <Calendar className="h-3 w-3" />
                                            {p.deadline ? String(p.deadline).slice(0, 10) : 'No deadline'}
                                        </span>
                                        <span>{p.progress ?? 0}%</span>
                                    </div>
                                    <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                                        <div
                                            className={`h-full rounded-full ${p.is_overdue ? 'bg-red-500' : 'bg-blue-500'}`}
                                            style={{ width: `${p.progress ?? 0}%` }}
                                        />
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>
            </div>

            {/* Right Detail Panel */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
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

                {!detail ? (
                    <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-2">
                        <FolderKanban className="h-10 w-10 opacity-40" />
                        <p className="text-sm">Select a project to manage deadlines, members, and submissions.</p>
                    </div>
                ) : (
                    <>
                        {/* Project Header */}
                        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
                            <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h1 className="text-xl font-bold text-slate-100">#{detail.project.name}</h1>
                                    <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${STATUS_BADGE[detail.project.effective_status] || STATUS_BADGE.not_started}`}>
                                        {(detail.project.effective_status || 'not_started').replace('_', ' ')}
                                    </span>
                                    {detail.project.is_archived && (
                                        <span className="text-xs px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">Archived</span>
                                    )}
                                </div>
                                <p className="text-xs text-slate-400 mt-1">
                                    Created by {detail.project.creator_name || 'Admin'} on{' '}
                                    {new Date(detail.project.created_at).toLocaleDateString('en-IN')}
                                    {detail.project.deadline && (
                                        <> · Deadline: <strong className="text-slate-200">{parseLocalDate(detail.project.deadline)?.toLocaleDateString('en-IN')}</strong></>
                                    )}
                                </p>
                            </div>
                            <div className="flex gap-2">
                                <button
                                    onClick={() => onOpenChatRoom(detail.project.id)}
                                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                                >
                                    <MessageSquare className="h-3.5 w-3.5" /> Open Project Chat
                                </button>
                                {isManager && (
                                    <button
                                        onClick={handleArchiveToggle}
                                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700"
                                    >
                                        <Archive className="h-3.5 w-3.5" />
                                        {detail.project.is_archived ? 'Restore' : 'Archive'}
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Project Metadata & Progress Form */}
                        <form onSubmit={handleSaveProject} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
                            <h3 className="text-sm font-bold text-slate-200">Project Status, Progress & Deadline</h3>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {isManager && (
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Project Title</label>
                                        <input
                                            value={editState.name}
                                            onChange={(e) => setEditState((p) => ({ ...p, name: e.target.value }))}
                                            className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                        />
                                    </div>
                                )}

                                <div>
                                    <label className="text-xs text-slate-400 block mb-1">Status</label>
                                    <select
                                        value={editState.project_status}
                                        onChange={(e) => setEditState((p) => ({ ...p, project_status: e.target.value }))}
                                        className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none"
                                    >
                                        {STATUS_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="text-xs text-slate-400 block mb-1">Progress: {editState.progress}%</label>
                                    <input
                                        type="range"
                                        min="0"
                                        max="100"
                                        value={editState.progress}
                                        onChange={(e) => setEditState((p) => ({ ...p, progress: Number(e.target.value) }))}
                                        className="w-full accent-blue-600"
                                    />
                                </div>

                                {isManager && (
                                    <div>
                                        <label className="text-xs text-slate-400 block mb-1">Submission Deadline</label>
                                        <input
                                            type="date"
                                            value={editState.deadline}
                                            onChange={(e) => setEditState((p) => ({ ...p, deadline: e.target.value }))}
                                            className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                        />
                                    </div>
                                )}
                            </div>

                            {isManager ? (
                                <div>
                                    <label className="text-xs text-slate-400 block mb-1">Description</label>
                                    <textarea
                                        rows={2}
                                        value={editState.description}
                                        onChange={(e) => setEditState((p) => ({ ...p, description: e.target.value }))}
                                        placeholder="Project goals, deliverables, and instructions..."
                                        className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                                    />
                                </div>
                            ) : detail.project.description ? (
                                <p className="text-xs text-slate-300 bg-slate-950 p-3 rounded-xl border border-slate-800">
                                    {detail.project.description}
                                </p>
                            ) : null}

                            <div className="flex justify-end">
                                <button
                                    type="submit"
                                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                                >
                                    Save Project Updates
                                </button>
                            </div>
                        </form>

                        {/* Assigned Members */}
                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                            <div className="flex items-center justify-between flex-wrap gap-2">
                                <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                                    <Users className="h-4 w-4 text-blue-400" />
                                    Assigned Team ({detail.members?.length || 0})
                                </h3>
                                {isManager && (
                                    <div className="flex gap-2">
                                        <select
                                            value={addMemberId}
                                            onChange={(e) => setAddMemberId(e.target.value)}
                                            className="p-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white outline-none"
                                        >
                                            <option value="">Assign employee...</option>
                                            {allUsers
                                                .filter((u) => u.is_active !== false && !detail.members.some((m) => m.id === u.id))
                                                .map((u) => (
                                                    <option key={u.id} value={u.id}>{u.username}</option>
                                                ))}
                                        </select>
                                        <button
                                            type="button"
                                            onClick={handleAssignMember}
                                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold"
                                        >
                                            Assign
                                        </button>
                                    </div>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {(detail.members || []).map((m) => (
                                    <div
                                        key={m.id}
                                        className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
                                    >
                                        <span>{m.username}</span>
                                        <span className="text-[10px] text-slate-500 uppercase">{m.role}</span>
                                        {isManager && m.id !== currentUser.id && (
                                            <button
                                                onClick={() => handleRemoveMember(m.id)}
                                                className="text-red-400 hover:text-red-300 ml-1"
                                                title="Remove member"
                                            >
                                                ×
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Project Deliverable Submission Form */}
                        <form onSubmit={handleSubmitDeliverable} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                            <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                                <Upload className="h-4 w-4 text-emerald-400" />
                                Submit Project Deliverable
                            </h3>
                            <input
                                required
                                value={subTitle}
                                onChange={(e) => setSubTitle(e.target.value)}
                                placeholder="Submission title (e.g. Final Architecture Report v1)"
                                className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                            />
                            <textarea
                                rows={2}
                                value={subNotes}
                                onChange={(e) => setSubNotes(e.target.value)}
                                placeholder="Summary of completed work, notes, or changes since previous version..."
                                className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <label className="flex items-center gap-2 text-xs text-blue-400 cursor-pointer bg-slate-950 px-3 py-2 rounded-xl border border-slate-800 hover:border-blue-500/50">
                                    <Paperclip className="h-3.5 w-3.5" />
                                    <span>{subFile ? subFile.name : 'Attach deliverable file (PDF, DOCX, ZIP, Image...)'}</span>
                                    <input
                                        type="file"
                                        className="hidden"
                                        onChange={(e) => setSubFile(e.target.files?.[0] || null)}
                                    />
                                </label>
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50"
                                >
                                    {submitting ? 'Submitting...' : 'Submit Work'}
                                </button>
                            </div>
                        </form>

                        {/* Submission History & Admin Review */}
                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                            <h3 className="text-sm font-bold text-slate-200">
                                Submission History ({detail.submissions?.length || 0})
                            </h3>

                            {(!detail.submissions || detail.submissions.length === 0) ? (
                                <p className="text-xs text-slate-500">No submissions yet for this project.</p>
                            ) : (
                                <div className="space-y-3">
                                    {detail.submissions.map((sub) => (
                                        <div key={sub.id} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="text-xs font-bold text-slate-100">
                                                        v{sub.version} — {sub.title}
                                                    </span>
                                                    <span
                                                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                                                            sub.status === 'approved'
                                                                ? 'bg-emerald-600/20 text-emerald-300'
                                                                : sub.status === 'rejected'
                                                                    ? 'bg-red-600/20 text-red-300'
                                                                    : sub.status === 'resubmission_requested'
                                                                        ? 'bg-amber-600/20 text-amber-300'
                                                                        : 'bg-blue-600/20 text-blue-300'
                                                        }`}
                                                    >
                                                        {sub.status.replace('_', ' ')}
                                                    </span>
                                                    {sub.is_late && (
                                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-900/50 text-red-300 flex items-center gap-1">
                                                            <AlertTriangle className="h-3 w-3" /> Late Submission
                                                        </span>
                                                    )}
                                                </div>
                                                <span className="text-[11px] text-slate-500 flex items-center gap-1">
                                                    <Clock className="h-3 w-3" />
                                                    {sub.submitter_name} · {new Date(sub.submitted_at).toLocaleString('en-IN')}
                                                </span>
                                            </div>

                                            {sub.notes && <p className="text-xs text-slate-300">{sub.notes}</p>}

                                            {sub.file_url && (
                                                <a
                                                    href={getAuthFileUrl(apiBase, sub.file_url, token)}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1.5 text-xs text-blue-400 underline hover:text-blue-300"
                                                >
                                                    <Paperclip className="h-3.5 w-3.5" /> {sub.file_name || 'View Attachment'}
                                                </a>
                                            )}

                                            {sub.review_comment && (
                                                <div className="text-xs p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300">
                                                    <strong className="text-amber-400">Admin Review ({sub.reviewer_name || 'Admin'}):</strong>{' '}
                                                    {sub.review_comment}
                                                </div>
                                            )}

                                            {isAdmin && (
                                                <div className="pt-2 border-t border-slate-800/80 flex flex-wrap gap-2 items-center">
                                                    <input
                                                        placeholder="Review feedback / comment..."
                                                        value={reviewComments[sub.id] || ''}
                                                        onChange={(e) => setReviewComments((p) => ({ ...p, [sub.id]: e.target.value }))}
                                                        className="flex-1 min-w-[180px] p-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white outline-none"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => handleReviewSubmission(sub.id, 'approved')}
                                                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                                                    >
                                                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleReviewSubmission(sub.id, 'resubmission_requested')}
                                                        className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
                                                    >
                                                        Request Revision
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleReviewSubmission(sub.id, 'rejected')}
                                                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
                                                    >
                                                        <XCircle className="h-3.5 w-3.5" /> Reject
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </>
                )}
            </div>

            {/* Create Project Modal */}
            {showCreate && (
                <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
                    <form
                        onSubmit={handleCreateProject}
                        className="bg-slate-900 border border-slate-800 p-6 rounded-2xl w-full max-w-md space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
                    >
                        <h3 className="text-sm font-bold text-slate-100">Create New Project</h3>

                        <input
                            required
                            placeholder="Project Title (e.g. q4-security-audit)"
                            value={createForm.name}
                            onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                        />

                        <textarea
                            rows={2}
                            placeholder="Project description & scope..."
                            value={createForm.description}
                            onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))}
                            className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white outline-none focus:border-blue-500"
                        />

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="text-[11px] text-slate-400 block mb-1">Deadline</label>
                                <input
                                    type="date"
                                    value={createForm.deadline}
                                    onChange={(e) => setCreateForm((p) => ({ ...p, deadline: e.target.value }))}
                                    className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white outline-none"
                                />
                            </div>
                            <div>
                                <label className="text-[11px] text-slate-400 block mb-1">Parent Channel (Optional)</label>
                                <select
                                    value={createForm.parent_room_id}
                                    onChange={(e) => setCreateForm((p) => ({ ...p, parent_room_id: e.target.value }))}
                                    className="w-full p-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white outline-none"
                                >
                                    <option value="">Top-Level Project</option>
                                    {rooms.filter((r) => r.is_group && !r.parent_room_id).map((r) => (
                                        <option key={r.id} value={r.id}>#{r.name}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className="text-[11px] text-slate-400 block mb-1">Assign Employees</label>
                            <div className="max-h-32 overflow-y-auto space-y-1 bg-slate-950 p-2 rounded-xl border border-slate-800">
                                {allUsers.filter((u) => u.is_active !== false).map((u) => (
                                    <label key={u.id} className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={createForm.member_ids.includes(u.id)}
                                            onChange={(e) => {
                                                setCreateForm((p) => ({
                                                    ...p,
                                                    member_ids: e.target.checked
                                                        ? [...p.member_ids, u.id]
                                                        : p.member_ids.filter((id) => id !== u.id)
                                                }));
                                            }}
                                        />
                                        <span>{u.username}</span>
                                    </label>
                                ))}
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 text-xs font-bold pt-2">
                            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 text-slate-400">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl">
                                Create Project
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
