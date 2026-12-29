import { useState, useEffect, useCallback, useRef } from 'react';
import { AlertCircle, ChevronRight, User } from 'lucide-react';
import api from '../api/axios';
import Notification from './Notification';
import DateRangePicker from './DateRangePicker';
import InlineLoader from './InlineLoader';
import Pagination from './Pagination';
import { formatRupees } from '../utils/constants';
import { getIndiaDate, getMonthStart, formatShortDate } from '../utils/dateUtils';

const PAGE_SIZE = 25;
const TH = 'px-3 md:px-4 py-3 text-xs font-bold text-blue-800 uppercase tracking-wide';

// Credit given minus recovered, in whole paise so no floating-point residue is carried.
const balanceOf = ({ credit_given: given, recovered }) => (Math.round(given * 100) - Math.round(recovered * 100)) / 100;
const signedRupees = (value) => `${value < 0 ? '−' : ''}${formatRupees(Math.abs(value))}`;
const balanceTone = (value) => (value > 0 ? 'text-red-600' : 'text-green-600');
const percentRecovered = ({ credit_given: given, recovered }) => (given > 0 ? `${Math.round((recovered / given) * 100)}%` : '—');
const NUM = 'px-3 md:px-4 py-3 text-sm text-right whitespace-nowrap';

// How much of the credit came back, as a bar (full at 100% and beyond).
const RecoveredBar = ({ row }) => (
    <svg aria-hidden="true" viewBox="0 0 100 6" preserveAspectRatio="none" className="block ml-auto mt-1 h-1.5 w-16 md:w-24 rounded-full bg-gray-200">
        <rect height="6" width={row.credit_given > 0 ? Math.min((row.recovered / row.credit_given) * 100, 100) : 0} className="fill-green-500" />
    </svg>
);

const AmountCells = ({ row }) => (
    <>
        <td className={`${NUM} font-semibold text-red-600`}>{formatRupees(row.credit_given)}</td>
        <td className={`${NUM} font-semibold text-green-600`}>{formatRupees(row.recovered)}</td>
        <td className={NUM}>
            <span className="font-semibold">{percentRecovered(row)}</span>
            <RecoveredBar row={row} />
        </td>
        <td className={`${NUM} font-semibold ${balanceTone(balanceOf(row))}`}>{signedRupees(balanceOf(row))}</td>
    </>
);

const Card = ({ label, value, tone = 'text-gray-900' }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-5">
        <p className="text-sm font-medium text-gray-500">{label}</p>
        <p className={`text-2xl md:text-3xl font-extrabold mt-1 ${tone}`}>{value}</p>
    </div>
);

/**
 * Customer credit report: every credit given and payment recovered between two dates — who gave credit to
 * whom, with products, quantities and notes, and what was recovered.
 * Admin opens on today only; a salesperson on the month so far (1st of this India month → today). The range can be changed.
 * Admin (default): a per-salesperson summary with a total row (click a name to filter; one person shows cards instead) and an "added by" filter.
 * `salesperson`: the caller's own entries only (the server enforces it), with no summary,
 * "added by" filter or column; pass the salesperson endpoint as `endpoint`.
 */
