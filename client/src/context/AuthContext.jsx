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

    // Shared by login() and the MFA steps below — all end at "credentials are
    // now fully proven" and a real session.
    const startSession = (data) => {
        // backupCodes (forced enrollment) is shown once on the login screen and
        // must not be persisted with the user.
        const { accessToken, backupCodes: _backupCodes, ...userData } = data;
        // Store token for the axios request interceptor (Authorization header).
        // Also stored as an httpOnly cookie by the server, but cross-origin
        // cookie policies block that on Safari/Chrome in production.
        localStorage.setItem('token', accessToken);
        localStorage.setItem('user', JSON.stringify(userData));
        setUser(userData);
    };

    const failure = (error, fallback) => {
        const isTimeout = error.code === 'ECONNABORTED' || error.message?.includes('timeout');
        return {
            success: false,
            message: isTimeout
                ? 'Server is waking up. Please wait a moment and try again.'
                : (error.response?.data?.message || fallback)
        };
    };

    const login = async (username, password) => {
        try {
            const response = await api.post('/api/auth/login', { username, password });
            const data = response.data;

            // Password was right but the server paused before issuing a session.
            if (data.mfaVerifyRequired) {
                return { success: false, mfaVerifyRequired: true, mfaToken: data.mfaToken };
            }
            if (data.mfaSetupRequired) {
                return { success: false, mfaSetupRequired: true, mfaToken: data.mfaToken };
            }

            startSession(data);
            return { success: true };
        } catch (error) {
            return failure(error, 'Login failed');
        }
    };

    /** Completes a login that login() paused for MFA on an already-enrolled admin. */
    const verifyMfa = async (mfaToken, code) => {
        try {
            const response = await api.post('/api/auth/mfa/verify', { mfaToken, code });
            startSession(response.data);
            return { success: true };
        } catch (error) {
            return failure(error, 'Verification failed');
        }
    };

    /** Starts a forced first-time enrollment; resolves with the QR code to scan. */
    const setupRequiredMfa = async (mfaToken) => {
        try {
            const response = await api.post('/api/auth/mfa/setup-required', { mfaToken });
            return { success: true, ...response.data };
        } catch (error) {
            return failure(error, 'Failed to start MFA setup. Please log in again.');
        }
    };

    /**
     * Finishes a forced enrollment. Unlike verifyMfa this also returns the new
     * backup codes — the caller shows them once, then calls finishSetup() to
     * enter the app (the session is held back so the codes stay on screen).
     */
    const confirmRequiredMfa = async (mfaToken, code) => {
        try {
            const response = await api.post('/api/auth/mfa/confirm-required', { mfaToken, code });
            const { backupCodes } = response.data;
            return { success: true, backupCodes, session: response.data };
        } catch (error) {
            return failure(error, 'Verification failed');
        }
    };

    /** Enters the app with the session returned by confirmRequiredMfa(). */
    const finishSetup = (session) => startSession(session);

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
        <AuthContext.Provider value={{ user, login, verifyMfa, setupRequiredMfa, confirmRequiredMfa, finishSetup, logout, loading }}>
            {!loading && children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);
