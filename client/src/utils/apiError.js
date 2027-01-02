/** The server's own explanation of a failed request, else `fallback`. Never the raw error object. */
export const errorMessage = (err, fallback) => err.response?.data?.message || fallback;
