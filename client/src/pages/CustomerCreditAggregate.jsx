import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import { ArrowLeft, BookOpen, Search, X } from 'lucide-react';
import Notification from '../components/Notification';
import InlineLoader from '../components/InlineLoader';
import { formatRupees } from '../utils/constants';
import { balanceTextClass, formatBalance } from '../utils/balance';
import { getIndiaDate, formatDateDisplay, formatShortDate } from '../utils/dateUtils';

const EMPTY = { columns: [], rows: [], totals: { credit_given: 0, recovered: 0, customers: 0, balance_owed: 0 }, total_outstanding: 0, total_advance: 0 };
const MODE_LABELS = { CASH: 'Cash', UPI: 'UPI', BANK: 'Bank' };
const formatProduct = (p) => `${p.name}${p.quantity == null ? '' : ` × ${p.quantity}${p.unit ? ` ${p.unit}` : ''}`}`;

const SUB = 'px-2 py-2 text-[10px] sm:text-[11px] font-bold uppercase tracking-wide text-right whitespace-nowrap border-b border-blue-200';
const NUM = 'px-2 py-2 sm:py-3 text-xs sm:text-sm text-right whitespace-nowrap align-top';
const GROUP = 'border-l border-blue-100';

const Amount = ({ value, tone }) => (value > 0
    ? <span className={`font-semibold ${tone}`}>{formatRupees(value)}</span>
    : <span className="text-gray-300">—</span>);

// The day's credit given minus what was collected; negative when more was collected than given.
const dayBalance = ({ credit_given: given, recovered }) => (Math.round(given * 100) - Math.round(recovered * 100)) / 100;
const signedRupees = (value) => `${value < 0 ? '−' : ''}${formatRupees(Math.abs(value))}`;

/**
 * Admin-only "Aggregated Credit": one day's customer credit split by who recorded it — a column pair
 * (Credit / Collected) per salesperson in shift order plus Admin, a Total pair and what each customer
 * owes at the end of the day. Mirrors the Aggregated (sales) screen.
 */
