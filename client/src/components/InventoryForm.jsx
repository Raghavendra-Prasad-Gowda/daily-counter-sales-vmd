import React, { useState, useEffect } from 'react';
import api from '../api/axios';
import {
    Save, AlertCircle, CheckCircle, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp,
    GripVertical, IndianRupee, TrendingUp, Lock
} from 'lucide-react';
import { SortableCategoryHeader, SortableProductRow } from './SortableComponents';
import {
    DndContext,
    closestCenter,
    PointerSensor,
    useSensor,
    useSensors,
} from '@dnd-kit/core';
import {
    arrayMove,
    SortableContext,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

const InventoryForm = ({
    date,
    isAggregated = false,
    lockStatus = null,           // day-level lock
    shiftLocked = false,         // shift-level lock (finalized)
    userShift = null,            // the logged-in user's shift object (or null for admin)
    prevShiftFinalized = true,   // false blocks the Finalize button (5AM always true)
    onTotalCalculated = () => { },
    onSave = null,
    enableDragDrop = false,
    hideSaveButton = false,
    onSaveLayout = null,
    showLayoutSaveButton = false,
    renderActionsInBar = false,
    dailyTotal = 0,
    readOnly = false,
    onDirtyChange = () => { }
}) => {
    const [products, setProducts] = useState([]);
    const [inventory, setInventory] = useState({});
    const [openingStocks, setOpeningStocks] = useState({});
    const [rates, setRates] = useState({});
    const [hasRouteReturn, setHasRouteReturn] = useState(false);
    const [isLastShift, setIsLastShift] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [finalizing, setFinalizing] = useState(false);
    const [savingLayout, setSavingLayout] = useState(false);
    const [showSaveConfirm, setShowSaveConfirm] = useState(false);
    const [showFinalizeConfirm, setShowFinalizeConfirm] = useState(false);
    const [showLayoutConfirmation, setShowLayoutConfirmation] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [collapsedCategories, setCollapsedCategories] = useState({});
    const [categoryOrder, setCategoryOrder] = useState([]);
    const [initialDbRowProductIds, setInitialDbRowProductIds] = useState(new Set());
    const [isDirty, setIsDirty] = useState(false);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
    );

    useEffect(() => {
        // Only the newest load may fill the form: switching dates (or StrictMode's double run) leaves an older
        // request in flight, and if it answered last it would overwrite the new date's rates and stock.
        let stale = false;
        const fetchData = async () => {
            setLoading(true);
            try {
                const inventoryUrl = isAggregated
                    ? `/api/inventory/daily/${date}/aggregate`
                    : `/api/inventory/daily/${date}`;

                const [productsRes, ratesRes, inventoryRes] = await Promise.all([
                    api.get('/api/products?active=true'),
                    api.get(`/api/rates?date=${date}`),
                    api.get(inventoryUrl)
                ]);
                if (stale) return;

                const productsData = productsRes.data;
                const ratesData = ratesRes.data;
                const inventoryData = isAggregated ? inventoryRes.data.products || [] : inventoryRes.data;

                const existingProductIds = new Set(inventoryData.map(i => i.product_id));
                setInitialDbRowProductIds(existingProductIds);

                productsData.sort((a, b) => {
                    const catOrderA = a.category?.display_order ?? 999;
                    const catOrderB = b.category?.display_order ?? 999;
                    if (catOrderA !== catOrderB) return catOrderA - catOrderB;
                    return (a.display_order ?? 999) - (b.display_order ?? 999);
                });

                setProducts(productsData);

                const ratesMap = {};
                ratesData.forEach(r => ratesMap[r.product_id] = r);
                setRates(ratesMap);

                // Determine shift capabilities from API response
                if (!isAggregated && inventoryData.length > 0) {
                    setHasRouteReturn(inventoryData[0].has_route_return ?? false);
                    setIsLastShift(inventoryData[0].is_last_shift ?? false);
                } else if (!isAggregated && userShift) {
                    setHasRouteReturn(userShift.display_order > 1 && !(userShift.is_last_shift ?? false));
                    setIsLastShift(userShift.is_last_shift ?? false);
                }

                const initialInventory = {};
                const initialOpeningStocks = {};

                productsData.forEach(p => {
                    const existing = inventoryData.find(i => i.product_id === p.id);
                    if (existing) {
                        initialInventory[p.id] = {
                            stock_received: existing.stock_received ?? '',
                            stock_3pm_received: existing.stock_3pm_received ?? '',
                            route_return: existing.route_return ?? '',
                            night_stock: existing.night_stock ?? ''
                        };
                        if (existing.opening_stock !== null && existing.opening_stock !== undefined) {
                            initialOpeningStocks[p.id] = parseFloat(existing.opening_stock);
                        }
                    } else {
                        initialInventory[p.id] = {
                            stock_received: '',
                            stock_3pm_received: '',
                            route_return: '',
                            night_stock: ''
                        };
                    }
                });
                setInventory(initialInventory);
                setOpeningStocks(initialOpeningStocks);
                setIsDirty(false);
                onDirtyChange(false);
            } catch (err) {
                if (stale) return;
                console.error(err);
                setError('Failed to load data');
            } finally {
                if (!stale) setLoading(false);
            }
        };

        fetchData();
        return () => { stale = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the date or view changes, not on parent callback identity
    }, [date, isAggregated]);

    // Initialize category order
    useEffect(() => {
        if (products.length > 0) {
            const categoryMap = new Map();
            products.forEach(p => {
                const catName = p.category?.name || 'Other';
                if (!categoryMap.has(catName)) {
                    categoryMap.set(catName, p.category?.display_order ?? 999);
                }
            });

            const categories = Array.from(categoryMap.entries())
                .sort((a, b) => a[1] - b[1])
                .map(entry => entry[0]);

            const currentCats = [...categoryOrder].sort().join(',');
            const newCats = [...categories].sort().join(',');

            if (currentCats !== newCats || categoryOrder.length === 0) {
                setCategoryOrder(categories);
            }

            if (Object.keys(collapsedCategories).length === 0) {
                const initial = {};
                categories.forEach((cat, i) => { initial[cat] = i !== 0; });
                setCollapsedCategories(initial);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- seed order/collapse from products only; reading the current values must not re-run it
    }, [products]);

    const handleInputChange = (productId, field, value) => {
        setInventory(prev => ({
            ...prev,
            [productId]: { ...prev[productId], [field]: value }
        }));
        if (!isDirty) {
            setIsDirty(true);
            onDirtyChange(true);
        }
    };

    const toggleCategory = (cat) => setCollapsedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));
    const collapseAll = () => {
        const all = {};
        Object.keys(collapsedCategories).forEach(c => { all[c] = true; });
        setCollapsedCategories(all);
    };
    const expandAll = () => {
        const all = {};
        Object.keys(collapsedCategories).forEach(c => { all[c] = false; });
        setCollapsedCategories(all);
    };

    const calculateRow = (productId, data) => {
        const openingStock = parseFloat(openingStocks[productId]) || 0;
        const received = parseFloat(data.stock_received) || 0;
        const routeReturn = hasRouteReturn ? (parseFloat(data.route_return) || 0) : 0;
        // hasRouteReturn is true only for midday shift — include their 3PM stock
        const stock3pm = hasRouteReturn ? (parseFloat(data.stock_3pm_received) || 0) : 0;
        const nightStock = parseFloat(data.night_stock) || 0;

        const totalFlow = openingStock + received + routeReturn + stock3pm;
        const soldQty = totalFlow - nightStock;

        const rate = rates[productId];
        const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
        // purchase_price is omitted by the API for non-admins — fall back to 0 so totals never become NaN
        const purchasePrice = rate ? (parseFloat(rate.purchase_price) || 0) : 0;
        const totalCost = soldQty * sellingPrice;
        const totalProfit = soldQty * (sellingPrice - purchasePrice);

        return { totalFlow, soldQty, totalCost, sellingPrice, totalProfit };
    };

    const buildItems = () =>
        products
            .map(product => ({
                product_id: product.id,
                stock_received: inventory[product.id]?.stock_received || '',
                stock_3pm_received: inventory[product.id]?.stock_3pm_received || '',
                route_return: inventory[product.id]?.route_return || '',
                night_stock: inventory[product.id]?.night_stock || ''
            }))
            .filter(item =>
                item.stock_received !== '' ||
                item.stock_3pm_received !== '' ||
                item.route_return !== '' ||
                item.night_stock !== '' ||
                initialDbRowProductIds.has(item.product_id)
            );

    // Regular save — saves but does NOT lock the shift
    const executeSave = async () => {
        setSaving(true);
        setError('');
        try {
            await api.post('/api/inventory/daily', {
                date,
                finalize: false,
                items: buildItems()
            });
            setSuccess('Entries saved. You can continue editing until you Finalize.');
            setIsDirty(false);
            onDirtyChange(false);
            setTimeout(() => setSuccess(''), 4000);
            if (onSave) onSave();
        } catch (error) {
            const isTimeout = error.code === 'ECONNABORTED' || error.message?.includes('timeout');
            const rawMsg = (typeof error.response?.data === 'object' && error.response.data?.message) || '';
            setError(isTimeout
                ? 'Server is waking up. Please wait a moment and try again.'
                : (rawMsg || 'Failed to save entries. Please try again.'));
        } finally {
            setSaving(false);
        }
    };

    // Finalize — saves AND locks the shift permanently
    const executeFinalize = async () => {
        setShowFinalizeConfirm(false);
        setFinalizing(true);
        setError('');
        try {
            await api.post('/api/inventory/daily', {
                date,
                finalize: true,
                items: buildItems()
            });
            setSuccess('Entries finalized and submitted! Your shift is now locked.');
            setIsDirty(false);
            onDirtyChange(false);
            setTimeout(() => setSuccess(''), 6000);
            if (onSave) onSave();
        } catch (error) {
            const isTimeout = error.code === 'ECONNABORTED' || error.message?.includes('timeout');
            const rawMsg = (typeof error.response?.data === 'object' && error.response.data?.message) || '';
            setError(isTimeout
                ? 'Server is waking up. Please wait a moment and try again.'
                : (rawMsg || 'Failed to finalize entries. Please try again.'));
        } finally {
            setFinalizing(false);
        }
    };

    useEffect(() => {
        if (!loading && onTotalCalculated) {
            let total = 0;
            let profit = 0;
            products.forEach(product => {
                const data = inventory[product.id] || {};
                const { totalCost, totalProfit } = calculateRow(product.id, data);
                total += totalCost;
                profit += totalProfit;
            });
            onTotalCalculated({ amount: total, profit });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- calculateRow/onTotalCalculated are recreated each render; the listed inputs are what changes the total
    }, [inventory, products, rates, loading, openingStocks, hasRouteReturn]);

    const handleDragEnd = (event) => {
        const { active, over } = event;
        if (!over || active.id === over.id) return;
        const aStr = String(active.id);
        const oStr = String(over.id);
        if (aStr.startsWith('cat-') && oStr.startsWith('cat-')) {
            const oi = categoryOrder.indexOf(aStr.replace('cat-', ''));
            const ni = categoryOrder.indexOf(oStr.replace('cat-', ''));
            if (oi !== -1 && ni !== -1) setCategoryOrder(arrayMove(categoryOrder, oi, ni));
        } else if (aStr.startsWith('prod-') && oStr.startsWith('prod-')) {
            const apid = parseInt(aStr.replace('prod-', ''));
            const opid = parseInt(oStr.replace('prod-', ''));
            const ap = products.find(p => p.id === apid);
            const op = products.find(p => p.id === opid);
            if ((ap?.category?.name || 'Other') === (op?.category?.name || 'Other')) {
                setProducts(prev => {
                    const cat = ap?.category?.name || 'Other';
                    const catPs = prev.filter(p => (p.category?.name || 'Other') === cat);
                    const others = prev.filter(p => (p.category?.name || 'Other') !== cat);
                    return [...others, ...arrayMove(catPs, catPs.findIndex(p => p.id === apid), catPs.findIndex(p => p.id === opid))];
                });
            }
        }
    };

    const saveLayoutOrder = async () => {
        setSavingLayout(true);
        try {
            const categoryOrderData = categoryOrder.map((catName, index) => {
                const product = products.find(p => p.category?.name === catName);
                const catId = product?.category?.id;
                return catId ? { id: catId, display_order: index } : null;
            }).filter(Boolean);

            const productOrderData = [];
            categoryOrder.forEach(catName => {
                products.filter(p => (p.category?.name || 'Other') === catName)
                    .forEach((product, index) => { productOrderData.push({ id: product.id, display_order: index }); });
            });

            await Promise.all([
                api.patch('/api/categories/reorder', { categoryOrders: categoryOrderData }),
                api.patch('/api/products/reorder', { productOrders: productOrderData })
            ]);
            if (onSaveLayout) onSaveLayout();
            return { success: true };
        } catch {
            setError('Failed to save layout order');
            setTimeout(() => setError(''), 3000);
            return { success: false };
        } finally {
            setSavingLayout(false);
            setShowLayoutConfirmation(false);
        }
    };

    if (loading) return (
        <div className="flex flex-col items-center justify-center py-16 gap-4">
            <span className="text-5xl animate-bounce">🥛</span>
            <p className="text-blue-700 font-semibold tracking-wide">Loading inventory data…</p>
        </div>
    );

    // Form is disabled when: day-locked, shift finalized, or readOnly
    const isDisabled = isAggregated || lockStatus?.is_locked || shiftLocked || readOnly;

    const groupedProducts = products.reduce((acc, product) => {
        const category = product.category?.name || 'Other';
        if (!acc[category]) acc[category] = { display_order: product.category?.display_order ?? 999, products: [] };
        acc[category].products.push(product);
        return acc;
    }, {});

    const hasNegativeValues = !isAggregated && products.some(p => {
        const d = inventory[p.id] || {};
        return parseFloat(d.stock_received) < 0 || parseFloat(d.stock_3pm_received) < 0 ||
            parseFloat(d.route_return) < 0 || parseFloat(d.night_stock) < 0;
    });

    // Column count for category header colspan
    // Product + Opening + StockReceived + [3PM Received] + [RouteReturn] + Total + Remaining + Sold + Price + Sales
    // hasRouteReturn is true only for midday: adds 2 extra cols (3PM + Returns)
    const colCount = 8 + (hasRouteReturn ? 2 : 0) + (isAggregated ? 1 : 0); // +1 for profit if aggregated

    // Grand totals over ALL products, regardless of category collapse state
    let gtOpening = 0, gtReceived = 0, gt3pm = 0, gtRouteReturn = 0;
    let gtFlow = 0, gtNightStock = 0, gtSoldQty = 0, gtSales = 0, gtProfit = 0;
    products.forEach(product => {
        const data = inventory[product.id] || {};
        gtOpening += parseFloat(openingStocks[product.id]) || 0;
        gtReceived += parseFloat(data.stock_received) || 0;
        gt3pm += parseFloat(data.stock_3pm_received) || 0;
        gtRouteReturn += parseFloat(data.route_return) || 0;
        const { totalFlow, soldQty, totalCost, totalProfit } = calculateRow(product.id, data);
        gtFlow += totalFlow;
        gtNightStock += parseFloat(data.night_stock) || 0;
        gtSoldQty += soldQty;
        gtSales += totalCost;
        gtProfit += totalProfit;
    });

    // Format login_time (HH:MM) → "5AM" / "12PM" / "3PM"
    const formatShiftTime = (loginTime) => {
        if (!loginTime) return '';
        const [h] = loginTime.split(':').map(Number);
        if (h === 0) return '12AM';
        if (h < 12) return `${h}AM`;
        if (h === 12) return '12PM';
        return `${h - 12}PM`;
    };
    const shiftTimeLabel = userShift ? formatShiftTime(userShift.login_time) : '';

    return (
        <div className="space-y-4">
            {/* Loading / Freeze Overlay — shown while save or finalize is in flight */}
            {(saving || finalizing) && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-2xl px-10 py-8 flex flex-col items-center gap-4">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-gray-700 font-semibold text-base">
                            {finalizing ? 'Finalizing shift…' : 'Saving entries…'}
                        </p>
                    </div>
                </div>
            )}

            {/* Error Overlay */}
            {error && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm" onClick={() => setError('')}>
                    <div className="bg-white rounded-3xl shadow-2xl p-8 mx-4 max-w-sm w-full text-center" onClick={e => e.stopPropagation()}>
                        <div className="mx-auto w-20 h-20 bg-gradient-to-br from-red-400 to-red-600 rounded-full flex items-center justify-center shadow-lg mb-5">
                            <AlertCircle className="w-10 h-10 text-white" strokeWidth={2.5} />
                        </div>
                        <h3 className="text-xl font-bold text-gray-900 mb-2">Something went wrong</h3>
                        <p className="text-gray-500 text-sm mb-6">{error}</p>
                        <button onClick={() => setError('')} className="px-8 py-2.5 bg-red-600 text-white font-semibold rounded-xl hover:bg-red-700 transition-all shadow-md">OK</button>
                    </div>
                </div>
            )}

            {/* Success Overlay */}
            {success && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm" onClick={() => setSuccess('')}>
                    <div className="bg-white rounded-3xl shadow-2xl p-8 mx-4 max-w-sm w-full text-center" onClick={e => e.stopPropagation()}>
                        <div className="mx-auto w-20 h-20 bg-gradient-to-br from-green-400 to-emerald-600 rounded-full flex items-center justify-center shadow-lg mb-5">
                            <CheckCircle className="w-10 h-10 text-white" strokeWidth={2.5} />
                        </div>
                        <h3 className="text-xl font-bold text-gray-900 mb-2">Done!</h3>
                        <p className="text-gray-500 text-sm mb-6">{success}</p>
                        <button onClick={() => setSuccess('')} className="px-8 py-2.5 bg-emerald-600 text-white font-semibold rounded-xl hover:bg-emerald-700 transition-all shadow-md">OK</button>
                    </div>
                </div>
            )}

            <style>{`
                @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
                @keyframes popIn { from { opacity: 0; transform: scale(0.8) translateY(20px); } to { opacity: 1; transform: scale(1) translateY(0); } }
            `}</style>

            {/* Negative value warning */}
            {hasNegativeValues && (
                <div className="bg-orange-50 border-l-4 border-orange-500 p-4 rounded-xl flex items-center gap-3">
                    <AlertCircle className="w-5 h-5 text-orange-500" />
                    <span className="text-sm font-semibold text-orange-700">
                        Negative values detected (marked in red). Please verify before saving.
                    </span>
                </div>
            )}

            {/* Actions bar */}
            {renderActionsInBar && (
                <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-4 -mx-6 -mt-6 mb-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        {/* Totals */}
                        <div className="flex flex-wrap gap-3">
                            <div className="flex items-center gap-4 bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-3 rounded-xl shadow-lg text-white">
                                <div className="p-2 bg-white/20 rounded-lg backdrop-blur-sm">
                                    <IndianRupee className="w-6 h-6 text-white" />
                                </div>
                                <div>
                                    <p className="text-xs font-medium text-blue-100 uppercase tracking-widest">My Shift Sales</p>
                                    <p className="text-2xl font-bold tracking-tight">
                                        {dailyTotal.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }).replace('₹', '')}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Buttons */}
                        <div className="flex flex-wrap gap-2 items-center">
                            <button onClick={expandAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200">
                                <ChevronsDown className="w-4 h-4" /> Expand All
                            </button>
                            <button onClick={collapseAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200">
                                <ChevronsUp className="w-4 h-4" /> Collapse All
                            </button>

                            {!isAggregated && !hideSaveButton && !shiftLocked && (
                                <>
                                    {/* Save (interim, no lock) */}
                                    <button
                                        onClick={() => setShowSaveConfirm(true)}
                                        disabled={saving || isDisabled}
                                        className="flex items-center gap-2 px-5 py-2.5 bg-gray-700 text-white hover:bg-gray-800 rounded-lg font-semibold shadow-md disabled:opacity-50"
                                    >
                                        <Save className="w-4 h-4" />
                                        Save
                                    </button>

                                    {/* Finalize & Submit (saves + locks shift) */}
                                    <button
                                        onClick={() => setShowFinalizeConfirm(true)}
                                        disabled={finalizing || isDisabled || !prevShiftFinalized}
                                        title={!prevShiftFinalized ? 'Previous shift must be finalized first' : undefined}
                                        className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg font-semibold shadow-md disabled:opacity-50"
                                    >
                                        <Lock className="w-4 h-4" />
                                        {finalizing ? 'Finalizing...' : 'Finalize & Submit'}
                                    </button>
                                </>
                            )}

                            {shiftLocked && (
                                <span className="flex items-center gap-2 px-4 py-2.5 bg-green-100 text-green-700 rounded-lg font-medium text-sm border border-green-200">
                                    <CheckCircle className="w-4 h-4" /> Shift Finalized
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Non-bar actions */}
            {!renderActionsInBar && (
                <div className="flex justify-between items-center sticky top-[380px] z-10 bg-white py-4 -mx-4 px-4 rounded-lg shadow-sm border-b border-gray-200">
                    {showLayoutSaveButton && (
                        <button onClick={() => setShowLayoutConfirmation(true)} disabled={savingLayout}
                            className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg font-semibold shadow-md disabled:opacity-50">
                            <Save className="w-5 h-5" /> {savingLayout ? 'Saving Layout...' : 'Save Layout'}
                        </button>
                    )}
                    <div className={`flex gap-2 ${showLayoutSaveButton ? '' : 'ml-auto'}`}>
                        <button onClick={expandAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200">
                            <ChevronsDown className="w-4 h-4" /> Expand All
                        </button>
                        <button onClick={collapseAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200">
                            <ChevronsUp className="w-4 h-4" /> Collapse All
                        </button>
                        {!isAggregated && !hideSaveButton && !shiftLocked && (
                            <>
                                <button onClick={() => setShowSaveConfirm(true)} disabled={saving || isDisabled}
                                    className="flex items-center gap-2 px-5 py-2.5 bg-gray-700 text-white hover:bg-gray-800 rounded-lg font-semibold shadow-md disabled:opacity-50">
                                    <Save className="w-4 h-4" /> Save
                                </button>
                                <button
                                    onClick={() => setShowFinalizeConfirm(true)}
                                    disabled={finalizing || isDisabled || !prevShiftFinalized}
                                    title={!prevShiftFinalized ? 'Previous shift must be finalized first' : undefined}
                                    className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg font-semibold shadow-md disabled:opacity-50">
                                    <Lock className="w-4 h-4" /> {finalizing ? 'Finalizing...' : 'Finalize & Submit'}
                                </button>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* Table */}
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <div className="overflow-x-auto overflow-y-auto max-h-[70vh] bg-white rounded-xl shadow-sm border border-gray-200">
                    <table className="min-w-full text-sm border-separate border-spacing-0">
                        <thead className="sticky top-0 z-10">
                            <tr>
                                <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 w-36 text-xs uppercase tracking-wide sticky left-0 z-30 border-b-2 border-r border-blue-200">
                                    Product
                                </th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                    Opening<br />Stock
                                </th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                    {isLastShift ? '5PM Stock' : (shiftTimeLabel ? `${shiftTimeLabel} Stock` : 'Stock')}<br />Received
                                </th>
                                {hasRouteReturn && (
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                        3PM Stock<br />Received
                                    </th>
                                )}
                                {hasRouteReturn && (
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                        Route Returns
                                    </th>
                                )}
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                    Total
                                </th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                    {isLastShift
                                        ? <>Night<br />Stock</>
                                        : hasRouteReturn
                                            ? <>Midday Stock<br />Remaining</>
                                            : <>Morning Shift<br />Stock Remaining</>}
                                </th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                    Sold Qty
                                </th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                    Price<br />(₹)
                                </th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-blue-200">
                                    Sales<br />(₹)
                                </th>
                            </tr>
                        </thead>
                        <tbody className="bg-white">
                            <SortableContext items={categoryOrder.map(c => `cat-${c}`)} strategy={verticalListSortingStrategy}>
                                {categoryOrder.map(category => {
                                    const categoryData = groupedProducts[category];
                                    if (!categoryData) return null;
                                    const categoryProducts = categoryData.products;
                                    const isCollapsed = collapsedCategories[category];

                                    let catAmount = 0, catProfit = 0, filledCount = 0;
                                    categoryProducts.forEach(product => {
                                        const data = inventory[product.id] || {};
                                        const { totalCost, totalProfit } = calculateRow(product.id, data);
                                        catAmount += totalCost;
                                        catProfit += totalProfit;
                                        if (Object.values(data).some(v => parseFloat(v) > 0)) filledCount++;
                                    });

                                    return (
                                        <React.Fragment key={category}>
                                            <SortableCategoryHeader
                                                category={category}
                                                categoryProducts={categoryProducts}
                                                isCollapsed={isCollapsed}
                                                onToggle={() => toggleCategory(category)}
                                                completionPercentage={categoryProducts.length > 0 ? (filledCount / categoryProducts.length) * 100 : 0}
                                                filledCount={filledCount}
                                                totalCount={categoryProducts.length}
                                                categoryTotalAmount={catAmount}
                                                categoryTotalProfit={catProfit}
                                                isAggregated={isAggregated}
                                                enableDragDrop={enableDragDrop}
                                                sortableId={`cat-${category}`}
                                                colSpan={colCount}
                                            />
                                            {!isCollapsed && (
                                                <SortableContext items={categoryProducts.map(p => `prod-${p.id}`)} strategy={verticalListSortingStrategy}>
                                                    {categoryProducts.map(product => {
                                                        const data = inventory[product.id] || {};
                                                        return (
                                                            <SortableProductRow
                                                                key={product.id}
                                                                product={product}
                                                                sortableId={`prod-${product.id}`}
                                                                data={data}
                                                                openingStock={openingStocks[product.id] ?? null}
                                                                calculateRow={calculateRow}
                                                                handleInputChange={handleInputChange}
                                                                isDisabled={isDisabled}
                                                                isAggregated={isAggregated}
                                                                hasRouteReturn={hasRouteReturn}
                                                                enableDragDrop={enableDragDrop}
                                                            />
                                                        );
                                                    })}
                                                </SortableContext>
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </SortableContext>

                            {/* Grand Total Footer Row */}
                            {products.length > 0 && (
                                <tr className="bg-blue-800 border-t-2 border-blue-400">
                                    <td className="px-2 py-2.5 text-center text-xs font-extrabold text-white uppercase tracking-widest sticky left-0 bg-blue-800 z-[1]">
                                        TOTALS
                                    </td>
                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                        {gtOpening.toFixed(2)}
                                    </td>
                                    {isAggregated ? (
                                        ['stock_5am', 'stock_12pm', 'stock_3pm', 'route_return'].map(field => (
                                            <td key={field} className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                                {products.reduce((s, p) => s + (parseFloat(inventory[p.id]?.[field]) || 0), 0).toFixed(2)}
                                            </td>
                                        ))
                                    ) : (
                                        <>
                                            <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                                {gtReceived.toFixed(2)}
                                            </td>
                                            {hasRouteReturn && (
                                                <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                                    {gt3pm.toFixed(2)}
                                                </td>
                                            )}
                                            {hasRouteReturn && (
                                                <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                                    {gtRouteReturn.toFixed(2)}
                                                </td>
                                            )}
                                        </>
                                    )}
                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-200">
                                        {gtFlow.toFixed(2)}
                                    </td>
                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                        {gtNightStock.toFixed(2)}
                                    </td>
                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-orange-300">
                                        {gtSoldQty.toFixed(2)}
                                    </td>
                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-300">
                                        —
                                    </td>
                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-yellow-300 whitespace-nowrap">
                                        {gtSales.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                    </td>
                                    {isAggregated && (
                                        <td className="px-4 py-2.5 text-center text-xs font-bold text-green-300 whitespace-nowrap">
                                            {gtProfit.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                        </td>
                                    )}
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </DndContext>

            {/* Save Confirmation Modal */}
            {showSaveConfirm && (
                <div className="fixed inset-0 bg-gray-600 bg-opacity-50 h-full w-full z-50 flex items-center justify-center">
                    <div className="relative p-6 border w-96 shadow-xl rounded-xl bg-white">
                        <div className="text-center">
                            <div className="mx-auto w-14 h-14 bg-green-100 rounded-full flex items-center justify-center mb-4">
                                <Save className="w-7 h-7 text-green-600" />
                            </div>
                            <h3 className="text-lg font-bold text-gray-900 mb-2">Save Entries?</h3>
                            <p className="text-sm text-gray-600 mb-6">
                                Your entries will be saved. You can continue editing and save again before finalizing.
                            </p>
                            <button
                                onClick={() => { setShowSaveConfirm(false); executeSave(); }}
                                className="px-4 py-2 bg-green-600 text-white text-base font-semibold rounded-lg w-full shadow-sm hover:bg-green-700 mb-3"
                            >
                                Yes, Save
                            </button>
                            <button
                                onClick={() => setShowSaveConfirm(false)}
                                className="px-4 py-2 bg-gray-100 text-gray-700 text-base font-medium rounded-lg w-full shadow-sm hover:bg-gray-200"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Finalize Confirmation Modal */}
            {showFinalizeConfirm && (
                <div className="fixed inset-0 bg-gray-600 bg-opacity-50 h-full w-full z-50 flex items-center justify-center">
                    <div className="relative p-6 border w-96 shadow-xl rounded-xl bg-white">
                        <div className="text-center">
                            <div className="mx-auto w-14 h-14 bg-blue-100 rounded-full flex items-center justify-center mb-4">
                                <Lock className="w-7 h-7 text-blue-600" />
                            </div>
                            <h3 className="text-lg font-bold text-gray-900 mb-2">Finalize & Submit Shift?</h3>
                            <p className="text-sm text-gray-600 mb-1">
                                This will <strong>lock your shift permanently</strong>. You will not be able to make any changes after submission.
                            </p>
                            <p className="text-xs text-gray-400 mb-6">Only an admin can unlock your shift if you need to make corrections.</p>
                            <button
                                onClick={executeFinalize}
                                className="px-4 py-2 bg-blue-600 text-white text-base font-semibold rounded-lg w-full shadow-sm hover:bg-blue-700 mb-3"
                            >
                                Yes, Finalize & Submit
                            </button>
                            <button
                                onClick={() => setShowFinalizeConfirm(false)}
                                className="px-4 py-2 bg-gray-100 text-gray-700 text-base font-medium rounded-lg w-full shadow-sm hover:bg-gray-200"
                            >
                                Cancel — Keep Editing
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Layout Save Confirmation Modal */}
            {showLayoutConfirmation && (
                <div className="fixed inset-0 bg-gray-600 bg-opacity-50 h-full w-full z-50 flex items-center justify-center">
                    <div className="relative p-5 border w-96 shadow-lg rounded-md bg-white">
                        <div className="mt-3 text-center">
                            <h3 className="text-lg font-medium text-gray-900">Save Layout Changes?</h3>
                            <p className="text-sm text-gray-500 mt-2 mb-4">This will update the category and product order for all users.</p>
                            <button onClick={saveLayoutOrder} disabled={savingLayout}
                                className="px-4 py-2 bg-blue-600 text-white font-medium rounded-md w-full hover:bg-blue-700 disabled:opacity-50 mb-2">
                                {savingLayout ? 'Saving...' : 'Yes, Save Layout'}
                            </button>
                            <button onClick={() => setShowLayoutConfirmation(false)} disabled={savingLayout}
                                className="px-4 py-2 bg-gray-100 text-gray-700 font-medium rounded-md w-full hover:bg-gray-200 disabled:opacity-30">
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default InventoryForm;
