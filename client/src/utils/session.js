/** Stores the token the server issued in place of this session's one (axios sends whatever is stored). */
export function keepSession(token) {
    if (token) localStorage.setItem('token', token);
}
