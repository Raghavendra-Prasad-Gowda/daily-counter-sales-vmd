

/** The day picker, with a way back to today. */
const SummaryDate = ({ date, today, onChange, onFutureDate }) => (
<div className="flex items-end gap-3">
    <div>
        <label htmlFor="summary-date" className="block text-xs font-semibold text-gray-600 uppercase tracking-wide">Date</label>
        <input
            id="summary-date"
            type="date"
            max={today}
            value={date}
            // An emptied picker would send no date; keep the last valid one instead. `max` is not
            // enforced by every browser (iPad Safari), so a future date becomes today here.
            onChange={(e) => {
                const value = e.target.value;
                if (!value) return;
                if (value > today) onFutureDate();
                onChange(value > today ? today : value);
            }}
            className="mt-1 block border border-gray-300 rounded-md shadow-sm p-2 text-sm bg-white"
        />
    </div>
    {date !== today && (
        <button type="button" onClick={() => onChange(today)}
            className="px-3 py-2 text-sm font-medium border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50">
            Today
        </button>
    )}
</div>
);

export default SummaryDate;
