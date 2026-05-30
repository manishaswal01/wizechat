// frontend/src/App.jsx
import React, { useState, useEffect } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';

export default function App() {
    const [user, setUser] = useState(null);
    const [token, setToken] = useState(null);
    const [checkingSession, setCheckingSession] = useState(true);

    useEffect(() => {
        const storedToken = localStorage.getItem('wizechat_token');
        const storedUser = localStorage.getItem('wizechat_user');

        if (storedToken && storedUser) {
            setToken(storedToken);
            setUser(JSON.parse(storedUser));
        }
        setCheckingSession(false);
    }, []);

    useEffect(() => {
    let deferredPrompt;

    const handler = (e) => {
        e.preventDefault();
        deferredPrompt = e;

        const installBtn = document.getElementById('pwa-install-btn');

        if (installBtn) {
            installBtn.style.display = 'block';

            installBtn.onclick = async () => {
                deferredPrompt.prompt();
                const choice = await deferredPrompt.userChoice;

                if (choice.outcome === 'accepted') {
                    console.log('User accepted install');
                }

                deferredPrompt = null;
                installBtn.style.display = 'none';
            };
        }
    };

    window.addEventListener('beforeinstallprompt', handler);

    return () => {
        window.removeEventListener('beforeinstallprompt', handler);
    };
}, []);

    const handleLoginSuccess = (userData, jwtToken) => {
        setUser(userData);
        setToken(jwtToken);
    };

    const handleLogout = async () => {
    const storedToken = localStorage.getItem('wizechat_token');
    const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

    try {
        await fetch(`${API_BASE}/api/auth/logout`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${storedToken}` }
        });
    } catch (e) { console.error(e); }

    localStorage.removeItem('wizechat_token');
    localStorage.removeItem('wizechat_user');
    setUser(null);
    setToken(null);
};

    if (checkingSession) {
        return (
            <div className="flex h-screen items-center justify-center bg-slate-950 text-slate-500 font-sans text-sm tracking-wider">
                Initializing WizeChat Secure Client Shell...
            </div>
        );
    }

    return (
        <>
            {!token ? (
                <Login onLoginSuccess={handleLoginSuccess} />
            ) : (
                <Dashboard user={user} onLogout={handleLogout} />
            )}
        </>
    );
}