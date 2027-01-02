import { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import { useLatestRequest } from '../utils/useLatestRequest';
import { Calendar, AlertCircle, User } from 'lucide-react';
import { getIndiaDate, getIndiaMinutesOfDay } from '../utils/dateUtils';
import PageHeader from '../components/PageHeader';
import { errorMessage } from '../utils/apiError';
import DaySummary from '../components/breakdown/DaySummary';
import ShiftCard from '../components/breakdown/ShiftCard';
import { salesIn } from '../utils/breakdownMath';

const SalespersonBreakdown = () => {
    const today = getIndiaDate();
    const [selectedDate, setSelectedDate] = useState(today);

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    const [shiftMeta, setShiftMeta] = useState([]);
    const [products, setProducts] = useState([]);

    // Salesperson filter
    const [users, setUsers] = useState([]);
    const [selectedUserId, setSelectedUserId] = useState('');

    // Per-table collapse state: { [shiftId]: { [catName]: bool } }
    const [collapsedByTable, setCollapsedByTable] = useState({});

    useEffect(() => {
        api.get('/api/users')
            .then(res => {
                const nonAdmins = (res.data || []).filter(u => u.role !== 'admin');
                setUsers(nonAdmins);

                // Preselect whoever works the shift that is on now (India time):
                // 5:00–10:00 → first shift, 10:01–15:00 → second, otherwise the last shift.
                const totalMins = getIndiaMinutesOfDay();
                const isOnNow = (shift) => {
                    if (!shift) return false;
                    if (totalMins >= 300 && totalMins <= 600) return shift.display_order === 1;
                    if (totalMins >= 601 && totalMins <= 900) return shift.display_order === 2;
                    return shift.is_last_shift;
                };
                const onShift = nonAdmins.find(u => u.is_active !== false && isOnNow(u.shift));
                if (onShift) setSelectedUserId(String(onShift.id));
            })
            .catch(() => setUsers([]));
    }, []);

    const startRequest = useLatestRequest();

    const fetchDay = useCallback(async (date, userId) => {
        const isLatest = startRequest();
        setLoading(true); setError(null);
        try {
            const params = userId ? `?userId=${userId}` : '';
            const res = await api.get(`/api/inventory/daily/${date}/aggregate${params}`);
            if (!isLatest()) return;
            setShiftMeta(res.data.shifts || []);
            setProducts(res.data.products || []);
        } catch (err) {
            if (!isLatest()) return;
            setError(errorMessage(err, 'Failed to load data.'));
            setShiftMeta([]); setProducts([]);
        } finally { if (isLatest()) setLoading(false); }
    }, [startRequest]);

    useEffect(() => {
        setCollapsedByTable({});
        fetchDay(selectedDate, selectedUserId);
    }, [selectedDate, selectedUserId, fetchDay]);

    // ── Collapse helpers ─────────────────────────────────────────────────────
    const getCatCollapsed = (tableKey, catName, catIdx) => {
        const s = collapsedByTable[tableKey];
        if (s && catName in s) return s[catName];
        return catIdx !== 0;
    };

    // Flip the category's CURRENT state. Categories after the first start collapsed by default
    // (see getCatCollapsed), so the toggle must start from that default, not from "undefined".
    const toggleCat = (tableKey, cat, catIdx) =>
        setCollapsedByTable(prev => {
            const s = prev[tableKey];
            const current = s && cat in s ? s[cat] : catIdx !== 0;
            return { ...prev, [tableKey]: { ...(s || {}), [cat]: !current } };
        });

    const expandAllTable = (tableKey, cats) =>
        setCollapsedByTable(prev => ({
            ...prev,
            [tableKey]: Object.fromEntries(cats.map(c => [c, false]))
        }));

    const collapseAllTable = (tableKey, cats) =>
        setCollapsedByTable(prev => ({
            ...prev,
            [tableKey]: Object.fromEntries(cats.map(c => [c, true]))
        }));

    // ── Derived state ────────────────────────────────────────────────────────
    // If a salesperson is selected, only show shifts they participated in
    const visibleShiftEntries = shiftMeta
        .map((s, i) => [s, i])
        .filter(([s]) => !selectedUserId || (s.user_names && s.user_names.length > 0));

    const shiftSums = visibleShiftEntries.map(([, shiftIdx]) => salesIn(products, shiftIdx));
    const totalSales = shiftSums.reduce((sum, shift) => sum + shift.sales, 0);
    const totalProfit = shiftSums.reduce((sum, shift) => sum + shift.profit, 0);

    const selectedUserName = selectedUserId
        ? users.find(u => String(u.id) === String(selectedUserId))?.username || 'Selected User'
        : null;

    const hasData = products.length > 0 && visibleShiftEntries.length > 0;

    const displayLabel = new Date(selectedDate + 'T00:00:00').toLocaleDateString(undefined, {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    });

    return (
        <div className="space-y-6">
            {/* ── Page header ─────────────────────────────────────────────── */}
            <PageHeader title="Sales Breakdown by Shift" subtitle="Select a date and salesperson to view their exact entries" />

            {/* ── Filters ─────────────────────────────────────────────────── */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-5 flex flex-col gap-4">
                <div className="flex flex-col md:flex-row md:items-center gap-4 w-full flex-wrap">
                    {/* Single date picker */}
                    <div className="flex items-center gap-3">
                        <Calendar className="w-4 h-4 text-gray-400" />
                        <span className="text-sm font-medium text-gray-600">Date:</span>
                        <div className="flex items-center bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px]">
                            <input
                                type="date"
                                aria-label="Breakdown date"
                                value={selectedDate}
                                max={today}
                                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                                className="outline-none text-gray-700 font-medium touch-manipulation"
                            />
                        </div>
                    </div>

                    {/* Salesperson selector */}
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
                                <option value="">All Salespersons</option>
                                {users.map(u => (
                                    <option key={u.id} value={u.id}>{u.username}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* Active filter badge */}
                    <div className="flex items-center gap-2 p-1.5 bg-blue-50/80 rounded-full px-4 border border-blue-100 min-h-[44px]">
                        <span className="text-sm font-medium text-blue-600">
                            {selectedUserName ? `${selectedUserName} •` : 'All •'}
                        </span>
                        <span className="text-sm font-bold text-blue-800">{displayLabel}</span>
                    </div>
                </div>
            </div>

            {/* ── Loading / error / empty ──────────────────────────────────── */}
            {loading && (
                <div className="flex flex-col items-center justify-center py-20 gap-4 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <span className="text-5xl animate-bounce">🥛</span>
                    <p className="text-blue-700 font-semibold tracking-wide">Loading…</p>
                </div>
            )}
            {!loading && error && (
                <div className="flex items-center gap-2 p-6 text-red-600 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <AlertCircle className="w-5 h-5" /><span>{error}</span>
                </div>
            )}
            {!loading && !error && !hasData && (
                <div className="flex flex-col items-center justify-center py-20 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <AlertCircle className="w-10 h-10 mb-2" />
                    <p className="text-lg font-medium">No data found for this selection.</p>
                </div>
            )}

            {!loading && !error && hasData && (
                <div className="space-y-6">

                    <DaySummary userName={selectedUserName} shiftEntries={visibleShiftEntries} products={products}
                        totalSales={totalSales} totalProfit={totalProfit} />

                    {/* ── Per-shift tables ──────────────────────────────────── */}
                    {visibleShiftEntries.map(([shift, shiftIdx]) => (
                        <ShiftCard key={shift.shift_id} shift={shift} shiftIdx={shiftIdx} products={products}
                            isCollapsed={(cat, catIdx) => getCatCollapsed(shift.shift_id, cat, catIdx)}
                            onToggle={(cat, catIdx) => toggleCat(shift.shift_id, cat, catIdx)}
                            onExpandAll={cats => expandAllTable(shift.shift_id, cats)}
                            onCollapseAll={cats => collapseAllTable(shift.shift_id, cats)} />
                    ))}
                </div>
            )}
        </div>
    );
};

export default SalespersonBreakdown;
