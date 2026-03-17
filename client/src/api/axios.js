import axios from 'axios';

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5001',
    headers: {
        'Content-Type': 'application/json'
    },
    // Required so the browser sends the httpOnly auth cookie on every request
    // and so the server's Set-Cookie header is accepted cross-origin.
    withCredentials: true
});

// Redirect to login on token expiry or missing auth.
// 401 = token invalid/expired  (jwt.verify failed → "Unauthorized!")
// 403 + "No token provided!" = cookie is missing entirely (user's session
//       pre-dates the httpOnly cookie migration, or browser cleared cookies)
//
// We do NOT redirect on generic 403 "Require Admin Role!" — that's an
// authorisation failure for a logged-in user, not a missing session.
api.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response) {
            const { status, data } = error.response;
            if (status === 401 || (status === 403 && data?.message === 'No token provided!')) {
                localStorage.removeItem('user');
                window.location.href = '/login';
            }
        }
        return Promise.reject(error);
    }
);

export default api;
