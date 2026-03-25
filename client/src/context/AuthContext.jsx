import { createContext, useState, useEffect, useContext } from 'react';
import api from '../api/axios';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        // Restore session from localStorage on page reload.
        // Check token expiry before restoring — expired tokens cause silent 401s.
        const token = localStorage.getItem('token');
        const savedUser = localStorage.getItem('user');
        if (token && savedUser) {
            try {
                const payload = JSON.parse(atob(token.split('.')[1]));
                const isExpired = payload.exp * 1000 < Date.now();
                if (isExpired) {
                    localStorage.removeItem('token');
                    localStorage.removeItem('user');
                } else {
                    setUser(JSON.parse(savedUser));
                }
            } catch {
                // Malformed token — clear it
                localStorage.removeItem('token');
                localStorage.removeItem('user');
            }
        }
        setLoading(false);
    }, []);

    const login = async (username, password) => {
        try {
            const response = await api.post('/api/auth/login', { username, password });

            const { accessToken, ...userData } = response.data;
            // Store token for the axios request interceptor (Authorization header).
            // Also stored as an httpOnly cookie by the server, but cross-origin
            // cookie policies block that on Safari/Chrome in production.
            localStorage.setItem('token', accessToken);
            localStorage.setItem('user', JSON.stringify(userData));
            setUser(userData);
            return { success: true };
        } catch (error) {
            const isTimeout = error.code === 'ECONNABORTED' || error.message?.includes('timeout');
            return {
                success: false,
                message: isTimeout
                    ? 'Server is waking up. Please wait a moment and try again.'
                    : (error.response?.data?.message || 'Login failed')
            };
        }
    };

    const logout = async () => {
        try {
            // Ask the server to clear the httpOnly cookie
            await api.post('/api/auth/logout');
        } catch {
            // Even if the request fails, clear the local session
        }
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        setUser(null);
    };

    return (
        <AuthContext.Provider value={{ user, login, logout, loading }}>
            {!loading && children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);
