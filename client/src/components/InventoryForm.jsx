import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import {
    Save, AlertCircle, CheckCircle, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp,
    GripVertical, IndianRupee, TrendingUp
} from 'lucide-react';
import clsx from 'clsx';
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

// Sortable Category Header Component
const SortableCategoryHeader = ({
    category,
    categoryProducts,
    isCollapsed,
    onToggle,
    completionPercentage,
    filledCount,
    totalCount,
    categoryTotalAmount,
    categoryTotalProfit,
    isAggregated,
    enableDragDrop = false // New prop
}) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging
    } = useSortable({ id: category, disabled: !enableDragDrop });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
    };

    return (
        <tr
            ref={setNodeRef}
            style={style}
            id={`category-${category}`}
            className={clsx(
                "bg-gray-100 hover:bg-gray-200 scroll-mt-20",
                isDragging && "ring-2 ring-blue-500 shadow-lg"
            )}
        >
            <td
                colSpan={isAggregated ? 11 : 10}
                className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 hover:bg-gray-200"
            >
                <div className="space-y-2">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            {/* Drag Handle - only show if drag-drop enabled */}
                            {enableDragDrop && (
                                <div
                                    {...attributes}
                                    {...listeners}
                                    className="cursor-grab active:cursor-grabbing p-1 hover:bg-gray-300 rounded transition-colors"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <GripVertical className="w-4 h-4 text-gray-500" />
                                </div>
                            )}

                            {/* Collapse/Expand Icon */}
                            <button onClick={onToggle} className="p-1 hover:bg-gray-300 rounded">
                                {isCollapsed ? (
                                    <ChevronRight className="w-5 h-5 text-blue-600" />
                                ) : (
                                    <ChevronDown className="w-5 h-5 text-blue-600" />
                                )}
                            </button>

                            <span>{category}</span>
                            <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full ml-2">
                                {categoryProducts.length} items
                            </span>
                        </div>
                        <div className="flex items-center gap-3">
                            <span className="text-xs bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full font-semibold">
                                Sales: {categoryTotalAmount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                            </span>
                            {isAggregated && (
                                <span className="text-xs bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold">
                                    Profit: {categoryTotalProfit.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Progress Bar */}
                    {!isAggregated && (
                        <div className="flex items-center gap-3 px-7">
                            <div className="flex-1 bg-gray-200 rounded-full h-2 overflow-hidden">
                                <div
                                    className={clsx(
                                        "h-full transition-all duration-300 rounded-full",
                                        completionPercentage === 100 ? "bg-green-500" :
                                            completionPercentage >= 50 ? "bg-blue-500" :
                                                completionPercentage > 0 ? "bg-yellow-500" :
                                                    "bg-gray-300"
                                    )}
                                    style={{ width: `${completionPercentage}%` }}
                                />
                            </div>
                            <span className={clsx(
                                "text-xs font-semibold whitespace-nowrap min-w-[80px]",
                                completionPercentage === 100 ? "text-green-700" :
                                    completionPercentage >= 50 ? "text-blue-700" :
                                        completionPercentage > 0 ? "text-yellow-700" :
                                            "text-gray-500"
                            )}>
                                {filledCount}/{totalCount} filled ({Math.round(completionPercentage)}%)
                            </span>
                        </div>
                    )}
                </div>
            </td>
        </tr>
    );
};

// Sortable Product Row Component
const SortableProductRow = ({
    product,
    data,
    calculateRow,
    handleInputChange,
    isDisabled,
    isAggregated,
    enableDragDrop = false // New prop
}) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging
    } = useSortable({ id: product.id, disabled: !enableDragDrop });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
    };

    const { totalStock, remaining, totalCost, sellingPrice, totalProfit } = calculateRow(product.id, data);

    return (
        <tr
            ref={setNodeRef}
            style={style}
            className={clsx(
                "hover:bg-gray-50",
                isDragging && "ring-2 ring-blue-500 shadow-lg z-50"
            )}
        >
            <td className="px-4 py-2 whitespace-nowrap text-sm font-medium text-gray-900 sticky left-0 bg-white z-10">
                <div className="flex items-center gap-2">
                    {/* Drag Handle - only show if drag-drop enabled */}
                    {enableDragDrop && (
                        <div
                            {...attributes}
                            {...listeners}
                            className="cursor-grab active:cursor-grabbing p-1 hover:bg-gray-200 rounded transition-colors"
                        >
                            <GripVertical className="w-3 h-3 text-gray-400" />
                        </div>
                    )}
                    <div className="text-center">
                        <span>{product.type || product.name}</span>
                        <span className="block text-xs text-gray-500">{product.unit}</span>
                    </div>
                </div>
            </td>
            {['stock_5am', 'stock_12pm', 'stock_3pm', 'route_return'].map(field => (
                <td key={field} className="px-4 py-2 whitespace-nowrap text-center">
                    <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={data[field]}
                        onChange={(e) => handleInputChange(product.id, field, e.target.value)}
                        disabled={isDisabled}
                        className={clsx(
                            "w-20 px-2 py-1.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-center transition-all shadow-sm",
                            isDisabled && "bg-gray-100 text-gray-500 border-none"
                        )}
                    />
                </td>
            ))}

            <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-blue-600 bg-blue-50 text-center">
                {totalStock.toFixed(2)}
            </td>
            <td className="px-4 py-2 whitespace-nowrap text-center">
                <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={data.night_stock}
                    onChange={(e) => handleInputChange(product.id, 'night_stock', e.target.value)}
                    disabled={isDisabled}
                    className={clsx(
                        "w-20 px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-blue-500 outline-none text-center",
                        isDisabled && "bg-gray-100 text-gray-500"
                    )}
                />
            </td>
            <td className={clsx(
                "px-4 py-2 whitespace-nowrap text-sm font-bold bg-orange-50 text-center",
                remaining < 0 ? "text-red-600" : "text-orange-700"
            )}>
                {remaining.toFixed(2)}
            </td>
            <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-gray-700 bg-purple-50 text-center">
                {sellingPrice.toFixed(2)}
            </td>
            <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-gray-900 bg-yellow-50 text-center">
                {totalCost.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
            </td>
            {isAggregated && (
                <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-green-700 bg-green-50 text-center">
                    {totalProfit.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                </td>
            )}
        </tr>
    );
};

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
    readOnly = false // Force read-only mode (for layout editing)
}) => {
    const { user } = useAuth();

    const [products, setProducts] = useState([]);
    const [inventory, setInventory] = useState({});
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
    const [activeId, setActiveId] = useState(null);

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

                setProducts(productsData);

                // Map rates by product ID for easy lookup
                const ratesMap = {};
                ratesData.forEach(r => ratesMap[r.product_id] = r);
                setRates(ratesMap);

                // Initialize inventory state
                const initialInventory = {};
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

            const productsDebug = products.map(p => ({
                name: p.name,
                category: p.category?.name,
                catOrder: p.category?.display_order,
                prodOrder: p.display_order
            }));

            // Only update categoryOrder if the set of categories has changed
            // (This prevents resetting manual drag changes when just reordering products)
            const currentCats = categoryOrder.sort().join(',');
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
        const stock5am = parseFloat(data.stock_5am) || 0;
        const stock12pm = parseFloat(data.stock_12pm) || 0;
        const stock3pm = parseFloat(data.stock_3pm) || 0;
        const routeReturn = parseFloat(data.route_return) || 0;
        const nightStock = parseFloat(data.night_stock) || 0;

        const totalStock = stock5am + stock12pm + stock3pm + routeReturn;
        const remaining = totalStock - nightStock;

        const rate = rates[productId];
        const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
        const purchasePrice = rate ? parseFloat(rate.purchase_price) : 0;
        const totalCost = remaining * sellingPrice;
        const totalProfit = remaining * (sellingPrice - purchasePrice);

        return { totalStock, remaining, totalCost, sellingPrice, totalProfit };
    };

    const handleSave = () => {
        setShowConfirmation(true);
    };

    const executeSave = async () => {
        setShowConfirmation(false);
        setSaving(true);
        setError('');
        try {
            const items = products.map(product => ({
                product_id: product.id,
                stock_5am: inventory[product.id]?.stock_5am || '',
                stock_12pm: inventory[product.id]?.stock_12pm || '',
                stock_3pm: inventory[product.id]?.stock_3pm || '',
                route_return: inventory[product.id]?.route_return || '',
                night_stock: inventory[product.id]?.night_stock || ''
            }));

            await api.post('/api/inventory/daily', {
                date,
                items
            });
            setSuccess('Stock Balance saved successfully!');
            setTimeout(() => setSuccess(''), 3000);
            if (onSave) onSave();
        } catch (error) {
            console.error(error);
            setError(error.response?.data?.message || 'Failed to save stock balance');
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

    // Handle category drag end
    const handleCategoryDragEnd = (event) => {
        const { active, over } = event;
        setActiveId(null);

        if (over && active.id !== over.id) {
            const oldIndex = categoryOrder.indexOf(active.id);
            const newIndex = categoryOrder.indexOf(over.id);

            const newOrder = arrayMove(categoryOrder, oldIndex, newIndex);
            setCategoryOrder(newOrder);
            // Note: No auto-save - changes saved when user clicks "Save Layout" button
        }
    };

    // Handle product drag end within category
    const handleProductDragEnd = (event, category) => {
        const { active, over } = event;
        setActiveId(null);

        if (over && active.id !== over.id) {
            setProducts(prevProducts => {
                const categoryProducts = prevProducts.filter(p => (p.category?.name || 'Other') === category);
                const otherProducts = prevProducts.filter(p => (p.category?.name || 'Other') !== category);

                const oldIndex = categoryProducts.findIndex(p => p.id === active.id);
                const newIndex = categoryProducts.findIndex(p => p.id === over.id);

                const reorderedCategoryProducts = arrayMove(categoryProducts, oldIndex, newIndex);

                // Note: No auto-save - changes saved when user clicks "Save Layout" button
                return [...otherProducts, ...reorderedCategoryProducts];
            });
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

    if (loading) return <div>Loading inventory data...</div>;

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

    // Sort categories by display_order, then sort products within each category
    const sortedGroupedProducts = {};
    Object.entries(groupedProducts)
        .sort(([, a], [, b]) => (a.display_order ?? 999) - (b.display_order ?? 999))
        .forEach(([categoryName, data]) => {
            // Sort products within category by display_order
            sortedGroupedProducts[categoryName] = data.products.sort((a, b) =>
                (a.display_order ?? 999) - (b.display_order ?? 999)
            );
        });

    let grandTotalAmount = 0;
    let grandTotalProfit = 0;

    return (
        <div className="space-y-4">
            {error && (
                <div className="bg-red-50 text-red-700 p-4 rounded-lg flex items-center">
                    <AlertCircle className="w-5 h-5 mr-2" />
                    {error}
                </div>
            )}
            {success && (
                <div className="bg-green-50 text-green-700 p-4 rounded-lg flex items-center">
                    <CheckCircle className="w-5 h-5 mr-2" />
                    {success}
                </div>
            )}

            {/* Total Sales + Actions Bar (for Daily Sales page) */}
            {renderActionsInBar && (
                <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-4 -mx-6 -mt-6 mb-6">
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                        {/* Total Sales + Profit */}
                        <div className="flex gap-4">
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
                        <div className="flex gap-2">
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

            <div className="overflow-x-auto bg-white rounded-xl shadow-sm border border-gray-200">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                    <thead>
                        <tr className="divide-x divide-blue-200">
                            <th className="px-3 py-3 text-center font-bold text-blue-800 bg-blue-50 w-48 shadow-sm text-sm uppercase tracking-wide sticky left-0 z-20">Product</th>
                            <th className="px-2 py-3 text-center font-bold text-blue-800 bg-blue-50 text-sm uppercase tracking-wide">5 AM</th>
                            <th className="px-2 py-3 text-center font-bold text-blue-800 bg-blue-50 text-sm uppercase tracking-wide">12 PM</th>
                            <th className="px-2 py-3 text-center font-bold text-blue-800 bg-blue-50 text-sm uppercase tracking-wide">3 PM</th>
                            <th className="px-2 py-3 text-center font-bold text-blue-800 bg-blue-50 text-sm uppercase tracking-wide">Returns</th>
                            <th className="px-2 py-3 text-center font-bold text-blue-800 bg-blue-50 text-sm uppercase tracking-wide">Total</th>
                            <th className="px-2 py-3 text-center font-bold text-blue-800 bg-blue-50 text-sm uppercase tracking-wide">Night<br />Stock</th>
                            <th className="px-2 py-3 text-center font-bold text-blue-800 bg-blue-50 text-sm uppercase tracking-wide">Remaining</th>
                            <th className="px-2 py-3 text-center font-bold text-blue-800 bg-blue-50 text-sm uppercase tracking-wide">Price<br />(₹)</th>
                            <th className="px-2 py-3 text-center font-bold text-blue-800 bg-blue-50 w-32 text-sm uppercase tracking-wide">Sales<br />(₹)</th>
                            {isAggregated && (
                                <th className="px-2 py-3 text-center font-bold text-blue-800 bg-blue-50 w-32 text-sm uppercase tracking-wide">Profit<br />(₹)</th>
                            )}
                        </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                        {/* Drag and drop context for categories */}
                        <DndContext
                            sensors={sensors}
                            collisionDetection={closestCenter}
                            onDragStart={(event) => setActiveId(event.active.id)}
                            onDragEnd={handleCategoryDragEnd}
                        >
                            <SortableContext
                                items={categoryOrder}
                                strategy={verticalListSortingStrategy}
                            >
                                {Object.entries(sortedGroupedProducts).map(([category, categoryProducts]) => {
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
                                            />

                                            {/* Product Rows - Sortable within category */}
                                            {!isCollapsed && (
                                                <DndContext
                                                    sensors={sensors}
                                                    collisionDetection={closestCenter}
                                                    onDragStart={(event) => setActiveId(event.active.id)}
                                                    onDragEnd={(event) => handleProductDragEnd(event, category)}
                                                >
                                                    <SortableContext
                                                        items={categoryProducts.map(p => p.id)}
                                                        strategy={verticalListSortingStrategy}
                                                    >
                                                        {categoryProducts.map(product => {
                                                            const data = inventory[product.id] || {};
                                                            const { totalCost, totalProfit } = calculateRow(product.id, data);
                                                            grandTotalAmount += totalCost;
                                                            grandTotalProfit += totalProfit;

                                                            return (
                                                                <SortableProductRow
                                                                    key={product.id}
                                                                    product={product}
                                                                    data={data}
                                                                    calculateRow={calculateRow}
                                                                    handleInputChange={handleInputChange}
                                                                    isDisabled={isDisabled}
                                                                    isAggregated={isAggregated}
                                                                    enableDragDrop={enableDragDrop}
                                                                />
                                                            );
                                                        })}
                                                    </SortableContext>
                                                </DndContext>
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </SortableContext>
                        </DndContext>
                    </tbody>
                </table>
            </div>

            {/* Confirmation Modal */}
            {showConfirmation && (
                <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50 flex items-center justify-center">
                    <div className="relative p-5 border w-96 shadow-lg rounded-md bg-white">
                        <div className="mt-3 text-center">
                            <h3 className="text-lg leading-6 font-medium text-gray-900">{confirmTitle}</h3>
                            <div className="mt-2 px-7 py-3">
                                <p className="text-sm text-gray-500">
                                    {confirmMessage}
                                </p>
                            </div>
                            <div className="items-center px-4 py-3">
                                <button
                                    onClick={executeSave}
                                    className="px-4 py-2 bg-blue-600 text-white text-base font-medium rounded-md w-full shadow-sm hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-300"
                                >
                                    Yes, Save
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
