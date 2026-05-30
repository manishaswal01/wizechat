import { createContext, useContext, useState, useEffect } from "react";

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [token, setToken] = useState(null);

    useEffect(() => {
        const t = localStorage.getItem("wizechat_token");
        const u = localStorage.getItem("wizechat_user");

        if (t && u) {
            setToken(t);
            setUser(JSON.parse(u));
        }
    }, []);

    const login = (user, token) => {
        setUser(user);
        setToken(token);
        localStorage.setItem("wizechat_token", token);
        localStorage.setItem("wizechat_user", JSON.stringify(user));
    };

    const logout = () => {
        setUser(null);
        setToken(null);
        localStorage.clear();
    };

    return (
        <AuthContext.Provider value={{ user, token, login, logout }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);