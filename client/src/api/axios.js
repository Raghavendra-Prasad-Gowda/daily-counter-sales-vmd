import axios from 'axios';

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5001',
    timeout: 90000,
    headers: {
        'Content-Type': 'application/json'
    },
    // withCredentials sends the httpOnly cookie where browsers allow it.
    // The Authorization header (set below) is the primary mechanism because
    // cross-origin cookie policies (Safari ITP, Chrome Privacy Sandbox) block
    // cookies when frontend (Vercel) and backend (Render) are on different domains.
    withCredentials: true
});

// Attach the JWT as an Authorization header on every request.
api.interceptors.request.use(
    (config) => {
        const token = localStorage.getItem('token');
        if (token) {
            config.headers['Authorization'] = `Bearer ${token}`;
        }
        return config;
    },
    (error) => Promise.reject(error)
);

// Redirect to login when the session is gone or expired.
// 401 = token invalid/expired  (jwt.verify failed → "Unauthorized!")
// 403 + "No token provided!" = token missing entirely
//
// We do NOT redirect on generic 403 "Require Admin Role!" — that's an
// authorisation failure for a legitimately logged-in user.
api.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response) {
            const { status, data } = error.response;
            // A 401 from signing in (wrong password) or from the MFA login steps
            // (wrong code, or the short-lived pending token timed out) is a form
            // error, not a lost session — redirecting would reload the login
            // page and wipe its own message.
            const url = error.config?.url || '';
            const isLoginStep = url.includes('/api/auth/login') || url.includes('/api/auth/mfa/');
            if (!isLoginStep && (status === 401 || (status === 403 && data?.message === 'No token provided!'))) {
                localStorage.removeItem('token');
                localStorage.removeItem('user');
                window.location.href = '/login';
            }
        }
        return Promise.reject(error);
    }
);

export default api;