const CustomerCreditReport = ({ endpoint = '/api/customers/report', salesperson = false }) => {
    const today = getIndiaDate();
    const [fromDate, setFromDate] = useState(salesperson ? getMonthStart() : today);
    const [toDate, setToDate] = useState(today);
    const [createdBy, setCreatedBy] = useState('');
    const [page, setPage] = useState(1);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [notification, setNotification] = useState(null);

    const latest = useRef(0); // only the newest request may update the screen

    const fetchReport = useCallback(async () => {
        const mine = ++latest.current;
        setLoading(true);
        try {
            const res = await api.get(endpoint, {
                params: { from: fromDate, to: toDate, page, limit: PAGE_SIZE, ...(createdBy && { created_by: createdBy }) },
            });
            if (mine !== latest.current) return;
            setData(res.data);
            // The server clamps a page past the end (e.g. after narrowing the range); follow it.
            if (res.data.pagination && res.data.pagination.page !== page) setPage(res.data.pagination.page);
        } catch (err) {
            if (mine !== latest.current) return;
            setData(null);
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load the report. Please try again.' });
        } finally {
            if (mine === latest.current) setLoading(false);
        }
    }, [endpoint, fromDate, toDate, createdBy, page]);

    useEffect(() => {
        fetchReport();
    }, [fetchReport]);

    const changeRange = (from, to) => { setFromDate(from); setToDate(to); setPage(1); };
    const changePerson = (id) => { setCreatedBy(id); setPage(1); };

    const rows = data?.rows || [];
    const totals = data?.totals || { credit_given: 0, recovered: 0, entries: 0 };
    const people = data?.filter_options?.users || [];
    const byPerson = data?.by_person || [];
    // Everyone: the table carries the totals. One person (or no breakdown): the cards do. Never both.
    const showTable = !salesperson && !createdBy && byPerson.length > 0;
    const selectedName = people.find((u) => String(u.id) === createdBy)?.name;
    const empty = !loading && data !== null && totals.entries === 0;

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            <div className="bg-slate-50/80 rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 space-y-4">
                <DateRangePicker fromDate={fromDate} toDate={toDate} maxDate={today} onChange={changeRange} />
                {!salesperson && (
                <div className="flex flex-wrap items-center gap-2">
                    <User className="w-4 h-4 text-gray-400" />
                    <label htmlFor="credit-report-person" className="text-sm font-medium text-gray-600">Added by:</label>
                    <select id="credit-report-person" value={createdBy} onChange={(e) => changePerson(e.target.value)}
                        className="bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px] text-gray-700 font-medium">
                        <option value="">Everyone</option>
                        {people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                </div>
                )}
                {salesperson && (
                    <p className="text-sm text-gray-600">
                        {fromDate === toDate ? formatShortDate(fromDate) : `${formatShortDate(fromDate)} — ${formatShortDate(toDate)}`}
                        {' · '}<span className="font-semibold text-blue-800">Your entries</span>
                    </p>
                )}
            </div>

            {loading && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-md">
                    <InlineLoader message="Loading report…" className="py-16" />
                </div>
            )}

            {empty && (
                <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <AlertCircle className="w-10 h-10 mb-2" />
                    <p className="text-lg font-medium">No credit given or payments received{salesperson ? ' by you' : (selectedName ? ` by ${selectedName}` : '')} in this period.</p>
                </div>
            )}

            {!loading && data !== null && totals.entries > 0 && (
                <>
                    {showTable && (
                        <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
                            <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-4 md:p-5 text-white">
                                <h3 className="text-xl md:text-2xl font-extrabold">Everyone</h3>
                                <p className="text-sm text-blue-100">
                                    {fromDate === toDate ? formatShortDate(fromDate) : `${formatShortDate(fromDate)} — ${formatShortDate(toDate)}`}
                                    {' · '}tap a name to see only their entries
                                </p>
                            </div>
                            <table aria-label="Credit by salesperson" className="min-w-full divide-y divide-gray-200">
                                <thead className="bg-blue-50 border-b border-blue-100">
                                    <tr>
                                        <th className={`${TH} text-left`}>Salesperson</th>
                                        <th className={`${TH} text-right`}>Credit given</th>
                                        <th className={`${TH} text-right`}>Recovered</th>
                                        <th className={`${TH} text-right`}>Recovered %</th>
                                        <th className={`${TH} text-right`}>Balance</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-200">
                                    {byPerson.map((p) => (
                                        <tr key={p.user_id} className="hover:bg-gray-50">
                                            <td className="px-3 md:px-4 py-3 text-sm">
                                                <button type="button" onClick={() => changePerson(String(p.user_id))}
                                                    className="min-h-[44px] flex items-center gap-3 font-semibold text-gray-900 hover:text-blue-700 text-left">
                                                    <span aria-hidden="true" className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-indigo-100 text-indigo-700 font-extrabold uppercase">{p.name.charAt(0)}</span>
                                                    <span className="capitalize">{p.name}</span>
                                                    <ChevronRight aria-hidden="true" className="w-4 h-4 text-gray-400" />
                                                </button>
                                            </td>
                                            <AmountCells row={p} />
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot className="bg-indigo-50 border-t-2 border-indigo-200 font-bold">
                                    <tr>
                                        <th scope="row" className="px-3 md:px-4 py-3 text-sm text-left">Total</th>
                                        <AmountCells row={totals} />
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    )}

                    {createdBy && (
                        <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-blue-600 to-indigo-600 rounded-xl shadow-md p-4 md:p-5 text-white">
                            <div className="flex items-center gap-3 min-w-0">
                                <span aria-hidden="true" className="w-12 h-12 shrink-0 flex items-center justify-center rounded-full bg-white text-indigo-700 text-xl font-extrabold uppercase">
                                    {selectedName?.charAt(0)}
                                </span>
                                <div className="min-w-0">
                                    <h3 className="text-xl md:text-2xl font-extrabold capitalize truncate">{selectedName}</h3>
                                    <p className="text-sm text-blue-100">
                                        {fromDate === toDate ? formatShortDate(fromDate) : `${formatShortDate(fromDate)} — ${formatShortDate(toDate)}`}
                                    </p>
                                </div>
                            </div>
                            <button type="button" onClick={() => changePerson('')} className="min-h-[44px] px-4 rounded-full bg-white/15 hover:bg-white/25 text-sm font-semibold">
                                ← Show everyone
                            </button>
                        </div>
                    )}

                    {!showTable && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <Card label="Credit given" value={formatRupees(totals.credit_given)} tone="text-red-600" />
                        <Card label="Recovered" value={formatRupees(totals.recovered)} tone="text-green-600" />
                        <Card label="Balance" value={signedRupees(balanceOf(totals))} tone={balanceTone(balanceOf(totals))} />
                    </div>
                    )}

                    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
                        <h3 className="px-4 pt-4 text-sm font-bold text-gray-700">All entries</h3>
                        <table className="min-w-full divide-y divide-gray-200 mt-2">
                            <thead className="bg-blue-50 border-b border-blue-100">
                                <tr>
                                    <th className={`${TH} text-left`}>Date</th>
                                    <th className={`${TH} text-left`}>Customer</th>
                                    <th className={`${TH} text-left`}>Type</th>
                                    <th className={`${TH} text-left`}>Products</th>
                                    <th className={`${TH} text-left`}>Note</th>
                                    {!salesperson && <th className={`${TH} text-left`}>Added by</th>}
                                    <th className={`${TH} text-right`}>Amount</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-200">
                                {rows.map((e) => (
                                    <tr key={e.id} className="hover:bg-gray-50">
                                        <td className="px-3 md:px-4 py-3 text-sm whitespace-nowrap">{formatShortDate(e.entry_date)}</td>
                                        <td className="px-3 md:px-4 py-3 text-sm">
                                            <div className="font-medium text-gray-900">{e.customer_name}</div>
                                            {e.customer_mobile && <div className="text-xs text-gray-500">{e.customer_mobile}</div>}
                                        </td>
                                        <td className="px-3 md:px-4 py-3 text-sm whitespace-nowrap">
                                            {e.type === 'PAYMENT' ? 'Recovered' : 'Credit given'}
                                            {e.payment_mode && <span className="ml-1 text-xs text-gray-500">({e.payment_mode})</span>}
                                        </td>
                                        <td className="px-3 md:px-4 py-3 text-sm">
                                            {e.products?.length > 0 ? (
                                                <div className="flex flex-wrap gap-1 min-w-[8rem]">
                                                    {e.products.map((p) => (
                                                        <span key={p.id} className="px-2 py-0.5 text-xs font-medium rounded-full bg-blue-100 text-blue-800 whitespace-nowrap">
                                                            {p.name}{p.quantity != null && <span className="font-semibold"> × {p.quantity}{p.unit ? ` ${p.unit}` : ''}</span>}
                                                        </span>
                                                    ))}
                                                </div>
                                            ) : '—'}
                                        </td>
                                        <td className="px-3 md:px-4 py-3 text-sm whitespace-pre-wrap break-words max-w-xs">{e.note || '—'}</td>
                                        {!salesperson && (
                                            <td className="px-3 md:px-4 py-3 text-sm whitespace-nowrap">
                                                {e.created_by_name ? (
                                                    <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-purple-100 text-purple-800">{e.created_by_name}</span>
                                                ) : '—'}
                                            </td>
                                        )}
                                        <td className={`px-3 md:px-4 py-3 text-sm text-right font-semibold whitespace-nowrap ${e.type === 'PAYMENT' ? 'text-green-600' : 'text-red-600'}`}>
                                            {e.type === 'PAYMENT' ? '−' : '+'}{formatRupees(e.amount)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <Pagination pagination={data.pagination} onPageChange={setPage} noun="entries" />
                </>
            )}
        </div>
    );
};

export default CustomerCreditReport;