const CustomerCreditAggregate = () => {
    const today = getIndiaDate();
    const [date, setDate] = useState(today);
    const [data, setData] = useState(EMPTY);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [notification, setNotification] = useState(null);
    const latest = useRef(0);

    const fetchData = useCallback(async () => {
        const call = ++latest.current;
        setLoading(true);
        try {
            const res = await api.get('/api/customers/daily-summary/by-salesperson', { params: { date } });
            if (call === latest.current) setData({ ...EMPTY, ...res.data });
        } catch (err) {
            if (call !== latest.current) return;
            setData(EMPTY);
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load the aggregated credit. Please try again.' });
        } finally {
            if (call === latest.current) setLoading(false);
        }
    }, [date]);

    useEffect(() => { fetchData(); }, [fetchData]);

    // An emptied picker keeps the last date. `max` is not enforced by every browser (iPad Safari lets a
    // future day through), so a future date is turned into today here instead of reaching the server.
    const pickDate = (value) => {
        if (!value) return;
        if (value > today) {
            setDate(today);
            setNotification({ type: 'info', message: "Future dates can't be selected. Showing today instead." });
            return;
        }
        setDate(value);
    };

    const isToday = date === today;
    const owesLabel = isToday ? 'Owes till now' : `Owes till ${formatShortDate(date)}`;
    const { columns, rows, totals, total_outstanding: totalOutstanding, total_advance: totalAdvance } = data;
    const span = 1 + (columns.length + 1) * 2 + 2;
    // Every row of the day is already loaded, so search filters them here (name or mobile).
    const term = search.trim().toLowerCase();
    const shown = term
        ? rows.filter(r => r.name.toLowerCase().includes(term) || (r.mobile || '').toLowerCase().includes(term))
        : rows;

    return (
        <div className="space-y-6">
            <Link to="/customers" className="inline-flex items-center text-sm text-blue-600 hover:text-blue-800">
                <ArrowLeft className="w-4 h-4 mr-1" /> Back to customers
            </Link>

            <div className="bg-slate-50/80 rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 flex flex-col sm:flex-row gap-4 sm:justify-between sm:items-end">
                <div>
                    <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">Aggregated Credit</h2>
                    <p className="text-sm text-gray-500 mt-1">{isToday ? 'Today · ' : ''}{formatDateDisplay(date, { timeZone: 'UTC' })} · credit given and collected by each salesperson</p>
                </div>
                <div className="flex items-end gap-3">
                    <div>
                        <label htmlFor="aggregate-date" className="block text-xs font-semibold text-gray-600 uppercase tracking-wide">Date</label>
                        <input id="aggregate-date" type="date" max={today} value={date}
                            onChange={(e) => pickDate(e.target.value)}
                            className="mt-1 block border border-gray-300 rounded-md shadow-sm p-2 text-sm bg-white" />
                    </div>
                    {!isToday && (
                        <button type="button" onClick={() => setDate(today)}
                            className="px-3 py-2 text-sm font-medium border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50">Today</button>
                    )}
                </div>
            </div>

            {/* ── Per-person tiles + day total (like the aggregated sales banner) ── */}
            <section aria-label="Totals by salesperson" className="bg-gradient-to-r from-blue-600 to-indigo-600 rounded-xl shadow-md p-4 md:p-6 text-white">
                <div className="flex flex-wrap gap-3">
                    {columns.map(c => (
                        <div key={c.key} data-testid={`tile-${c.key}`} className="bg-white/15 rounded-xl px-4 py-3 min-w-[150px] flex-1 sm:flex-none">
                            <p className="text-sm font-semibold">{c.name}{c.is_active === false ? ' (inactive)' : ''}</p>
                            <p className="text-xs text-blue-100 mb-2">{c.shift_name || (c.key === 'admin' ? 'Entries by admins' : 'No shift')}</p>
                            <p className="text-xs text-blue-100">Credit given</p>
                            <p className="text-lg font-bold">{formatRupees(c.credit_given)}</p>
                            <p className="text-xs text-blue-100 mt-1">Collected</p>
                            <p className="text-lg font-bold">{formatRupees(c.recovered)}</p>
                            <p className="text-xs text-blue-100 mt-1">Balance</p>
                            <p className="text-lg font-bold">{signedRupees(dayBalance(c))}</p>
                            <p className="text-[11px] text-blue-100 mt-1">{c.customers} {c.customers === 1 ? 'customer' : 'customers'}</p>
                        </div>
                    ))}
                    <div data-testid="tile-total" className="bg-white text-gray-900 rounded-xl px-4 py-3 min-w-[170px] flex-1 sm:flex-none shadow">
                        <p className="text-sm font-bold text-indigo-700">Total for the day</p>
                        <p className="text-xs text-gray-500 mb-2">{totals.customers} {totals.customers === 1 ? 'customer' : 'customers'}</p>
                        <p className="text-xs text-gray-500">Credit given</p>
                        <p className="text-lg font-extrabold text-red-600">{formatRupees(totals.credit_given)}</p>
                        <p className="text-xs text-gray-500 mt-1">Collected</p>
                        <p className="text-lg font-extrabold text-green-600">{formatRupees(totals.recovered)}</p>
                        <p className="text-xs text-gray-500 mt-1">Balance</p>
                        <p className={`text-lg font-extrabold ${dayBalance(totals) > 0 ? 'text-red-600' : 'text-green-600'}`}>{signedRupees(dayBalance(totals))}</p>
                    </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                    <span>Total outstanding (all customers): <strong>{formatRupees(totalOutstanding)}</strong></span>
                    {totalAdvance > 0 && <span>Advance held: <strong>{formatRupees(totalAdvance)}</strong></span>}
                </div>
            </section>

            {/* ── Search (filters the loaded rows; the totals stay for the whole day) ── */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative w-full sm:max-w-sm">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
                        aria-label="Search customers" placeholder="Search customer name or mobile"
                        className="w-full border border-gray-300 rounded-md pl-9 pr-9 py-2 text-sm bg-white focus:ring-blue-500 focus:border-blue-500" />
                    {search && (
                        <button type="button" onClick={() => setSearch('')} aria-label="Clear search"
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600">
                            <X className="w-4 h-4" />
                        </button>
                    )}
                </div>
                {term && !loading && (
                    <p className="text-sm text-gray-500" role="status">{shown.length} of {rows.length} customers match</p>
                )}
            </div>

            {/* ── Customer × salesperson table ── */}
            {/* Scrolls inside its own card both ways: headings stay on top, the totals row at the bottom, the Customer column on the left. */}
            <div data-testid="aggregate-scroll" className="relative bg-white rounded-xl shadow-sm border border-gray-200 overflow-auto max-h-[70vh]">
                <table className="min-w-full" aria-label="Credit by customer and salesperson">
                    <thead className="bg-blue-50 text-blue-800 sticky top-0 z-20">
                        <tr>
                            <th rowSpan={2} className="px-3 py-2 text-left text-xs font-bold uppercase tracking-wide sticky left-0 bg-blue-50 z-30 border-b border-blue-200 align-bottom">Customer</th>
                            {columns.map(c => (
                                <th key={c.key} colSpan={2} className={`px-2 pt-2 text-center text-xs font-bold ${GROUP}`}>
                                    {c.name}{c.shift_name && <span className="block text-[10px] font-medium text-blue-600">{c.shift_name}</span>}
                                </th>
                            ))}
                            <th colSpan={2} className={`px-2 pt-2 text-center text-xs font-extrabold bg-indigo-50 text-indigo-800 ${GROUP}`}>Total</th>
                            <th rowSpan={2} className={`px-3 py-2 text-right text-xs font-bold uppercase tracking-wide border-b border-blue-200 align-bottom ${GROUP}`}>{owesLabel}</th>
                            <th rowSpan={2} className="px-2 py-2 text-xs font-bold border-b border-blue-200 align-bottom"><span className="sr-only">Ledger</span></th>
                        </tr>
                        <tr>
                            {[...columns, { key: 'total' }].map(c => [
                                <th key={`${c.key}-cr`} className={`${SUB} ${GROUP} ${c.key === 'total' ? 'bg-indigo-50' : ''}`}>Credit</th>,
                                <th key={`${c.key}-col`} className={`${SUB} ${c.key === 'total' ? 'bg-indigo-50' : ''}`}>Collected</th>,
                            ])}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {loading && <tr><td colSpan={span}><InlineLoader message="Loading credit…" /></td></tr>}
                        {!loading && rows.length === 0 && (
                            <tr><td colSpan={span} className="px-6 py-8 text-center text-gray-500">No credit given or payments collected on this day</td></tr>
                        )}
                        {!loading && rows.length > 0 && shown.length === 0 && (
                            <tr><td colSpan={span} className="px-6 py-8 text-center text-gray-500">No customer matches “{search.trim()}”</td></tr>
                        )}
                        {!loading && shown.map(r => (
                            <tr key={r.customer_id} className="hover:bg-gray-50">
                                <td className="px-3 py-2 sm:py-3 text-xs sm:text-sm sticky left-0 bg-white z-10 align-top">
                                    <div className="font-medium text-gray-900 whitespace-nowrap">{r.name}</div>
                                    {r.mobile && <div className="text-[11px] text-gray-500">{r.mobile}</div>}
                                </td>
                                {columns.map(c => {
                                    const cell = r.cells[c.key];
                                    return [
                                        <td key={`${c.key}-cr`} className={`${NUM} ${GROUP}`}>
                                            <Amount value={cell?.credit_given} tone="text-red-600" />
                                            {cell?.products?.length > 0 && (
                                                <div className="text-[10px] text-blue-700 whitespace-normal max-w-[9rem] ml-auto">{cell.products.map(formatProduct).join(', ')}</div>
                                            )}
                                        </td>,
                                        <td key={`${c.key}-col`} className={NUM}>
                                            <Amount value={cell?.recovered} tone="text-green-600" />
                                            {cell?.payment_modes?.length > 0 && (
                                                <div className="text-[10px] text-gray-500">{cell.payment_modes.map(m => MODE_LABELS[m] || m).join(', ')}</div>
                                            )}
                                        </td>,
                                    ];
                                })}
                                <td className={`${NUM} ${GROUP} bg-indigo-50/50`}><Amount value={r.credit_given} tone="text-red-700" /></td>
                                <td className={`${NUM} bg-indigo-50/50`}><Amount value={r.recovered} tone="text-green-700" /></td>
                                <td className={`${NUM} ${GROUP} font-semibold ${balanceTextClass(r.balance_owed)}`}>{formatBalance(r.balance_owed)}</td>
                                <td className="px-2 py-2 sm:py-3 text-center align-top">
                                    <Link to={`/customers/${r.customer_id}`} className="inline-flex text-blue-600 hover:text-blue-900"
                                        title={`Open ledger for ${r.name}`} aria-label={`Open ledger for ${r.name}`}>
                                        <BookOpen className="w-4 h-4" />
                                    </Link>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                    {!loading && rows.length > 0 && (
                        <tfoot className="bg-gray-50 border-t-2 border-gray-200 sticky bottom-0 z-20">
                            <tr>
                                <th scope="row" className="px-3 py-3 text-left text-xs sm:text-sm font-bold text-gray-700 whitespace-nowrap sticky left-0 bg-gray-50 z-30">
                                    Total ({totals.customers} {totals.customers === 1 ? 'customer' : 'customers'})
                                </th>
                                {columns.map(c => [
                                    <td key={`${c.key}-cr`} className={`${NUM} ${GROUP} font-bold text-red-600`}>{formatRupees(c.credit_given)}</td>,
                                    <td key={`${c.key}-col`} className={`${NUM} font-bold text-green-600`}>{formatRupees(c.recovered)}</td>,
                                ])}
                                <td className={`${NUM} ${GROUP} font-extrabold text-red-700 bg-indigo-50`}>{formatRupees(totals.credit_given)}</td>
                                <td className={`${NUM} font-extrabold text-green-700 bg-indigo-50`}>{formatRupees(totals.recovered)}</td>
                                {/* No total for Owes till: balances are cumulative and advances are kept apart, so a sum reads wrongly. */}
                                <td className={`${NUM} ${GROUP}`} />
                                <td />
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>

            {notification && <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />}
        </div>
    );
};

export default CustomerCreditAggregate;
