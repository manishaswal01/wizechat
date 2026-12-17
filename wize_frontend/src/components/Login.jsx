// frontend/src/components/Login.jsx
import React, { useState } from 'react';

export default function Login({ onLoginSuccess }) {
    const [mode, setMode] = useState('login'); // 'login' | 'forgot' | 'register'
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

    // Forgot password
    const [fpEmail, setFpEmail] = useState('');
    const [fpNewPass, setFpNewPass] = useState('');

    // Self-registration
    const [regForm, setRegForm] = useState({ username: '', email: '', password: '', full_name: '' });

    const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

    const handleLogin = async (e) => {
        e.preventDefault();
        setStatusMsg({ type: '', text: '' });

        if (!username.trim() || !password.trim()) {
            setStatusMsg({ type: 'error', text: 'Please enter your email or username and password.' });
            return;
        }

        try {
            setLoading(true);
            const res = await fetch(`${API_BASE}/api/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: username.trim(),
                    password
                })
            });

            const data = await res.json();

            if (data.success) {
                localStorage.setItem('wizechat_token', data.token);
                localStorage.setItem('wizechat_user', JSON.stringify(data.user));
                onLoginSuccess(data.user, data.token);
            } else {
                setStatusMsg({ type: 'error', text: data.error || data.message || 'Login failed.' });
            }
        } catch (err) {
            console.error('Login error:', err);
            setStatusMsg({ type: 'error', text: 'Unable to connect to server. Please try again.' });
        } finally {
            setLoading(false);
        }
    };

    const handleForgotSubmit = async (e) => {
        e.preventDefault();
        setStatusMsg({ type: '', text: '' });
        if (!fpEmail.trim() || fpNewPass.length < 6) {
            setStatusMsg({ type: 'error', text: 'Enter your email and a new password (min 6 characters).' });
            return;
        }

        try {
            setLoading(true);
            const res = await fetch(`${API_BASE}/api/auth/request-reset`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: fpEmail.trim(), newPassword: fpNewPass })
            });
            const data = await res.json();
            if (data.success) {
                setStatusMsg({ type: 'success', text: 'Reset request sent! An administrator will approve your new password.' });
                setFpEmail('');
                setFpNewPass('');
            } else {
                setStatusMsg({ type: 'error', text: data.error || 'Email not found.' });
            }
        } catch {
            setStatusMsg({ type: 'error', text: 'Server error. Please try again.' });
        } finally {
            setLoading(false);
        }
    };

    const handleSelfRegister = async (e) => {
        e.preventDefault();
        setStatusMsg({ type: '', text: '' });
        if (!regForm.username.trim() || !regForm.email.trim() || regForm.password.length < 6) {
            setStatusMsg({ type: 'error', text: 'Username, valid email, and password (min 6 chars) are required.' });
            return;
        }

        try {
            setLoading(true);
            const res = await fetch(`${API_BASE}/api/auth/self-register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(regForm)
            });
            const data = await res.json();
            if (data.success) {
                setStatusMsg({ type: 'success', text: data.message });
                setRegForm({ username: '', email: '', password: '', full_name: '' });
                setMode('login');
            } else {
                setStatusMsg({ type: 'error', text: data.error || 'Registration failed.' });
            }
        } catch {
            setStatusMsg({ type: 'error', text: 'Server error. Please try again.' });
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="flex h-screen items-center justify-center bg-slate-950 text-white p-4">
            <div className="bg-slate-900 border border-slate-800 p-6 rounded-2xl space-y-4 w-full max-w-sm shadow-2xl">
                <div className="text-center space-y-1">
                    <h2 className="text-xl font-extrabold text-blue-400 tracking-wide">WizeChat</h2>
                    <p className="text-xs text-slate-400">
                        {mode === 'login' && 'Sign in to your company workspace'}
                        {mode === 'forgot' && 'Request an admin-approved password reset'}
                        {mode === 'register' && 'Create an employee account'}
                    </p>
                </div>

                <button
                    id="pwa-install-btn"
                    type="button"
                    style={{ display: 'none' }}
                    className="w-full bg-emerald-700 hover:bg-emerald-600 text-white text-sm py-2 rounded-xl flex items-center justify-center gap-2 transition"
                >
                    Install WizeChat as App
                </button>

                {statusMsg.text && (
                    <div
                        className={`text-xs p-2.5 rounded-xl border ${
                            statusMsg.type === 'success'
                                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                                : 'bg-red-950/60 border-red-500/40 text-red-300'
                        }`}
                    >
                        {statusMsg.text}
                    </div>
                )}

                {mode === 'login' && (
                    <form onSubmit={handleLogin} className="space-y-3">
                        <input
                            type="text"
                            placeholder="Username or Email"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            className="w-full p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <input
                            type="password"
                            placeholder="Password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="w-full p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full bg-blue-600 py-2.5 rounded-xl text-sm font-semibold hover:bg-blue-500 transition disabled:opacity-50"
                        >
                            {loading ? 'Signing in...' : 'Sign In'}
                        </button>
                        <div className="flex justify-between pt-1">
                            <button
                                type="button"
                                onClick={() => { setMode('forgot'); setStatusMsg({ type: '', text: '' }); }}
                                className="text-xs text-slate-400 hover:text-blue-400 transition"
                            >
                                Forgot Password?
                            </button>
                            <button
                                type="button"
                                onClick={() => { setMode('register'); setStatusMsg({ type: '', text: '' }); }}
                                className="text-xs text-slate-400 hover:text-blue-400 transition"
                            >
                                New Employee? Register
                            </button>
                        </div>
                    </form>
                )}

                {mode === 'forgot' && (
                    <form onSubmit={handleForgotSubmit} className="space-y-3">
                        <input
                            type="email"
                            required
                            placeholder="Your Corporate Email"
                            value={fpEmail}
                            onChange={(e) => setFpEmail(e.target.value)}
                            className="w-full p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <input
                            type="password"
                            required
                            minLength={6}
                            placeholder="Desired New Password (min 6 chars)"
                            value={fpNewPass}
                            onChange={(e) => setFpNewPass(e.target.value)}
                            className="w-full p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold py-2.5 rounded-xl transition disabled:opacity-50"
                        >
                            {loading ? 'Submitting...' : 'Submit Reset Request'}
                        </button>
                        <button
                            type="button"
                            onClick={() => { setMode('login'); setStatusMsg({ type: '', text: '' }); }}
                            className="w-full text-xs text-slate-400 hover:text-slate-200"
                        >
                            ← Back to Sign In
                        </button>
                    </form>
                )}

                {mode === 'register' && (
                    <form onSubmit={handleSelfRegister} className="space-y-3">
                        <input
                            type="text"
                            required
                            placeholder="Full Name"
                            value={regForm.full_name}
                            onChange={(e) => setRegForm((p) => ({ ...p, full_name: e.target.value }))}
                            className="w-full p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <input
                            type="text"
                            required
                            placeholder="Username"
                            value={regForm.username}
                            onChange={(e) => setRegForm((p) => ({ ...p, username: e.target.value }))}
                            className="w-full p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <input
                            type="email"
                            required
                            placeholder="Work Email"
                            value={regForm.email}
                            onChange={(e) => setRegForm((p) => ({ ...p, email: e.target.value }))}
                            className="w-full p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <input
                            type="password"
                            required
                            minLength={6}
                            placeholder="Password (min 6 chars)"
                            value={regForm.password}
                            onChange={(e) => setRegForm((p) => ({ ...p, password: e.target.value }))}
                            className="w-full p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold py-2.5 rounded-xl transition disabled:opacity-50"
                        >
                            {loading ? 'Creating account...' : 'Create Account'}
                        </button>
                        <button
                            type="button"
                            onClick={() => { setMode('login'); setStatusMsg({ type: '', text: '' }); }}
                            className="w-full text-xs text-slate-400 hover:text-slate-200"
                        >
                            ← Back to Sign In
                        </button>
                    </form>
                )}
            </div>
        </div>
    );
}