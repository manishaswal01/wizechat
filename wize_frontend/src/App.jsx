// frontend/src/App.jsx
import React, { useState, useEffect } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import { applyThemePreference } from './utils/sanitize';

export default function App() {
    const [user, setUser] = useState(null);
    const [token, setToken] = useState(null);
    const [checkingSession, setCheckingSession] = useState(true);

    const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

    useEffect(() => {
        // Apply saved theme immediately before session check
        const savedTheme = localStorage.getItem('wizechat_theme') || 'dark';
        applyThemePreference(savedTheme);

        const mediaQuery = window.matchMedia?.('(prefers-color-scheme: light)');
        const onSystemThemeChange = () => {
            if ((localStorage.getItem('wizechat_theme') || 'dark') === 'system') {
                applyThemePreference('system');
            }
        };
        mediaQuery?.addEventListener?.('change', onSystemThemeChange);

        const verifyStoredSession = async () => {
            const storedToken = localStorage.getItem('wizechat_token');
            const storedUser = localStorage.getItem('wizechat_user');

            if (!storedToken || !storedUser) {
                setCheckingSession(false);
                return;
            }

            try {
                const res = await fetch(`${API_BASE}/api/auth/me`, {
                    headers: { Authorization: `Bearer ${storedToken}` }
                });
                const data = await res.json();
                if (res.ok && data.success && data.user) {
                    setToken(storedToken);
                    setUser(data.user);
                    localStorage.setItem('wizechat_user', JSON.stringify(data.user));
                } else {
                    localStorage.removeItem('wizechat_token');
                    localStorage.removeItem('wizechat_user');
                }
            } catch {
                // If network is temporarily unreachable, fall back to cached session
                try {
                    setToken(storedToken);
                    setUser(JSON.parse(storedUser));
                } catch {
                    localStorage.removeItem('wizechat_token');
                    localStorage.removeItem('wizechat_user');
                }
            } finally {
                setCheckingSession(false);
            }
        };

        verifyStoredSession();
        return () => mediaQuery?.removeEventListener?.('change', onSystemThemeChange);
    }, [API_BASE]);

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
                    await deferredPrompt.userChoice;
                    deferredPrompt = null;
                    installBtn.style.display = 'none';
                };
            }
        };
        window.addEventListener('beforeinstallprompt', handler);
        return () => window.removeEventListener('beforeinstallprompt', handler);
    }, []);

    const handleLoginSuccess = (userData, jwtToken) => {
        setUser(userData);
        setToken(jwtToken);
    };

    const handleUserUpdated = (updatedUser, newToken = null) => {
        setUser(prev => {
            const merged = { ...(prev || {}), ...updatedUser };
            localStorage.setItem('wizechat_user', JSON.stringify(merged));
            return merged;
        });
        if (newToken) {
            localStorage.setItem('wizechat_token', newToken);
            setToken(newToken);
        }
    };

    const handleLogout = async () => {
        const storedToken = localStorage.getItem('wizechat_token');
        if (storedToken) {
            try {
                await fetch(`${API_BASE}/api/auth/logout`, {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${storedToken}` }
                });
            } catch (e) {
                console.error(e);
            }
        }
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
                <Dashboard
                    user={user}
                    token={token}
                    onLogout={handleLogout}
                    onUserUpdated={handleUserUpdated}
                />
            )}
        </>
    );
}