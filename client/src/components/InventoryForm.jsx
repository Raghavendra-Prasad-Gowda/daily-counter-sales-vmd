import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import {
    Save, AlertCircle, CheckCircle, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp,
    GripVertical, IndianRupee, TrendingUp
} from 'lucide-react';
import clsx from 'clsx';
import { SortableCategoryHeader, SortableProductRow } from './SortableComponents'; // Import Sortable components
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
    useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';


const InventoryForm = ({
    date,
    isAggregated = false,
    lockStatus = null,
    onTotalCalculated = () => { },
    onSave = null,
    saveButtonText = 'Save Stock Balance', // New prop for custom button text
    confirmTitle = 'Confirm Save', // Custom confirmation title
    confirmMessage = 'Are you sure you want to save the stock balance?', // Custom confirmation message
    enableDragDrop = false, // Enable drag-and-drop (only for layout editing)
    hideSaveButton = false, // Hide save button (for layout editing mode where changes auto-save)
    onSaveLayout = null, // Callback for saving layout (category/product order)
    showLayoutSaveButton = false, // Show "Save Layout" button at top of table
    renderActionsInBar = false, // Render Total Sales + Actions in a separate sticky bar
    dailyTotal = 0, // Daily total amount to display in the bar
    aggregatedProfit = 0, // Aggregated profit to display (only for aggregated view)
    readOnly = false, // Force read-only mode (for layout editing)
    onDirtyChange = () => { } // Callback to notify parent of unsaved changes
}) => {
    const { user } = useAuth();

    const [products, setProducts] = useState([]);
    const [inventory, setInventory] = useState({});
    const [openingStocks, setOpeningStocks] = useState({});
    const [rates, setRates] = useState({});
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
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8,
            },
        })
    );

    useEffect(() => {
        const fetchData = async () => {
            setLoading(true);
            try {
                // Fetch products, current rates, and existing inventory for the date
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

                // Track which products already have entries for this user in the DB
                // This ensures we can "clear" them by sending 0s rather than filtering them out.
                const existingProductIds = new Set(inventoryData.map(i => i.product_id));
                setInitialDbRowProductIds(existingProductIds);

                // Sort products initially to match display order
                productsData.sort((a, b) => {
                    const catOrderA = a.category?.display_order ?? 999;
                    const catOrderB = b.category?.display_order ?? 999;
                    if (catOrderA !== catOrderB) return catOrderA - catOrderB;
                    return (a.display_order ?? 999) - (b.display_order ?? 999);
                });

                setProducts(productsData);

                // Map rates by product ID for easy lookup
                const ratesMap = {};
                ratesData.forEach(r => ratesMap[r.product_id] = r);
                setRates(ratesMap);

                // Initialize inventory state
                const initialInventory = {};
                const initialOpeningStocks = {};
                productsData.forEach(p => {
                    const existing = inventoryData.find(i => i.product_id === p.id);
                    if (existing) {
                        initialInventory[p.id] = {
                            stock_5am: existing.stock_5am,
                            stock_12pm: existing.stock_12pm,
                            stock_3pm: existing.stock_3pm,
                            route_return: existing.route_return,
                            night_stock: existing.night_stock
                        };
                        if (existing.opening_stock !== null && existing.opening_stock !== undefined) {
                            initialOpeningStocks[p.id] = parseFloat(existing.opening_stock);
                        }
                    } else {
                        initialInventory[p.id] = {
                            stock_5am: '',
                            stock_12pm: '',
                            stock_3pm: '',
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
                console.error(err);
                setError('Failed to load data');
            } finally {
                setLoading(false);
            }
        };

        fetchData();
    }, [date, isAggregated]);

    // Initialize category order from products (preserve manual reordering)
    useEffect(() => {
        if (products.length > 0) {
            // Get unique categories with their display_order
            const categoryMap = new Map();
            products.forEach(p => {
                const catName = p.category?.name || 'Other';
                if (!categoryMap.has(catName)) {
                    categoryMap.set(catName, p.category?.display_order ?? 999);
                }
            });

            // Sort categories by display_order
            const categories = Array.from(categoryMap.entries())
                .sort((a, b) => a[1] - b[1])  // Sort by display_order
                .map(entry => entry[0]);       // Get category names

            // Only update categoryOrder if the set of categories has changed
            // (This prevents resetting manual drag changes when just reordering products)
            // Fix: Create a copy before sorting to avoid mutating state directly
            const currentCats = [...categoryOrder].sort().join(',');
            const newCats = [...categories].sort().join(',');

            if (currentCats !== newCats || categoryOrder.length === 0) {
                // Category list changed (added/removed) or first load
                setCategoryOrder(categories);
            }

            // Initialize collapsed state only if empty
            if (Object.keys(collapsedCategories).length === 0) {
                const initialCollapsedState = {};
                categories.forEach((cat, index) => {
                    initialCollapsedState[cat] = index !== 0; // Collapse all except first
                });
                setCollapsedCategories(initialCollapsedState);
            }
        }
    }, [products]); // Run whenever products change

    const handleInputChange = (productId, field, value) => {
        setInventory(prev => ({
            ...prev,
            [productId]: {
                ...prev[productId],
                [field]: value
            }
        }));
        if (!isDirty) {
            setIsDirty(true);
            onDirtyChange(true);
        }
    };

    const toggleCategory = (categoryName) => {
        setCollapsedCategories(prev => ({
            ...prev,
            [categoryName]: !prev[categoryName]
        }));
    };

    const collapseAll = () => {
        const allCollapsed = {};
        Object.keys(collapsedCategories).forEach(cat => {
            allCollapsed[cat] = true;
        });
        setCollapsedCategories(allCollapsed);
    };

    const expandAll = () => {
        const allExpanded = {};
        Object.keys(collapsedCategories).forEach(cat => {
            allExpanded[cat] = false;
        });
        setCollapsedCategories(allExpanded);
    };

    const calculateRow = (productId, data) => {
        const openingStock = parseFloat(openingStocks[productId]) || 0;
        const stock5am = parseFloat(data.stock_5am) || 0;
        const stock12pm = parseFloat(data.stock_12pm) || 0;
        const stock3pm = parseFloat(data.stock_3pm) || 0;
        const routeReturn = parseFloat(data.route_return) || 0;
        const nightStock = parseFloat(data.night_stock) || 0;

        const totalFlow = openingStock + stock5am + stock12pm + stock3pm + routeReturn;
        const soldQty = totalFlow - nightStock;

        const rate = rates[productId];
        const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
        const purchasePrice = rate ? parseFloat(rate.purchase_price) : 0;
        const totalCost = soldQty * sellingPrice;
        const totalProfit = soldQty * (sellingPrice - purchasePrice);

        return { totalFlow, soldQty, totalCost, sellingPrice, totalProfit };
    };

    const handleSave = () => {
        const hasNegative = products.some(p => {
            const d = inventory[p.id] || {};
            return parseFloat(d.stock_5am) < 0 || parseFloat(d.stock_12pm) < 0 || parseFloat(d.stock_3pm) < 0 ||
                parseFloat(d.route_return) < 0 || parseFloat(d.night_stock) < 0;
        });

        if (hasNegative) {
            // We use a custom confirmation if there are negatives
            setShowConfirmation(true);
        } else {
            setShowConfirmation(true);
        }
    };

    const executeSave = async () => {
        setShowConfirmation(false);
        setSaving(true);
        setError('');
        try {
            // Only send products where the user has entered at least one value.
            const items = products
                .map(product => ({
                    product_id: product.id,
                    stock_5am: inventory[product.id]?.stock_5am || '',
                    stock_12pm: inventory[product.id]?.stock_12pm || '',
                    stock_3pm: inventory[product.id]?.stock_3pm || '',
                    route_return: inventory[product.id]?.route_return || '',
                    night_stock: inventory[product.id]?.night_stock || ''
                }))
                .filter(item =>
                    item.stock_5am !== '' ||
                    item.stock_12pm !== '' ||
                    item.stock_3pm !== '' ||
                    item.route_return !== '' ||
                    item.night_stock !== '' ||
                    initialDbRowProductIds.has(item.product_id)
                );

            await api.post('/api/inventory/daily', {
                date,
                items
            });
            setSuccess('Stock Balance saved successfully!');
            setIsDirty(false);
            onDirtyChange(false);
            setTimeout(() => setSuccess(''), 4000);
            if (onSave) onSave();
        } catch (error) {
            console.error(error);
            const rawMessage = error.response?.data?.message || '';
            // Show user-friendly message instead of raw database/server errors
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
    }, [inventory, products, rates, loading, onTotalCalculated]);

    // Unified handleDragEnd
    const handleDragEnd = (event) => {
        const { active, over } = event;
        setActiveId(null);

        // console.log('Drag End:', { active: active?.id, over: over?.id });

        if (!over) {
            return;
        }

        if (active.id !== over.id) {
            const activeIdStr = String(active.id);
            const overIdStr = String(over.id);

            // 1. Handle Category Reordering
            if (activeIdStr.startsWith('cat-') && overIdStr.startsWith('cat-')) {
                const oldIndex = categoryOrder.indexOf(activeIdStr.replace('cat-', ''));
                const newIndex = categoryOrder.indexOf(overIdStr.replace('cat-', ''));

                if (oldIndex !== -1 && newIndex !== -1) {
                    const newOrder = arrayMove(categoryOrder, oldIndex, newIndex);
                    setCategoryOrder(newOrder);
                }
            }
            // 2. Handle Product Reordering
            else if (activeIdStr.startsWith('prod-') && overIdStr.startsWith('prod-')) {
                // Determine which category these products belong to
                // We find the product in our state to get its category
                const activeProductId = parseInt(activeIdStr.replace('prod-', ''));
                const overProductId = parseInt(overIdStr.replace('prod-', ''));

                const activeProduct = products.find(p => p.id === activeProductId);
                const overProduct = products.find(p => p.id === overProductId);

                const activeCategory = activeProduct?.category?.name || 'Other';
                const overCategory = overProduct?.category?.name || 'Other';

                // Only allow reordering within the same category
                if (activeCategory === overCategory) {
                    setProducts(prevProducts => {
                        const category = activeCategory;
                        const categoryProducts = prevProducts.filter(p => (p.category?.name || 'Other') === category);
                        const otherProducts = prevProducts.filter(p => (p.category?.name || 'Other') !== category);

                        const oldIndex = categoryProducts.findIndex(p => p.id === activeProductId);
                        const newIndex = categoryProducts.findIndex(p => p.id === overProductId);

                        const reorderedCategoryProducts = arrayMove(categoryProducts, oldIndex, newIndex);

                        // We need to maintain the global sort order logic
                        // The render logic groups by category and then sorts by display_order (or array index if implicit)
                        // By changing the array order in `products`, we need to ensure the `groupedProducts` logic respects this new order.
                        // Correct: Since we render based on array order now, this update is sufficient.

                        return [...otherProducts, ...reorderedCategoryProducts];
                    });
                }
            }
        }
    };

    // Save layout order (categories and products) to backend
    const saveLayoutOrder = async () => {
        setSavingLayout(true);
        try {
            // Save category order
            const categoryOrderData = categoryOrder.map((catName, index) => {
                const product = products.find(p => p.category?.name === catName);
                const catId = product?.category?.id;
                // If catId is undefined (e.g. 'Other' category with no real category record), we skip saving category order for it
                return catId ? { id: catId, display_order: index } : null;
            }).filter(item => item !== null);

            // Save product orders (products within their categories)
            // Group products by category and assign display_order within each category
            const productOrderData = [];
            categoryOrder.forEach(catName => {
                const categoryProducts = products.filter(p => (p.category?.name || 'Other') === catName);
                categoryProducts.forEach((product, index) => {
                    productOrderData.push({
                        id: product.id,
                        display_order: index
                    });
                });
            });

            // Execute both saves in parallel
            await Promise.all([
                api.patch('/api/categories/reorder', { categoryOrders: categoryOrderData }),
                api.patch('/api/products/reorder', { productOrders: productOrderData })
            ]);

            // Call the callback if provided (Settings will show success message)
            if (onSaveLayout) {
                onSaveLayout();
            }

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

    // Determine if form should be disabled
    const isAdmin = user?.roles === 'admin';
    const isDisabled = isAggregated || lockStatus?.is_locked || readOnly;

    // Group products by category (preserving database sort order)
    const groupedProducts = products.reduce((acc, product) => {
        const category = product.category?.name || 'Other';
        if (!acc[category]) {
            acc[category] = {
                display_order: product.category?.display_order ?? 999,
                products: []
            };
        }
        acc[category].products.push(product);
        return acc;
    }, {});

    // Removed the forced sorting here. We rely on the order in the `products` array and `categoryOrder`.
    const sortedGroupedProducts = groupedProducts;

    let grandTotalAmount = 0;
    let grandTotalProfit = 0;

    return (
        <div className="space-y-4">
            {/* Error Overlay - Full screen, matching success overlay style */}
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
                        {/* Error Icon */}
                        <div
                            className="mx-auto w-20 h-20 bg-gradient-to-br from-red-400 to-red-600 rounded-full flex items-center justify-center shadow-lg mb-5"
                            style={{ animation: 'scaleIn 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275) 0.1s both' }}
                        >
                            <AlertCircle className="w-10 h-10 text-white" strokeWidth={2.5} />
                        </div>

                        {/* Error Text */}
                        <h3 className="text-xl font-bold text-gray-900 mb-2">Something went wrong</h3>
                        <p className="text-gray-500 text-sm mb-6">{error}</p>

                        {/* Dismiss Button */}
                        <button
                            onClick={() => setError('')}
                            className="px-8 py-2.5 bg-gradient-to-r from-red-500 to-red-600 text-white font-semibold rounded-xl hover:from-red-600 hover:to-red-700 transition-all shadow-md hover:shadow-lg active:scale-95"
                        >
                            OK
                        </button>
                    </div>
                </div>
            )}

            {/* Success Overlay - Full screen, impossible to miss */}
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
                        {/* Animated Checkmark Circle */}
                        <div className="mx-auto w-20 h-20 bg-gradient-to-br from-green-400 to-emerald-600 rounded-full flex items-center justify-center shadow-lg mb-5"
                            style={{ animation: 'scaleIn 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275) 0.1s both' }}
                        >
                            <CheckCircle className="w-10 h-10 text-white" strokeWidth={2.5} />
                        </div>

                        {/* Success Text */}
                        <h3 className="text-xl font-bold text-gray-900 mb-2">Saved Successfully!</h3>
                        <p className="text-gray-500 text-sm mb-6">{success}</p>

                        {/* Dismiss Button */}
                        <button
                            onClick={() => setSuccess('')}
                            className="px-8 py-2.5 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-semibold rounded-xl hover:from-green-600 hover:to-emerald-700 transition-all shadow-md hover:shadow-lg active:scale-95"
                        >
                            OK
                        </button>
                    </div>
                </div>
            )}

            {/* CSS Animations */}
            <style>{`
                @keyframes fadeIn {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                @keyframes popIn {
                    from { opacity: 0; transform: scale(0.8) translateY(20px); }
                    to { opacity: 1; transform: scale(1) translateY(0); }
                }
                @keyframes scaleIn {
                    from { opacity: 0; transform: scale(0); }
                    to { opacity: 1; transform: scale(1); }
                }
                @keyframes slideDown {
                    from { opacity: 0; transform: translate(-50%, -100%); }
                    to { opacity: 1; transform: translate(-50%, 0); }
                }
            `}</style>

            {/* Negative Value Warning */}
            {(() => {
                const hasNegative = products.some(p => {
                    const d = inventory[p.id] || {};
                    return parseFloat(d.stock_5am) < 0 || parseFloat(d.stock_12pm) < 0 || parseFloat(d.stock_3pm) < 0 ||
                        parseFloat(d.route_return) < 0 || parseFloat(d.night_stock) < 0;
                });
                return hasNegative ? (
                    <div className="bg-orange-50 border-l-4 border-orange-500 p-4 rounded-xl flex items-center gap-3">
                        <AlertCircle className="w-5 h-5 text-orange-500" />
                        <span className="text-sm font-semibold text-orange-700">
                            Info: Negative values detected (marked in red). Please verify they are correct before saving.
                        </span>
                    </div>
                ) : null;
            })()}

            {/* Total Sales + Actions Bar (for Daily Sales page) */}
            {renderActionsInBar && (
                <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-4 -mx-6 -mt-6 mb-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        {/* Total Sales + Profit */}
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

                            {/* Total Profit (Aggregated only) */}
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

                        {/* Action Buttons */}
                        <div className="flex flex-wrap gap-2">
                            <button
                                onClick={expandAll}
                                className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium border border-gray-200"
                            >
                                <ChevronsDown className="w-4 h-4" />
                                Expand All
                            </button>
                            <button
                                onClick={collapseAll}
                                className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium border border-gray-200"
                            >
                                <ChevronsUp className="w-4 h-4" />
                                Collapse All
                            </button>

                            {/* Save Stock Balance Button */}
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

            {/* Action buttons (inline - hidden when renderActionsInBar is true) */}
            {!renderActionsInBar && (
                <div className={`flex justify-between items-center ${!isAggregated ? 'sticky top-[380px] z-10 bg-white py-4 -mx-4 px-4 rounded-lg shadow-sm border-b border-gray-200' : ''}`}>
                    {/* Save Layout Button (only shown in layout editing mode) */}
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

                    {/* Expand/Collapse buttons */}
                    <div className={`flex gap-2 ${showLayoutSaveButton ? '' : 'ml-auto'}`}>
                        <button
                            onClick={expandAll}
                            className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium border border-gray-200"
                        >
                            <ChevronsDown className="w-4 h-4" />
                            Expand All
                        </button>
                        <button
                            onClick={collapseAll}
                            className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors text-sm font-medium border border-gray-200"
                        >
                            <ChevronsUp className="w-4 h-4" />
                            Collapse All
                        </button>

                        {/* Save Stock Balance Button */}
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

            {/* Drag and drop context - Moved outside table to fix HTML nesting issues */}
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
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">5 AM</th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">12 PM</th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">3 PM</th>
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Returns</th>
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
                                    // Safeguard: checkout if category exists in groupedProducts
                                    const categoryData = sortedGroupedProducts[category];
                                    if (!categoryData) return null; // Should not happen if categoryOrder is in sync

                                    const categoryProducts = categoryData.products;
                                    const isCollapsed = collapsedCategories[category];

                                    // Calculate category totals
                                    let categoryTotalAmount = 0;
                                    let categoryTotalProfit = 0;

                                    // Calculate completion status
                                    let filledCount = 0;
                                    const totalCount = categoryProducts.length;

                                    categoryProducts.forEach(product => {
                                        const data = inventory[product.id] || {};
                                        const { totalCost, totalProfit } = calculateRow(product.id, data);
                                        categoryTotalAmount += totalCost;
                                        categoryTotalProfit += totalProfit;

                                        // Check if row has any data entered (not all zeros/empty)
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
                                            {/* Category Header Row - Sortable */}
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
                                            />

                                            {/* Product Rows - Sortable within category */}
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

            {showConfirmation && (
                <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50 flex items-center justify-center">
                    <div className="relative p-5 border w-96 shadow-lg rounded-md bg-white">
                        <div className="mt-3 text-center">
                            <h3 className="text-lg leading-6 font-medium text-gray-900">
                                {products.some(p => {
                                    const d = inventory[p.id] || {};
                                    return parseFloat(d.stock_5am) < 0 || parseFloat(d.stock_12pm) < 0 || parseFloat(d.stock_3pm) < 0 ||
                                        parseFloat(d.route_return) < 0 || parseFloat(d.night_stock) < 0;
                                }) ? '⚠️ Confirm Negative Values' : confirmTitle}
                            </h3>
                            <div className="mt-2 px-7 py-3">
                                <p className="text-sm text-gray-500">
                                    {products.some(p => {
                                        const d = inventory[p.id] || {};
                                        return parseFloat(d.stock_5am) < 0 || parseFloat(d.stock_12pm) < 0 || parseFloat(d.stock_3pm) < 0 ||
                                            parseFloat(d.route_return) < 0 || parseFloat(d.night_stock) < 0;
                                    })
                                        ? "You have entered some negative values (marked red). Are you sure these are correct and you want to save them?"
                                        : confirmMessage}
                                </p>
                            </div>
                            <div className="items-center px-4 py-3">
                                <button
                                    onClick={executeSave}
                                    className={`px-4 py-2 text-white text-base font-medium rounded-md w-full shadow-sm transition-colors ${products.some(p => {
                                        const d = inventory[p.id] || {};
                                        return parseFloat(d.stock_5am) < 0 || parseFloat(d.stock_12pm) < 0 || parseFloat(d.stock_3pm) < 0 ||
                                            parseFloat(d.route_return) < 0 || parseFloat(d.night_stock) < 0;
                                    }) ? 'bg-orange-600 hover:bg-orange-700' : 'bg-blue-600 hover:bg-blue-700'} focus:outline-none focus:ring-2 focus:ring-blue-300`}
                                >
                                    {products.some(p => {
                                        const d = inventory[p.id] || {};
                                        return parseFloat(d.stock_5am) < 0 || parseFloat(d.stock_12pm) < 0 || parseFloat(d.stock_3pm) < 0 ||
                                            parseFloat(d.route_return) < 0 || parseFloat(d.night_stock) < 0;
                                    }) ? 'Yes, Save Anyway' : 'Yes, Save'}
                                </button>
                                <button
                                    onClick={() => setShowConfirmation(false)}
                                    className="mt-3 px-4 py-2 bg-gray-100 text-gray-700 text-base font-medium rounded-md w-full shadow-sm hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-gray-300"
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
                                    className="px-4 py-2 bg-blue-600 text-white text-base font-medium rounded-md w-full shadow-sm hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:opacity-50"
                                >
                                    {savingLayout ? 'Saving...' : 'Yes, Save Layout'}
                                </button>
                                <button
                                    onClick={() => setShowLayoutConfirmation(false)}
                                    disabled={savingLayout}
                                    className="mt-3 px-4 py-2 bg-gray-100 text-gray-700 text-base font-medium rounded-md w-full shadow-sm hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-gray-300 disabled:opacity-30"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div >
    );
};

export default InventoryForm;
