import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../api/axios';
import {
    Calendar, Printer, BarChart3, Users, User, AlertCircle, Wallet, FileText
} from 'lucide-react';
import clsx from 'clsx';
import Notification from '../components/Notification';
import DateRangePicker from '../components/DateRangePicker';
import CustomerCreditReport from '../components/CustomerCreditReport';
import CustomerStatementReport from '../components/CustomerStatementReport';
import { getIndiaDate, getYesterday } from '../utils/dateUtils';
import { formatQty, formatAmount } from '../utils/sheetFormat';

const buildDateLabel = (fromDate, toDate) => {
    if (fromDate === toDate) {
        return new Date(fromDate + 'T00:00:00').toLocaleDateString('en-IN', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
        });
    }
    const f = new Date(fromDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const t = new Date(toDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    return `${f} — ${t}`;
};

// ─── Summary banner ───────────────────────────────────────────────────────────
const SummaryBanner = ({ title, totalSales, totalProfit, meta }) => (
    <div className="bg-gradient-to-r from-blue-700 to-blue-600 rounded-2xl p-6 text-white">
        <h3 className="text-base font-bold mb-4 uppercase tracking-wide">{title}</h3>
        <div className="flex flex-wrap gap-3 md:gap-4">
            <div className="bg-yellow-500 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                <p className="text-sm text-yellow-100 font-medium">Total Sales</p>
                <p className="text-xl font-bold">{formatAmount(totalSales)}</p>
                {meta && <p className="text-xs text-yellow-200 mt-1">{meta}</p>}
            </div>
            <div className="bg-green-600 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                <p className="text-sm text-green-100 font-medium">Total Profit</p>
                <p className="text-xl font-bold">{formatAmount(totalProfit)}</p>
            </div>
        </div>
    </div>
);

// ─── Table components (screen only) ──────────────────────────────────────────
const TableHeader = ({ children }) => (
    <thead className="sticky top-0 z-10">
        <tr>{children}</tr>
    </thead>
);

const Th = ({ children, sticky }) => (
    <th className={clsx(
        'px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200',
        sticky && 'sticky left-0 z-30 w-36'
    )}>
        {children}
    </th>
);

const ThLast = ({ children }) => (
    <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-blue-200 w-24">
        {children}
    </th>
);

const CategoryRow = ({ name, count, catSales, catProfit, colSpan }) => (
    <tr className="bg-gray-100">
        <td
            colSpan={colSpan}
            className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 border-b border-gray-200"
        >
            <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                    <span>{name}</span>
                    <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-normal normal-case">
                        {count} items
                    </span>
                </div>
                <div className="flex flex-wrap gap-2">
                    <span className="text-xs bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full font-semibold normal-case">
                        Sales: {formatAmount(catSales)}
                    </span>
                    <span className="text-xs bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold normal-case">
                        Profit: {formatAmount(catProfit)}
                    </span>
                </div>
            </div>
        </td>
    </tr>
);

// ─── Print-only styles (inline — fully isolated from Tailwind) ────────────────
const P = {
    wrap: { fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '11px', color: '#000', lineHeight: '1.4' },
    hdr: { borderBottom: '2px solid #000', paddingBottom: '7px', marginBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' },
    title: { fontSize: '15px', fontWeight: '700', margin: '0 0 3px 0' },
    sub: { fontSize: '10px', color: '#444', margin: '0' },
    totals: { textAlign: 'right', fontSize: '11px' },
    tbl: { width: '100%', borderCollapse: 'collapse', fontSize: '10px' },
    th: (align = 'center') => ({ padding: '4px 7px', textAlign: align, fontWeight: '700', fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.04em', background: '#e8e8e8', border: '1px solid #aaa' }),
    td: (align = 'center') => ({ padding: '3px 7px', textAlign: align, border: '1px solid #ccc', verticalAlign: 'middle' }),
    catRow: { background: '#f0f0f0', borderTop: '2px solid #555', borderBottom: '1px solid #999' },
    catTd: { padding: '4px 8px', fontWeight: '700', fontSize: '10px', border: '1px solid #aaa', borderLeft: '3px solid #333' },
    foot: { background: '#e8e8e8', borderTop: '2px solid #333', fontWeight: '700' },
    footTd: (align = 'center') => ({ padding: '4px 8px', border: '1px solid #aaa', fontWeight: '700', textAlign: align }),
};

// ─── Print Counter Sales Table ────────────────────────────────────────────────
const PrintCounterReport = ({ data, grouped, dateLabel, isSingleDay }) => {
    if (!data || !grouped.length) return null;
    const cols = isSingleDay ? 7 : 6;
    return (
        <div className="print-only">
            <div style={P.wrap}>
                {/* Header */}
                <div style={P.hdr}>
                    <div>
                        <h1 style={P.title}>Counter Sales Report</h1>
                        <p style={P.sub}>{dateLabel}</p>
                    </div>
                    <div style={P.totals}>
                        <div><strong>Total Sales:</strong> {formatAmount(data.totalAmount)}</div>
                        <div><strong>Total Profit:</strong> {formatAmount(data.totalProfit)}</div>
                    </div>
                </div>

                {/* Table */}
                <table style={P.tbl}>
                    <thead>
                        <tr>
                            <th style={P.th('left')}>Product</th>
                            <th style={P.th()}>Stock Received</th>
                            <th style={P.th()}>Sold Qty</th>
                            {isSingleDay && <th style={P.th()}>Remaining</th>}
                            <th style={P.th()}>Price (₹)</th>
                            <th style={P.th()}>Sales (₹)</th>
                            <th style={P.th()}>Profit (₹)</th>
                        </tr>
                    </thead>
                    <tbody>
                        {grouped.map(cat => {
                            const catSales = cat.items.reduce((s, i) => s + (parseFloat(i.total_sales) || 0), 0);
                            const catProfit = cat.items.reduce((s, i) => s + (parseFloat(i.total_profit) || 0), 0);
                            return (
                                <React.Fragment key={cat.name}>
                                    <tr style={P.catRow}>
                                        <td colSpan={cols} style={P.catTd}>
                                            {cat.name} &nbsp;({cat.items.length} items)
                                            <span style={{ float: 'right', fontWeight: '600', fontSize: '10px' }}>
                                                Sales: {formatAmount(catSales)} &nbsp;|&nbsp; Profit: {formatAmount(catProfit)}
                                            </span>
                                        </td>
                                    </tr>
                                    {cat.items.map((item, idx) => (
                                        <tr key={idx} style={{ background: idx % 2 ? '#fafafa' : '#fff' }}>
                                            <td style={P.td('left')}>
                                                <strong>{item.productType || item.productName}</strong>
                                                {item.unit && <span style={{ color: '#666', fontSize: '9px' }}> ({item.unit})</span>}
                                            </td>
                                            <td style={P.td()}>{formatQty(item.total_flow)}</td>
                                            <td style={{ ...P.td(), fontWeight: '700' }}>{formatQty(item.sold_qty)}</td>
                                            {isSingleDay && <td style={P.td()}>{formatQty(item.night_stock)}</td>}
                                            <td style={P.td()}>{formatQty(item.price)}</td>
                                            <td style={{ ...P.td(), fontWeight: '700' }}>{formatAmount(item.total_sales)}</td>
                                            <td style={P.td()}>{formatAmount(item.total_profit)}</td>
                                        </tr>
                                    ))}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                    <tfoot>
                        <tr style={P.foot}>
                            <td colSpan={isSingleDay ? 5 : 4} style={P.footTd('right')}>GRAND TOTAL</td>
                            <td style={P.footTd()}>{formatAmount(data.totalAmount)}</td>
                            <td style={P.footTd()}>{formatAmount(data.totalProfit)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        </div>
    );
};

// ─── Print Salesperson Table ──────────────────────────────────────────────────
const PrintSalespersonReport = ({ sp, grouped, dateLabel, username }) => {
    if (!sp || !grouped.length) return null;
    return (
        <div className="print-only">
            <div style={P.wrap}>
                {/* Header */}
                <div style={P.hdr}>
                    <div>
                        <h1 style={P.title}>Salesperson Report — {username}</h1>
                        <p style={P.sub}>{dateLabel}</p>
                    </div>
                    <div style={P.totals}>
                        <div><strong>Total Sales:</strong> {formatAmount(sp.totalSales)}</div>
                        <div><strong>Total Profit:</strong> {formatAmount(sp.totalProfit)}</div>
                    </div>
                </div>

                {/* Table */}
                <table style={P.tbl}>
                    <thead>
                        <tr>
                            <th style={P.th('left')}>Product</th>
                            <th style={P.th()}>Sold Qty</th>
                            <th style={P.th()}>Price (₹)</th>
                            <th style={P.th()}>Sales (₹)</th>
                            <th style={P.th()}>Profit (₹)</th>
                        </tr>
                    </thead>
                    <tbody>
                        {grouped.map(cat => {
                            const catSales = cat.products.reduce((s, p) => s + (parseFloat(p.total_sales) || 0), 0);
                            const catProfit = cat.products.reduce((s, p) => s + (parseFloat(p.total_profit) || 0), 0);
                            return (
                                <React.Fragment key={cat.name}>
                                    <tr style={P.catRow}>
                                        <td colSpan={5} style={P.catTd}>
                                            {cat.name} &nbsp;({cat.products.length} items)
                                            <span style={{ float: 'right', fontWeight: '600', fontSize: '10px' }}>
                                                Sales: {formatAmount(catSales)} &nbsp;|&nbsp; Profit: {formatAmount(catProfit)}
                                            </span>
                                        </td>
                                    </tr>
                                    {cat.products.map((p, idx) => (
                                        <tr key={idx} style={{ background: idx % 2 ? '#fafafa' : '#fff' }}>
                                            <td style={P.td('left')}>
                                                <strong>{p.productName}</strong>
                                                {p.unit && <span style={{ color: '#666', fontSize: '9px' }}> ({p.unit})</span>}
                                            </td>
                                            <td style={{ ...P.td(), fontWeight: '700' }}>{formatQty(p.sold_qty)}</td>
                                            <td style={P.td()}>{formatQty(p.price)}</td>
                                            <td style={{ ...P.td(), fontWeight: '700' }}>{formatAmount(p.total_sales)}</td>
                                            <td style={P.td()}>{formatAmount(p.total_profit)}</td>
                                        </tr>
                                    ))}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                    <tfoot>
                        <tr style={P.foot}>
                            <td colSpan={3} style={P.footTd('right')}>GRAND TOTAL</td>
                            <td style={P.footTd()}>{formatAmount(sp.totalSales)}</td>
                            <td style={P.footTd()}>{formatAmount(sp.totalProfit)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        </div>
    );
};

// ─── Counter Sales Report ─────────────────────────────────────────────────────
const CounterSalesReport = () => {
    const yesterday = getYesterday();
    // The Dashboard links here with ?date=; that day may be today, which the picker otherwise stops short of
    const [searchParams] = useSearchParams();
    const linked = searchParams.get('date');
    const linkedDate = /^\d{4}-\d{2}-\d{2}$/.test(linked ?? '') && linked <= getIndiaDate() ? linked : null;
    const maxDate = linkedDate && linkedDate > yesterday ? linkedDate : yesterday;
    const [fromDate, setFromDate] = useState(linkedDate ?? yesterday);
    const [toDate, setToDate] = useState(linkedDate ?? yesterday);
    const [data, setData] = useState(null);
    // Key of the request whose answer is on screen; loading while it differs
    // from the current one (derived, so the effect never sets state synchronously).
    const [loadedKey, setLoadedKey] = useState(null);
    const [notification, setNotification] = useState(null);
    const abortRef = useRef(null);

    const isSingleDay = fromDate === toDate;
    const dateLabel = buildDateLabel(fromDate, toDate);
    const requestKey = `${fromDate}|${toDate}`;
    const loading = loadedKey !== requestKey;

    useEffect(() => {
        if (abortRef.current) abortRef.current.abort();
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        const key = `${fromDate}|${toDate}`;

        const url = fromDate === toDate
            ? `/api/reports/daily/${fromDate}`
            : `/api/reports/daily/${fromDate}/${toDate}`;

        api.get(url, { signal: ctrl.signal })
            .then(res => setData(res.data))
            .catch(err => {
                if (err.name !== 'CanceledError' && err.name !== 'AbortError') {
                    setData(null);
                    setNotification({ type: 'error', message: 'Failed to load report.' });
                }
            })
            .finally(() => { if (!ctrl.signal.aborted) setLoadedKey(key); });

        return () => ctrl.abort();
    }, [fromDate, toDate]);

    const grouped = (() => {
        if (!data?.items) return [];
        const map = {};
        data.items
            .filter(i => (parseFloat(i.sold_qty) || 0) !== 0 || (parseFloat(i.total_sales) || 0) !== 0)
            .forEach(item => {
                const cat = item.category || 'Uncategorised';
                if (!map[cat]) map[cat] = { order: item.category_display_order ?? 999, items: [] };
                map[cat].items.push(item);
            });
        return Object.entries(map)
            .sort((a, b) => a[1].order - b[1].order)
            .map(([name, val]) => ({
                name,
                items: val.items.sort((a, b) => (a.product_display_order ?? 999) - (b.product_display_order ?? 999))
            }))
            .filter(c => c.items.length > 0);
    })();

    const hasData = grouped.length > 0;
    const colCount = isSingleDay ? 7 : 6;

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            {/* ── Screen UI (hidden in print) ── */}
            <div className="no-print space-y-5">
                {/* Controls */}
                <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-5">
                    <div className="flex flex-col md:flex-row md:items-center gap-4 flex-wrap">
                        <DateRangePicker
                            fromDate={fromDate} toDate={toDate} maxDate={maxDate}
                            onChange={(f, t) => { setFromDate(f); setToDate(t); }}
                        />
                        <div className="flex items-center gap-2 px-4 py-2 bg-amber-50 border border-amber-200 rounded-full text-amber-800 text-sm font-medium min-h-[44px]">
                            <Calendar className="w-4 h-4" />
                            {dateLabel}
                        </div>
                        <button
                            onClick={() => window.print()}
                            className="flex items-center gap-2 px-4 py-2 md:py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium text-sm touch-manipulation min-h-[44px] md:ml-auto"
                        >
                            <Printer className="w-4 h-4" /> Print Report
                        </button>
                    </div>
                </div>

                {!loading && hasData && (
                    <SummaryBanner
                        title="Period Summary"
                        totalSales={data.totalAmount}
                        totalProfit={data.totalProfit}
                        meta={isSingleDay ? '1 day' : `${data.days || ''} days`}
                    />
                )}

                {loading && (
                    <div className="flex flex-col items-center justify-center py-16 gap-4 bg-white rounded-2xl border border-gray-200 shadow-md">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-blue-700 font-semibold">Loading report…</p>
                    </div>
                )}

                {!loading && !hasData && data !== null && (
                    <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                        <AlertCircle className="w-10 h-10 mb-2" />
                        <p className="text-lg font-medium">No data found for this period.</p>
                    </div>
                )}

                {!loading && hasData && (
                    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                        <div
                            className="overflow-x-auto overflow-y-auto max-h-[65vh]"
                            style={{ WebkitOverflowScrolling: 'touch' }}
                        >
                            <table className="min-w-full text-sm border-separate border-spacing-0">
                                <TableHeader>
                                    <Th sticky>Product</Th>
                                    <Th>Total Stock<br />Received</Th>
                                    <Th>Sold<br />Qty</Th>
                                    {isSingleDay && <Th>Remaining<br />Stock</Th>}
                                    <Th>Price<br />(₹)</Th>
                                    <Th>Sales<br />(₹)</Th>
                                    <ThLast>Profit<br />(₹)</ThLast>
                                </TableHeader>
                                <tbody className="bg-white">
                                    {grouped.map(cat => {
                                        const catSales = cat.items.reduce((s, i) => s + (parseFloat(i.total_sales) || 0), 0);
                                        const catProfit = cat.items.reduce((s, i) => s + (parseFloat(i.total_profit) || 0), 0);
                                        return (
                                            <React.Fragment key={cat.name}>
                                                <CategoryRow
                                                    name={cat.name}
                                                    count={cat.items.length}
                                                    catSales={catSales}
                                                    catProfit={catProfit}
                                                    colSpan={colCount}
                                                />
                                                {cat.items.map((item, idx) => {
                                                    const sold = parseFloat(item.sold_qty) || 0;
                                                    return (
                                                        <tr key={idx} className="hover:bg-gray-50">
                                                            <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200 text-center">
                                                                <span className="block">{item.productType || item.productName}</span>
                                                                {item.unit && <span className="block text-xs text-gray-500">{item.unit}</span>}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">
                                                                {formatQty(item.total_flow)}
                                                            </td>
                                                            <td className={clsx(
                                                                'px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200',
                                                                sold < 0 ? 'text-red-600' : 'text-orange-700'
                                                            )}>
                                                                {formatQty(item.sold_qty)}
                                                            </td>
                                                            {isSingleDay && (
                                                                <td className="px-4 py-2 text-center text-sm font-bold text-teal-700 bg-teal-50 border-b border-gray-200">
                                                                    {formatQty(item.night_stock)}
                                                                </td>
                                                            )}
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                                                                {formatQty(item.price)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                                                                {formatAmount(item.total_sales)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">
                                                                {formatAmount(item.total_profit)}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </React.Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>

            {/* ── Print-only clean report ── */}
            {!loading && hasData && (
                <PrintCounterReport
                    data={data}
                    grouped={grouped}
                    dateLabel={dateLabel}
                    isSingleDay={isSingleDay}
                />
            )}
        </div>
    );
};

// ─── Salesperson Report ───────────────────────────────────────────────────────
const SalespersonReport = () => {
    const yesterday = getYesterday();
    const [fromDate, setFromDate] = useState(yesterday);
    const [toDate, setToDate] = useState(yesterday);
    const [users, setUsers] = useState([]);
    const [selectedUserId, setSelectedUserId] = useState('');
    const [data, setData] = useState(null);
    const [loadedKey, setLoadedKey] = useState(null);
    const [notification, setNotification] = useState(null);
    const abortRef = useRef(null);

    useEffect(() => {
        api.get('/api/users')
            .then(res => {
                const nonAdmins = (res.data || []).filter(u => u.role !== 'admin');
                setUsers(nonAdmins);
                if (nonAdmins.length > 0) setSelectedUserId(String(nonAdmins[0].id));
            })
            .catch(() => setUsers([]));
    }, []);

    const isSingleDay = fromDate === toDate;
    const dateLabel = buildDateLabel(fromDate, toDate);
    const selectedUser = users.find(u => String(u.id) === selectedUserId);
    const requestKey = `${fromDate}|${toDate}|${selectedUserId}`;
    const loading = Boolean(selectedUserId) && loadedKey !== requestKey;

    useEffect(() => {
        if (!selectedUserId) return;
        if (abortRef.current) abortRef.current.abort();
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        const key = `${fromDate}|${toDate}|${selectedUserId}`;

        api.get(`/api/reports/salespersons/${fromDate}/${toDate}`, { signal: ctrl.signal })
            .then(res => setData(res.data))
            .catch(err => {
                if (err.name !== 'CanceledError' && err.name !== 'AbortError') {
                    setData(null);
                    setNotification({ type: 'error', message: 'Failed to load report.' });
                }
            })
            .finally(() => { if (!ctrl.signal.aborted) setLoadedKey(key); });

        return () => ctrl.abort();
    }, [fromDate, toDate, selectedUserId]);

    const sp = data?.salespersons?.find(s => String(s.userId) === selectedUserId);

    const grouped = (() => {
        if (!sp?.products?.length) return [];
        const map = {};
        sp.products
            .filter(p => (parseFloat(p.sold_qty) || 0) !== 0 || (parseFloat(p.total_sales) || 0) !== 0)
            .forEach(p => {
                const cat = p.category || 'Uncategorised';
                if (!map[cat]) map[cat] = { order: p.category_display_order ?? 999, products: [] };
                map[cat].products.push(p);
            });
        return Object.entries(map)
            .sort((a, b) => a[1].order - b[1].order)
            .map(([name, val]) => ({ name, products: val.products }))
            .filter(c => c.products.length > 0);
    })();

    const hasData = grouped.length > 0;

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            {/* ── Screen UI (hidden in print) ── */}
            <div className="no-print space-y-5">
                {/* Controls */}
                <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-5">
                    <div className="flex flex-col md:flex-row md:items-center gap-4 flex-wrap">
                        <DateRangePicker
                            fromDate={fromDate} toDate={toDate} maxDate={yesterday}
                            onChange={(f, t) => { setFromDate(f); setToDate(t); }}
                        />
                        <div className="flex items-center gap-3">
                            <User className="w-4 h-4 text-gray-400" />
                            <span className="text-sm font-medium text-gray-600">Salesperson:</span>
                            <div className="flex items-center bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px]">
                                <select
                                    aria-label="Salesperson"
                                    value={selectedUserId}
                                    onChange={e => setSelectedUserId(e.target.value)}
                                    className="outline-none text-gray-700 font-medium pr-2 bg-transparent touch-manipulation"
                                >
                                    {users.map(u => (
                                        <option key={u.id} value={u.id}>{u.username}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        {selectedUser && (
                            <div className="flex items-center gap-2 px-4 py-2 bg-blue-50/80 rounded-full border border-blue-100 min-h-[44px]">
                                <span className="text-sm font-medium text-blue-600">{selectedUser.username} •</span>
                                <span className="text-sm font-bold text-blue-800">{dateLabel}</span>
                            </div>
                        )}
                        <button
                            onClick={() => window.print()}
                            className="flex items-center gap-2 px-4 py-2 md:py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium text-sm touch-manipulation min-h-[44px] md:ml-auto"
                        >
                            <Printer className="w-4 h-4" /> Print Report
                        </button>
                    </div>
                </div>

                {!loading && hasData && (
                    <SummaryBanner
                        title={`${selectedUser?.username} — Summary`}
                        totalSales={sp.totalSales}
                        totalProfit={sp.totalProfit}
                        meta={isSingleDay ? '1 day' : `${data?.days || ''} days`}
                    />
                )}

                {loading && (
                    <div className="flex flex-col items-center justify-center py-16 gap-4 bg-white rounded-2xl border border-gray-200 shadow-md">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-blue-700 font-semibold">Loading report…</p>
                    </div>
                )}

                {!loading && !hasData && data !== null && selectedUserId && (
                    <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                        <AlertCircle className="w-10 h-10 mb-2" />
                        <p className="text-lg font-medium">No sales data for {selectedUser?.username}.</p>
                    </div>
                )}

                {!loading && hasData && (
                    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                        <div
                            className="overflow-x-auto overflow-y-auto max-h-[65vh]"
                            style={{ WebkitOverflowScrolling: 'touch' }}
                        >
                            <table className="min-w-full text-sm border-separate border-spacing-0">
                                <TableHeader>
                                    <Th sticky>Product</Th>
                                    <Th>Sold<br />Qty</Th>
                                    <Th>Price<br />(₹)</Th>
                                    <Th>Sales<br />(₹)</Th>
                                    <ThLast>Profit<br />(₹)</ThLast>
                                </TableHeader>
                                <tbody className="bg-white">
                                    {grouped.map(cat => {
                                        const catSales = cat.products.reduce((s, p) => s + (parseFloat(p.total_sales) || 0), 0);
                                        const catProfit = cat.products.reduce((s, p) => s + (parseFloat(p.total_profit) || 0), 0);
                                        return (
                                            <React.Fragment key={cat.name}>
                                                <CategoryRow
                                                    name={cat.name}
                                                    count={cat.products.length}
                                                    catSales={catSales}
                                                    catProfit={catProfit}
                                                    colSpan={5}
                                                />
                                                {cat.products.map((p, idx) => {
                                                    const sold = parseFloat(p.sold_qty) || 0;
                                                    return (
                                                        <tr key={idx} className="hover:bg-gray-50">
                                                            <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200 text-center">
                                                                <span className="block">{p.productName}</span>
                                                                {p.unit && <span className="block text-xs text-gray-500">{p.unit}</span>}
                                                            </td>
                                                            <td className={clsx(
                                                                'px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200',
                                                                sold < 0 ? 'text-red-600' : 'text-orange-700'
                                                            )}>
                                                                {formatQty(p.sold_qty)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                                                                {formatQty(p.price)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                                                                {formatAmount(p.total_sales)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">
                                                                {formatAmount(p.total_profit)}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </React.Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>

            {/* ── Print-only clean report ── */}
            {!loading && hasData && (
                <PrintSalespersonReport
                    sp={sp}
                    grouped={grouped}
                    dateLabel={dateLabel}
                    username={selectedUser?.username}
                />
            )}
        </div>
    );
};

// ─── Main Reports Page ────────────────────────────────────────────────────────
const TABS = [
    { id: 'counter', label: 'Counter Sales Report', icon: BarChart3, description: 'Total sold & sales across all shifts for any date range' },
    { id: 'salesperson', label: 'Salesperson Report', icon: Users, description: 'Individual salesperson sales, earnings & profit' },
    { id: 'customerCredit', label: 'Customer Credit Report', icon: Wallet, description: 'Credit given to customers and amounts recovered, by who added it' },
    { id: 'customerStatement', label: 'Customer Statement', icon: FileText, description: 'One customer\'s ledger for a date range, with running balance' }
];

const Reports = () => {
    const [activeTab, setActiveTab] = useState('counter');

    return (
        <div className="space-y-6">
            {/* Page Header */}
            <div className="no-print bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-2">
                <h2 className="text-3xl font-extrabold text-gray-900">Reports</h2>
                <p className="text-sm text-gray-500">Generate and print sales reports for any date range</p>
            </div>

            {/* Tab Switcher */}
            <div className="no-print">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {TABS.map(tab => {
                        const Icon = tab.icon;
                        const active = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id)}
                                className={clsx(
                                    'flex items-center gap-4 p-4 md:p-5 rounded-xl border-2 text-left transition-all touch-manipulation min-h-[64px]',
                                    active
                                        ? 'border-blue-500 bg-blue-50 shadow-md'
                                        : 'border-gray-200 bg-white hover:border-blue-300 hover:bg-blue-50/50'
                                )}
                            >
                                <div className={clsx(
                                    'w-10 h-10 md:w-11 md:h-11 rounded-xl flex items-center justify-center shrink-0',
                                    active ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500'
                                )}>
                                    <Icon className="w-5 h-5" />
                                </div>
                                <div>
                                    <p className={clsx('font-bold text-sm md:text-base', active ? 'text-blue-800' : 'text-gray-700')}>
                                        {tab.label}
                                    </p>
                                    <p className="text-xs text-gray-500 mt-0.5">{tab.description}</p>
                                </div>
                                {active && <div className="ml-auto w-2 h-2 rounded-full bg-blue-500 shrink-0" />}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Active Report */}
            {activeTab === 'counter' && <CounterSalesReport />}
            {activeTab === 'salesperson' && <SalespersonReport />}
            {activeTab === 'customerCredit' && <CustomerCreditReport />}
            {activeTab === 'customerStatement' && <CustomerStatementReport />}
        </div>
    );
};

export default Reports;
