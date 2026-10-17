import { useState, useEffect, useCallback, useRef } from 'react';
import { AlertCircle, User } from 'lucide-react';
import api from '../api/axios';
import Notification from './Notification';
import DateRangePicker from './DateRangePicker';
import InlineLoader from './InlineLoader';
import Pagination from './Pagination';
import { formatRupees } from '../utils/constants';
import { getIndiaDate, formatShortDate } from '../utils/dateUtils';

const PAGE_SIZE = 25;
const TH = 'px-3 md:px-4 py-3 text-xs font-bold text-blue-800 uppercase tracking-wide';

const Card = ({ label, value, tone = 'text-gray-900' }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-5">
        <p className="text-sm font-medium text-gray-500">{label}</p>
        <p className={`text-2xl md:text-3xl font-extrabold mt-1 ${tone}`}>{value}</p>
    </div>
);

const SummaryTable = ({ title, nameHeader, rows, rowKey }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
        <h3 className="px-4 pt-4 text-sm font-bold text-gray-700">{title}</h3>
        <table className="min-w-full divide-y divide-gray-200 mt-2">
            <thead className="bg-blue-50 border-b border-blue-100">
                <tr>
                    <th className={`${TH} text-left`}>{nameHeader}</th>
                    <th className={`${TH} text-right`}>Credit given</th>
                    <th className={`${TH} text-right`}>Recovered</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
                {rows.map((r) => (
                    <tr key={r[rowKey]}>
                        <td className="px-3 md:px-4 py-3 text-sm">
                            <div className="font-medium text-gray-900">{r.name}</div>
                            {r.mobile && <div className="text-xs text-gray-500">{r.mobile}</div>}
                        </td>
                        <td className={`px-3 md:px-4 py-3 text-sm text-right whitespace-nowrap ${r.credit_given > 0 ? 'font-semibold text-red-600' : 'text-gray-400'}`}>
                            {r.credit_given > 0 ? formatRupees(r.credit_given) : '—'}
                        </td>
                        <td className={`px-3 md:px-4 py-3 text-sm text-right whitespace-nowrap ${r.recovered > 0 ? 'font-semibold text-green-600' : 'text-gray-400'}`}>
                            {r.recovered > 0 ? formatRupees(r.recovered) : '—'}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    </div>
);

/**
 * Customer credit report (admin): every credit given and payment recovered between two dates, optionally for
 * one "added by" person — who gave credit to whom, with products, quantities and notes, and what was recovered.
 */
const CustomerCreditReport = () => {
    const today = getIndiaDate();
    const [fromDate, setFromDate] = useState(today);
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
            const res = await api.get('/api/customers/report', {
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
    }, [fromDate, toDate, createdBy, page]);

    useEffect(() => {
        fetchReport();
    }, [fetchReport]);

    const changeRange = (from, to) => { setFromDate(from); setToDate(to); setPage(1); };
    const changePerson = (id) => { setCreatedBy(id); setPage(1); };

    const rows = data?.rows || [];
    const totals = data?.totals || { credit_given: 0, recovered: 0, entries: 0 };
    const people = data?.filter_options?.users || [];
    const selectedName = people.find((u) => String(u.id) === createdBy)?.name;
    const empty = !loading && data !== null && totals.entries === 0;

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            <div className="bg-slate-50/80 rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 space-y-4">
                <DateRangePicker fromDate={fromDate} toDate={toDate} maxDate={today} onChange={changeRange} />
                <div className="flex flex-wrap items-center gap-2">
                    <User className="w-4 h-4 text-gray-400" />
                    <label htmlFor="credit-report-person" className="text-sm font-medium text-gray-600">Added by:</label>
                    <select id="credit-report-person" value={createdBy} onChange={(e) => changePerson(e.target.value)}
                        className="bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px] text-gray-700 font-medium">
                        <option value="">Everyone</option>
                        {people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                </div>
                <p className="text-sm text-gray-600">
                    {fromDate === toDate ? formatShortDate(fromDate) : `${formatShortDate(fromDate)} — ${formatShortDate(toDate)}`}
                    {' · '}<span className="font-semibold text-blue-800">{selectedName || 'Everyone'}</span>
                </p>
            </div>

            {loading && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-md">
                    <InlineLoader message="Loading report…" className="py-16" />
                </div>
            )}

            {empty && (
                <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <AlertCircle className="w-10 h-10 mb-2" />
                    <p className="text-lg font-medium">No credit given or payments received{selectedName ? ` by ${selectedName}` : ''} in this period.</p>
                </div>
            )}

            {!loading && data !== null && totals.entries > 0 && (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <Card label="Credit given" value={formatRupees(totals.credit_given)} tone="text-red-600" />
                        <Card label="Recovered" value={formatRupees(totals.recovered)} tone="text-green-600" />
                        <Card label="Entries" value={totals.entries} />
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <SummaryTable title="By customer" nameHeader="Customer" rows={data.by_customer} rowKey="customer_id" />
                        {data.by_person.length > 1 && (
                            <SummaryTable title="By person" nameHeader="Added by" rows={data.by_person} rowKey="user_id" />
                        )}
                    </div>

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
                                    <th className={`${TH} text-left`}>Added by</th>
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
                                        <td className="px-3 md:px-4 py-3 text-sm whitespace-nowrap">
                                            {e.created_by_name ? (
                                                <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-purple-100 text-purple-800">{e.created_by_name}</span>
                                            ) : '—'}
                                        </td>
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
