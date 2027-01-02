/** Full-screen blocker shown while a save is in flight, so nothing can be pressed twice. */
const BusyOverlay = ({ message = 'Processing…', tone = 'text-blue-700' }) => (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm">
        <div className="bg-white rounded-2xl shadow-2xl px-10 py-8 flex flex-col items-center gap-4">
            <span className="text-5xl animate-bounce">🥛</span>
            <p className={`${tone} font-semibold text-base`}>{message}</p>
        </div>
    </div>
);

export default BusyOverlay;
