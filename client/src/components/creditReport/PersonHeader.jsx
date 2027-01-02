

/** Whose entries are shown, with the way back to everyone. */
const PersonHeader = ({ name, range, onClear }) => (
    <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-blue-600 to-indigo-600 rounded-xl shadow-md p-4 md:p-5 text-white">
        <div className="flex items-center gap-3 min-w-0">
            <span aria-hidden="true" className="w-12 h-12 shrink-0 flex items-center justify-center rounded-full bg-white text-indigo-700 text-xl font-extrabold uppercase">
                {name?.charAt(0)}
            </span>
            <div className="min-w-0">
                <h3 className="text-xl md:text-2xl font-extrabold capitalize truncate">{name}</h3>
                <p className="text-sm text-blue-100">
                    {range}
                </p>
            </div>
        </div>
        <button type="button" onClick={onClear} className="min-h-[44px] px-4 rounded-full bg-white/15 hover:bg-white/25 text-sm font-semibold">
            ← Show everyone
        </button>
    </div>
);

export default PersonHeader;
