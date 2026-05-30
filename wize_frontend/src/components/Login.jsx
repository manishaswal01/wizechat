// frontend/src/components/Login.jsx

import React, { useState } from 'react';

export default function Login({ onLoginSuccess }) {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);

    // States
    const [showForgotForm, setShowForgotForm] = useState(false);
    const [fpEmail, setFpEmail] = useState('');
    const [fpNewPass, setFpNewPass] = useState('');
    const [fpMsg, setFpMsg] = useState('');

    const API_BASE =
        import.meta.env.VITE_API_URL || 'http://localhost:5000';

    const handleLogin = async (e) => {
        e.preventDefault();

        if (!username.trim() || !password.trim()) {
            alert('Please enter username and password');
            return;
        }

        try {
            setLoading(true);

            const res = await fetch(`${API_BASE}/api/auth/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    email: username.trim(),
                    password: password,
                }),
            });

            const data = await res.json();

            if (data.success) {
                localStorage.setItem('wizechat_token', data.token);
                localStorage.setItem(
                    'wizechat_user',
                    JSON.stringify(data.user)
                );

                onLoginSuccess(data.user, data.token);
            } else {
                alert(data.message || 'Login failed');
            }
        } catch (err) {
            console.error('Login error:', err);
            alert('Server error. Try again later.');
        } finally {
            setLoading(false);
        }
    };

    const handleForgotSubmit = async (e) => {
    e.preventDefault();
    try {
        const res = await fetch(`${API_BASE}/api/auth/request-reset`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: fpEmail, newPassword: fpNewPass })
        });
        const data = await res.json();
        setFpMsg(data.success 
            ? '✅ Request sent! Admin will approve your new password.' 
            : `❌ ${data.error || 'Email not found'}`);
    } catch { setFpMsg('❌ Server error'); }
};

    return (
        <div className="flex h-screen items-center justify-center bg-slate-950 text-white">
            <form
                onSubmit={handleLogin}
                className="bg-slate-900 p-6 rounded-xl space-y-4 w-80 shadow-lg"
            >
                <h2 className="text-xl font-bold text-center">Login</h2>

                <button
                    id="pwa-install-btn"
                    type="button"
                    style={{ display: 'none' }}
                    className="w-full mb-2 bg-emerald-700 hover:bg-emerald-600 text-white text-sm py-2 rounded-xl flex items-center justify-center gap-2 transition"
                    >
                    📲 Install WizeChat as App
                </button>

                <input
                    type="text"
                    placeholder="Username or Email"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full p-2 rounded bg-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                />

                <input
                    type="password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full p-2 rounded bg-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                />

                <button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-blue-600 p-2 rounded hover:bg-blue-500 transition disabled:opacity-50"
                >
                    {loading ? 'Logging in...' : 'Login'}
                </button>

                {!showForgotForm ? (
    <button type="button" onClick={() => setShowForgotForm(true)}
        className="w-full text-xs text-slate-400 hover:text-blue-400 transition mt-1">
        Forgot Password?
    </button>
) : (
    <div className="mt-2 space-y-2 border-t border-slate-700 pt-3">
        <p className="text-xs text-slate-400">Request password reset (Admin will approve)</p>
        <input type="email" placeholder="Your Email" value={fpEmail}
            onChange={e => setFpEmail(e.target.value)}
            className="w-full p-2 rounded bg-slate-800 text-sm outline-none focus:ring-1 focus:ring-blue-500"/>
        <input type="password" placeholder="Your New Desired Password" value={fpNewPass}
            onChange={e => setFpNewPass(e.target.value)}
            className="w-full p-2 rounded bg-slate-800 text-sm outline-none focus:ring-1 focus:ring-blue-500"/>
        <button onClick={handleForgotSubmit}
            className="w-full bg-slate-700 hover:bg-slate-600 text-white text-sm py-2 rounded transition">
            Submit Reset Request
        </button>
        {fpMsg && <p className="text-xs text-center">{fpMsg}</p>}
        <button onClick={() => setShowForgotForm(false)}
            className="w-full text-xs text-slate-500 hover:text-slate-300">← Back to Login</button>
    </div>
)}
            </form>
        </div>
    );
}