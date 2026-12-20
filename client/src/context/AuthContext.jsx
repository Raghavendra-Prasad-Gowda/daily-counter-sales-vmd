import { createContext, useState, useContext } from 'react';
import api from '../api/axios';

const AuthContext = createContext(null);

// Check token expiry before restoring — expired tokens cause silent 401s.
const restoreSession = () => {
    const token = localStorage.getItem('token');
    const savedUser = localStorage.getItem('user');
    if (!token || !savedUser) return null;
    try {
        const payload = JSON.parse(atob(token.split('.')[1]));
        if (payload.exp * 1000 >= Date.now()) return JSON.parse(savedUser);
    } catch {
        // Malformed token — cleared below
    }
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    return null;
};

export const AuthProvider = ({ children }) => {
    // Restore the session from localStorage synchronously on first render, so
    // no effect has to set state. Expired or malformed tokens are cleared.
    const [user, setUser] = useState(restoreSession);
    const loading = false;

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
        // Clear the local session first: the caller navigates away at once, and a reload before the server
        // answered used to restore the session from the token still in localStorage.
        const token = localStorage.getItem('token');
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        setUser(null);
        try {
            // Ask the server to clear the httpOnly cookie (and audit the logout). The token is passed
            // explicitly because the interceptor no longer finds one in storage.
            await api.post('/api/auth/logout', null, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
        } catch {
            // The local session is already gone; a failed call changes nothing for the user
        }
    };

    return (
        <AuthContext.Provider value={{ user, login, verifyMfa, setupRequiredMfa, confirmRequiredMfa, finishSetup, logout, loading }}>
            {!loading && children}
        </AuthContext.Provider>
    );
};

// The hook lives beside its provider on purpose (imported and mocked app-wide).
// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);
