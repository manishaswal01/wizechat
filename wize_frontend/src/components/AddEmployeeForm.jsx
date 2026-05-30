import React, { useState } from 'react';

export default function AddEmployeeForm({ apiBase, token, onSuccess }) {
    const [form, setForm] = useState({ username: '', email: '', password: '', role: 'employee' });
    const [loading, setLoading] = useState(false);
    const [msg, setMsg] = useState('');

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setMsg('');
        try {
            const res = await fetch(`${apiBase}/api/auth/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                body: JSON.stringify(form)
            });
            const data = await res.json();
            if (data.success) {
                setMsg('✅ Employee added successfully!');
                setForm({ username: '', email: '', password: '', role: 'employee' });
                onSuccess();
            } else {
                setMsg(`❌ ${data.error}`);
            }
        } catch (err) {
            setMsg('❌ Server error');
        } finally {
            setLoading(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-3 bg-slate-950 p-4 rounded-xl border border-slate-800">
            <input required placeholder="Username" value={form.username}
                onChange={e => setForm(p => ({...p, username: e.target.value}))}
                className="w-full p-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white outline-none"/>
            <input required type="email" placeholder="Email" value={form.email}
                onChange={e => setForm(p => ({...p, email: e.target.value}))}
                className="w-full p-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white outline-none"/>
            <input required type="password" placeholder="Password" value={form.password}
                onChange={e => setForm(p => ({...p, password: e.target.value}))}
                className="w-full p-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white outline-none"/>
            <select value={form.role} onChange={e => setForm(p => ({...p, role: e.target.value}))}
                className="w-full p-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white outline-none">
                <option value="employee">Employee</option>
                <option value="admin">Admin</option>
            </select>
            {msg && <p className="text-xs">{msg}</p>}
            <button type="submit" disabled={loading}
                className="w-full bg-amber-600 hover:bg-amber-500 text-white text-sm py-2 rounded-lg transition disabled:opacity-50">
                {loading ? 'Adding...' : 'Add Employee'}
            </button>
        </form>
    );
}