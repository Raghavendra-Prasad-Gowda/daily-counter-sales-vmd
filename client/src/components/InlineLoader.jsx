/**
 * In-page loading indicator — the bouncing 🥛 used by the Dashboard, Reports and Sales Breakdown pages.
 * Use it for a section that is loading inside a page; `PageLoader` is the full-screen version.
 */
const InlineLoader = ({ message = 'Loading…', className = 'py-12' }) => (
    <div role="status" className={`flex flex-col items-center justify-center gap-4 ${className}`}>
        <span className="text-5xl animate-bounce" aria-hidden="true">🥛</span>
        <p className="text-blue-700 font-semibold tracking-wide">{message}</p>
    </div>
);

export default InlineLoader;
