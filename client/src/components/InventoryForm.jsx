import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import {
    Save, AlertCircle, CheckCircle, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp,
    GripVertical, IndianRupee, TrendingUp
} from 'lucide-react';
import clsx from 'clsx';
import { SortableCategoryHeader, SortableProductRow } from './SortableComponents';
import {
    DndContext,
    closestCenter,
    PointerSensor,
    useSensor,
    useSensors,
    DragOverlay,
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
    lockStatus = null,
    shiftLocked = false,          // new: shift-level lock for salesperson
    userShift = null,             // new: the logged-in user's shift object (or null for admin)
    onTotalCalculated = () => { },
    onSave = null,
    saveButtonText = 'Save Stock Balance',
    confirmTitle = 'Confirm Save',
    confirmMessage = 'Are you sure you want to save the stock balance?',
    enableDragDrop = false,
    hideSaveButton = false,
    onSaveLayout = null,
    showLayoutSaveButton = false,
    renderActionsInBar = false,
    dailyTotal = 0,
    aggregatedProfit = 0,
    readOnly = false,
    onDirtyChange = () => { }
}) => {
    const { user } = useAuth();

    const [products, setProducts] = useState([]);
    const [inventory, setInventory] = useState({});    // productId → { stock_received, route_return, night_stock }
    const [openingStocks, setOpeningStocks] = useState({});
    const [rates, setRates] = useState({});
    const [isLastShift, setIsLastShift] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [savingLayout, setSavingLayout] = useState(false);
    const [showConfirmation, setShowConfirmation] = useState(false);
    const [showLayoutConfirmation, setShowLayoutConfirmation] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [collapsedCategories, setCollapsedCategories] = useState({});
    const [categoryOrder, setCategoryOrder] = useState([]);
    const [initialDbRowProductIds, setInitialDbRowProductIds] = useState(new Set());
    const [activeId, setActiveId] = useState(null);
    const [isDirty, setIsDirty] = useState(false);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
    );

    useEffect(() => {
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

                const productsData = productsRes.data;
                const ratesData = ratesRes.data;
                const inventoryData = inventoryRes.data;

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

                // Determine if this is the last shift from the response
                if (inventoryData.length > 0) {
                    setIsLastShift(inventoryData[0].is_last_shift ?? false);
                } else if (userShift) {
                    setIsLastShift(userShift.is_last_shift ?? false);
                }

                const initialInventory = {};
                const initialOpeningStocks = {};
                productsData.forEach(p => {
                    const existing = inventoryData.find(i => i.product_id === p.id);
                    if (existing) {
                        if (isAggregated) {
                            // Aggregated view uses stock_5am/12pm/3pm fields
                            initialInventory[p.id] = {
                                stock_5am: existing.stock_5am,
                                stock_12pm: existing.stock_12pm,
                                stock_3pm: existing.stock_3pm,
                                route_return: existing.route_return,
                                night_stock: existing.night_stock
                            };
                        } else {
                            // Shift-based view uses stock_received
                            initialInventory[p.id] = {
                                stock_received: existing.stock_received,
                                route_return: existing.route_return !== undefined ? existing.route_return : '',
                                night_stock: existing.night_stock
                            };
                        }
                        if (existing.opening_stock !== null && existing.opening_stock !== undefined) {
                            initialOpeningStocks[p.id] = parseFloat(existing.opening_stock);
                        }
                    } else {
                        if (isAggregated) {
                            initialInventory[p.id] = {
                                stock_5am: '', stock_12pm: '', stock_3pm: '',
                                route_return: '', night_stock: ''
                            };
                        } else {
                            initialInventory[p.id] = {
                                stock_received: '',
                                route_return: '',
                                night_stock: ''
                            };
                        }
                    }
                });
                setInventory(initialInventory);
                setOpeningStocks(initialOpeningStocks);
                setIsDirty(false);
                onDirtyChange(false);
            } catch (err) {
                console.error(err);
                setError('Failed to load data');
            } finally {
                setLoading(false);
            }
        };

        fetchData();
    }, [date, isAggregated]);

    // Initialize category order from products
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
                const initialCollapsedState = {};
                categories.forEach((cat, index) => {
                    initialCollapsedState[cat] = index !== 0;
                });
                setCollapsedCategories(initialCollapsedState);
            }
        }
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

    const toggleCategory = (categoryName) => {
        setCollapsedCategories(prev => ({ ...prev, [categoryName]: !prev[categoryName] }));
    };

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

    /**
     * calculateRow — works for both shift view and aggregated view.
     * Shift view:   opening + stock_received + [route_return if last] - night_stock
     * Aggregated:   opening + 5am + 12pm + 3pm + returns - night_stock
     */
    const calculateRow = (productId, data) => {
        const openingStock = parseFloat(openingStocks[productId]) || 0;
        let totalFlow, soldQty;

        if (isAggregated) {
            const s5 = parseFloat(data.stock_5am) || 0;
            const s12 = parseFloat(data.stock_12pm) || 0;
            const s3 = parseFloat(data.stock_3pm) || 0;
            const rr = parseFloat(data.route_return) || 0;
            const ns = parseFloat(data.night_stock) || 0;
            totalFlow = openingStock + s5 + s12 + s3 + rr;
            soldQty = totalFlow - ns;
        } else {
            const received = parseFloat(data.stock_received) || 0;
            const routeReturn = isLastShift ? (parseFloat(data.route_return) || 0) : 0;
            const nightStock = parseFloat(data.night_stock) || 0;
            totalFlow = openingStock + received + routeReturn;
            soldQty = totalFlow - nightStock;
        }

        const rate = rates[productId];
        const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
        const purchasePrice = rate ? parseFloat(rate.purchase_price) : 0;
        const totalCost = soldQty * sellingPrice;
        const totalProfit = soldQty * (sellingPrice - purchasePrice);

        return { totalFlow, soldQty, totalCost, sellingPrice, totalProfit };
    };

    const handleSave = () => {
        setShowConfirmation(true);
    };

    const executeSave = async () => {
        setShowConfirmation(false);
        setSaving(true);
        setError('');
        try {
            const items = products
                .map(product => ({
                    product_id: product.id,
                    stock_received: inventory[product.id]?.stock_received || '',
                    route_return: inventory[product.id]?.route_return || '',
                    night_stock: inventory[product.id]?.night_stock || ''
                }))
                .filter(item =>
                    item.stock_received !== '' ||
                    item.route_return !== '' ||
                    item.night_stock !== '' ||
                    initialDbRowProductIds.has(item.product_id)
                );

            await api.post('/api/inventory/daily', { date, items });
            setSuccess('Stock Balance saved and your shift is now locked!');
            setIsDirty(false);
            onDirtyChange(false);
            setTimeout(() => setSuccess(''), 5000);
            if (onSave) onSave();
        } catch (error) {
            console.error(error);
            const rawMessage = error.response?.data?.message || '';
            const isDbError = rawMessage.toLowerCase().includes('prisma') ||
                rawMessage.toLowerCase().includes('database') ||
                rawMessage.toLowerCase().includes('connector') ||
                rawMessage.toLowerCase().includes('fatal') ||
                rawMessage.toLowerCase().includes('econnrefused') ||
                rawMessage.toLowerCase().includes('timeout');
            setError(isDbError
                ? 'Unable to save data. The server is experiencing issues. Please try again in a few moments.'
                : rawMessage || 'Failed to save stock balance'
            );
        } finally {
            setSaving(false);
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
    }, [inventory, products, rates, loading, openingStocks, isLastShift]);

    // Drag-and-drop handlers
    const handleDragEnd = (event) => {
        const { active, over } = event;
        setActiveId(null);
        if (!over || active.id === over.id) return;

        const activeIdStr = String(active.id);
        const overIdStr = String(over.id);

        if (activeIdStr.startsWith('cat-') && overIdStr.startsWith('cat-')) {
            const oldIndex = categoryOrder.indexOf(activeIdStr.replace('cat-', ''));
            const newIndex = categoryOrder.indexOf(overIdStr.replace('cat-', ''));
            if (oldIndex !== -1 && newIndex !== -1) {
                setCategoryOrder(arrayMove(categoryOrder, oldIndex, newIndex));
            }
        } else if (activeIdStr.startsWith('prod-') && overIdStr.startsWith('prod-')) {
            const activeProductId = parseInt(activeIdStr.replace('prod-', ''));
            const overProductId = parseInt(overIdStr.replace('prod-', ''));
            const activeProduct = products.find(p => p.id === activeProductId);
            const overProduct = products.find(p => p.id === overProductId);
            const activeCategory = activeProduct?.category?.name || 'Other';
            const overCategory = overProduct?.category?.name || 'Other';

            if (activeCategory === overCategory) {
                setProducts(prevProducts => {
                    const catProducts = prevProducts.filter(p => (p.category?.name || 'Other') === activeCategory);
                    const otherProducts = prevProducts.filter(p => (p.category?.name || 'Other') !== activeCategory);
                    const oldIndex = catProducts.findIndex(p => p.id === activeProductId);
                    const newIndex = catProducts.findIndex(p => p.id === overProductId);
                    return [...otherProducts, ...arrayMove(catProducts, oldIndex, newIndex)];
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
                    .forEach((product, index) => {
                        productOrderData.push({ id: product.id, display_order: index });
                    });
            });

            await Promise.all([
                api.patch('/api/categories/reorder', { categoryOrders: categoryOrderData }),
                api.patch('/api/products/reorder', { productOrders: productOrderData })
            ]);

            if (onSaveLayout) onSaveLayout();
            return { success: true };
        } catch (error) {
            console.error('Failed to save layout:', error);
            setError('Failed to save layout order');
            setTimeout(() => setError(''), 3000);
            return { success: false, error };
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

    // Disable form if: aggregated, day-locked, shift-locked, or readOnly
    const isDisabled = isAggregated || lockStatus?.is_locked || shiftLocked || readOnly;

    const groupedProducts = products.reduce((acc, product) => {
        const category = product.category?.name || 'Other';
        if (!acc[category]) {
            acc[category] = { display_order: product.category?.display_order ?? 999, products: [] };
        }
        acc[category].products.push(product);
        return acc;
    }, {});

    const sortedGroupedProducts = groupedProducts;

    let grandTotalAmount = 0;
    let grandTotalProfit = 0;

    // Check for negatives (shift view only checks relevant fields)
    const hasNegativeValues = products.some(p => {
        const d = inventory[p.id] || {};
        if (isAggregated) {
            return parseFloat(d.stock_5am) < 0 || parseFloat(d.stock_12pm) < 0 ||
                parseFloat(d.stock_3pm) < 0 || parseFloat(d.route_return) < 0 ||
                parseFloat(d.night_stock) < 0;
        }
        return parseFloat(d.stock_received) < 0 || parseFloat(d.route_return) < 0 ||
            parseFloat(d.night_stock) < 0;
    });

    return (
        <div className="space-y-4">
            {/* Error Overlay */}
            {error && (
                <div
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm"
                    onClick={() => setError('')}
                    style={{ animation: 'fadeIn 0.2s ease-out' }}
                >
                    <div
                        className="bg-white rounded-3xl shadow-2xl p-8 mx-4 max-w-sm w-full text-center"
                        style={{ animation: 'popIn 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)' }}
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="mx-auto w-20 h-20 bg-gradient-to-br from-red-400 to-red-600 rounded-full flex items-center justify-center shadow-lg mb-5"
                            style={{ animation: 'scaleIn 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275) 0.1s both' }}
                        >
                            <AlertCircle className="w-10 h-10 text-white" strokeWidth={2.5} />
                        </div>
                        <h3 className="text-xl font-bold text-gray-900 mb-2">Something went wrong</h3>
                        <p className="text-gray-500 text-sm mb-6">{error}</p>
                        <button
                            onClick={() => setError('')}
                            className="px-8 py-2.5 bg-gradient-to-r from-red-500 to-red-600 text-white font-semibold rounded-xl hover:from-red-600 hover:to-red-700 transition-all shadow-md"
                        >
                            OK
                        </button>
                    </div>
                </div>
            )}

            {/* Success Overlay */}
            {success && (
                <div
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm"
                    onClick={() => setSuccess('')}
                    style={{ animation: 'fadeIn 0.2s ease-out' }}
                >
                    <div
                        className="bg-white rounded-3xl shadow-2xl p-8 mx-4 max-w-sm w-full text-center"
                        style={{ animation: 'popIn 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)' }}
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="mx-auto w-20 h-20 bg-gradient-to-br from-green-400 to-emerald-600 rounded-full flex items-center justify-center shadow-lg mb-5"
                            style={{ animation: 'scaleIn 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275) 0.1s both' }}
                        >
                            <CheckCircle className="w-10 h-10 text-white" strokeWidth={2.5} />
                        </div>
                        <h3 className="text-xl font-bold text-gray-900 mb-2">Saved Successfully!</h3>
                        <p className="text-gray-500 text-sm mb-6">{success}</p>
                        <button
                            onClick={() => setSuccess('')}
                            className="px-8 py-2.5 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-semibold rounded-xl hover:from-green-600 hover:to-emerald-700 transition-all shadow-md"
                        >
                            OK
                        </button>
                    </div>
                </div>
            )}

            {/* CSS Animations */}
            <style>{`
                @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
                @keyframes popIn {
                    from { opacity: 0; transform: scale(0.8) translateY(20px); }
                    to   { opacity: 1; transform: scale(1) translateY(0); }
                }
                @keyframes scaleIn {
                    from { opacity: 0; transform: scale(0); }
                    to   { opacity: 1; transform: scale(1); }
                }
            `}</style>

            {/* Negative Value Warning */}
            {hasNegativeValues && (
                <div className="bg-orange-50 border-l-4 border-orange-500 p-4 rounded-xl flex items-center gap-3">
                    <AlertCircle className="w-5 h-5 text-orange-500" />
                    <span className="text-sm font-semibold text-orange-700">
                        Negative values detected (marked in red). Please verify they are correct before saving.
                    </span>
                </div>
            )}

            {/* Actions Bar */}
            {renderActionsInBar && (
                <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-4 -mx-6 -mt-6 mb-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap gap-3">
                            <div className="flex items-center gap-4 bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-3 rounded-xl shadow-lg text-white">
                                <div className="p-2 bg-white/20 rounded-lg backdrop-blur-sm">
                                    <IndianRupee className="w-6 h-6 text-white" />
                                </div>
                                <div>
                                    <p className="text-xs font-medium text-blue-100 uppercase tracking-widest">Total Sales</p>
                                    <p className="text-2xl font-bold tracking-tight">
                                        {dailyTotal.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }).replace('₹', '')}
                                    </p>
                                </div>
                            </div>
                            {isAggregated && (
                                <div className="flex items-center gap-4 bg-gradient-to-r from-green-600 to-emerald-600 px-6 py-3 rounded-xl shadow-lg text-white">
                                    <div className="p-2 bg-white/20 rounded-lg backdrop-blur-sm">
                                        <TrendingUp className="w-6 h-6 text-white" />
                                    </div>
                                    <div>
                                        <p className="text-xs font-medium text-green-100 uppercase tracking-widest">Total Profit</p>
                                        <p className="text-2xl font-bold tracking-tight">
                                            {aggregatedProfit.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }).replace('₹', '')}
                                        </p>
                                    </div>
                                </div>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <button onClick={expandAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium border border-gray-200">
                                <ChevronsDown className="w-4 h-4" /> Expand All
                            </button>
                            <button onClick={collapseAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium border border-gray-200">
                                <ChevronsUp className="w-4 h-4" /> Collapse All
                            </button>
                            {!isAggregated && !hideSaveButton && (
                                <button
                                    onClick={handleSave}
                                    disabled={saving || isDisabled}
                                    className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg transition-colors font-semibold shadow-md disabled:opacity-50"
                                >
                                    <Save className="w-5 h-5" />
                                    {saving ? 'Saving...' : saveButtonText}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Inline actions bar (when not renderActionsInBar) */}
            {!renderActionsInBar && (
                <div className={`flex justify-between items-center ${!isAggregated ? 'sticky top-[380px] z-10 bg-white py-4 -mx-4 px-4 rounded-lg shadow-sm border-b border-gray-200' : ''}`}>
                    {showLayoutSaveButton && (
                        <button
                            onClick={() => setShowLayoutConfirmation(true)}
                            disabled={savingLayout}
                            className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg transition-colors font-semibold shadow-md disabled:opacity-50"
                        >
                            <Save className="w-5 h-5" />
                            {savingLayout ? 'Saving Layout...' : 'Save Layout'}
                        </button>
                    )}
                    <div className={`flex gap-2 ${showLayoutSaveButton ? '' : 'ml-auto'}`}>
                        <button onClick={expandAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium border border-gray-200">
                            <ChevronsDown className="w-4 h-4" /> Expand All
                        </button>
                        <button onClick={collapseAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium border border-gray-200">
                            <ChevronsUp className="w-4 h-4" /> Collapse All
                        </button>
                        {!isAggregated && !hideSaveButton && (
                            <button
                                onClick={handleSave}
                                disabled={saving || isDisabled}
                                className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg transition-colors font-semibold shadow-md disabled:opacity-50"
                            >
                                <Save className="w-5 h-5" />
                                {saving ? 'Saving...' : saveButtonText}
                            </button>
                        )}
                    </div>
                </div>
            )}

            {/* Table */}
            <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={(event) => setActiveId(event.active.id)}
                onDragEnd={handleDragEnd}
            >
                <div className="overflow-x-auto overflow-y-auto max-h-[70vh] bg-white rounded-xl shadow-sm border border-gray-200">
                    <table className="min-w-full text-sm border-separate border-spacing-0">
                        <thead className="sticky top-0 z-10">
                            <tr>
                                <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 w-36 text-xs uppercase tracking-wide sticky left-0 z-30 border-b-2 border-r border-blue-200">Product</th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Opening<br />Stock</th>
                                {isAggregated ? (
                                    <>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">5 AM</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">12 PM</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">3 PM</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Returns</th>
                                    </>
                                ) : (
                                    <>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                            {userShift ? `${userShift.name} Stock` : 'Stock Received'}
                                        </th>
                                        {isLastShift && (
                                            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Returns</th>
                                        )}
                                    </>
                                )}
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Total</th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Night<br />Stock</th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Sold<br />Qty</th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Price<br />(₹)</th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-blue-200">Sales<br />(₹)</th>
                                {isAggregated && (
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-l border-blue-200">Profit<br />(₹)</th>
                                )}
                            </tr>
                        </thead>
                        <tbody className="bg-white">
                            <SortableContext
                                items={categoryOrder.map(c => `cat-${c}`)}
                                strategy={verticalListSortingStrategy}
                            >
                                {categoryOrder.map(category => {
                                    const categoryData = sortedGroupedProducts[category];
                                    if (!categoryData) return null;
                                    const categoryProducts = categoryData.products;
                                    const isCollapsed = collapsedCategories[category];

                                    let categoryTotalAmount = 0;
                                    let categoryTotalProfit = 0;
                                    let filledCount = 0;
                                    const totalCount = categoryProducts.length;

                                    categoryProducts.forEach(product => {
                                        const data = inventory[product.id] || {};
                                        const { totalCost, totalProfit } = calculateRow(product.id, data);
                                        categoryTotalAmount += totalCost;
                                        categoryTotalProfit += totalProfit;
                                        const hasData = Object.values(data).some(val => {
                                            const numVal = parseFloat(val);
                                            return !isNaN(numVal) && numVal !== 0;
                                        });
                                        if (hasData) filledCount++;
                                    });

                                    const completionPercentage = totalCount > 0 ? (filledCount / totalCount) * 100 : 0;
                                    const catSortableId = `cat-${category}`;

                                    return (
                                        <React.Fragment key={category}>
                                            <SortableCategoryHeader
                                                category={category}
                                                categoryProducts={categoryProducts}
                                                isCollapsed={isCollapsed}
                                                onToggle={() => toggleCategory(category)}
                                                completionPercentage={completionPercentage}
                                                filledCount={filledCount}
                                                totalCount={totalCount}
                                                categoryTotalAmount={categoryTotalAmount}
                                                categoryTotalProfit={categoryTotalProfit}
                                                isAggregated={isAggregated}
                                                enableDragDrop={enableDragDrop}
                                                sortableId={catSortableId}
                                                colSpan={isAggregated ? 12 : (isLastShift ? 10 : 9)}
                                            />
                                            {!isCollapsed && (
                                                <SortableContext
                                                    items={categoryProducts.map(p => `prod-${p.id}`)}
                                                    strategy={verticalListSortingStrategy}
                                                >
                                                    {categoryProducts.map(product => {
                                                        const data = inventory[product.id] || {};
                                                        const { totalCost, totalProfit } = calculateRow(product.id, data);
                                                        grandTotalAmount += totalCost;
                                                        grandTotalProfit += totalProfit;
                                                        const prodSortableId = `prod-${product.id}`;

                                                        return (
                                                            <SortableProductRow
                                                                key={product.id}
                                                                product={product}
                                                                sortableId={prodSortableId}
                                                                data={data}
                                                                openingStock={openingStocks[product.id] ?? null}
                                                                calculateRow={calculateRow}
                                                                handleInputChange={handleInputChange}
                                                                isDisabled={isDisabled}
                                                                isAggregated={isAggregated}
                                                                isLastShift={isLastShift}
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
                        </tbody>
                    </table>
                </div>
            </DndContext>

            {/* Save Confirmation Modal */}
            {showConfirmation && (
                <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50 flex items-center justify-center">
                    <div className="relative p-5 border w-96 shadow-lg rounded-md bg-white">
                        <div className="mt-3 text-center">
                            <h3 className="text-lg leading-6 font-medium text-gray-900">
                                {hasNegativeValues ? '⚠️ Confirm Negative Values' : confirmTitle}
                            </h3>
                            <div className="mt-2 px-7 py-3">
                                <p className="text-sm text-gray-500">
                                    {hasNegativeValues
                                        ? 'You have entered some negative values (marked red). Are you sure these are correct and you want to save them?'
                                        : 'Once saved, your shift will be locked automatically. Are you sure you want to submit?'}
                                </p>
                            </div>
                            <div className="items-center px-4 py-3">
                                <button
                                    onClick={executeSave}
                                    className={`px-4 py-2 text-white text-base font-medium rounded-md w-full shadow-sm transition-colors ${hasNegativeValues ? 'bg-orange-600 hover:bg-orange-700' : 'bg-blue-600 hover:bg-blue-700'}`}
                                >
                                    {hasNegativeValues ? 'Yes, Save Anyway' : 'Yes, Submit & Lock Shift'}
                                </button>
                                <button
                                    onClick={() => setShowConfirmation(false)}
                                    className="mt-3 px-4 py-2 bg-gray-100 text-gray-700 text-base font-medium rounded-md w-full shadow-sm hover:bg-gray-200"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Layout Save Confirmation Modal */}
            {showLayoutConfirmation && (
                <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50 flex items-center justify-center">
                    <div className="relative p-5 border w-96 shadow-lg rounded-md bg-white">
                        <div className="mt-3 text-center">
                            <h3 className="text-lg leading-6 font-medium text-gray-900">Save Layout Changes?</h3>
                            <div className="mt-2 px-7 py-3">
                                <p className="text-sm text-gray-500">
                                    This will save the current category and product order. All users will see this updated layout.
                                </p>
                            </div>
                            <div className="items-center px-4 py-3">
                                <button
                                    onClick={saveLayoutOrder}
                                    disabled={savingLayout}
                                    className="px-4 py-2 bg-blue-600 text-white text-base font-medium rounded-md w-full shadow-sm hover:bg-blue-700 disabled:opacity-50"
                                >
                                    {savingLayout ? 'Saving...' : 'Yes, Save Layout'}
                                </button>
                                <button
                                    onClick={() => setShowLayoutConfirmation(false)}
                                    disabled={savingLayout}
                                    className="mt-3 px-4 py-2 bg-gray-100 text-gray-700 text-base font-medium rounded-md w-full shadow-sm hover:bg-gray-200 disabled:opacity-30"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default InventoryForm;
