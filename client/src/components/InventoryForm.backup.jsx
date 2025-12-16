import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import { Save, AlertCircle, CheckCircle, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp } from 'lucide-react';
import clsx from 'clsx';

const InventoryForm = ({ date, isAggregated = false, lockStatus, onSave, onTotalCalculated }) => {
    const { user } = useAuth();

    const [products, setProducts] = useState([]);
    const [inventory, setInventory] = useState({});
    const [rates, setRates] = useState({});
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [showConfirmation, setShowConfirmation] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [collapsedCategories, setCollapsedCategories] = useState({});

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

    // Initialize collapsed state: collapse all categories except the first one
    useEffect(() => {
        if (products.length > 0 && Object.keys(collapsedCategories).length === 0) {
            const categories = [...new Set(products.map(p => p.category?.name || 'Other'))];
            const initialCollapsedState = {};
            categories.forEach((cat, index) => {
                initialCollapsedState[cat] = index !== 0; // Collapse all except first (index 0)
            });
            setCollapsedCategories(initialCollapsedState);
        }
    }, [products]);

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

    if (loading) return <div>Loading inventory data...</div>;

    // Determine if form should be disabled
    // If locked, NO ONE can edit (including admin)
    // If locked, NO ONE can edit (including admin)
    // If past deadline, check is removed as per requirement - Admin unlock should allow editing
    const isAdmin = user?.roles === 'admin';
    const isDisabled = isAggregated || lockStatus?.is_locked;

    // Group products by category
    const groupedProducts = products.reduce((acc, product) => {
        const category = product.category?.name || 'Other';
        if (!acc[category]) {
            acc[category] = [];
        }
        acc[category].push(product);
        return acc;
    }, {});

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

            {/* Category Control Buttons */}
            <div className="flex justify-end gap-2 mb-3">
                <button
                    onClick={expandAll}
                    className="flex items-center gap-2 px-4 py-2 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg transition-colors text-sm font-medium border border-blue-200"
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
            </div>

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
                        {Object.entries(groupedProducts).map(([category, categoryProducts]) => {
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
                                    {/* Category Header Row - Clickable */}
                                    <tr
                                        id={`category-${category}`}
                                        className="bg-gray-100 hover:bg-gray-200 cursor-pointer transition-colors scroll-mt-20"
                                        onClick={() => toggleCategory(category)}
                                    >
                                        <td
                                            colSpan={isAggregated ? 11 : 10}
                                            className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 hover:bg-gray-200"
                                        >
                                            <div className="space-y-2">
                                                <div className="flex items-center justify-between">
                                                    <div className="flex items-center gap-2">
                                                        {isCollapsed ? (
                                                            <ChevronRight className="w-5 h-5 text-blue-600" />
                                                        ) : (
                                                            <ChevronDown className="w-5 h-5 text-blue-600" />
                                                        )}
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
                                    {/* Product Rows - Conditionally rendered */}
                                    {!isCollapsed && categoryProducts.map(product => {
                                        const data = inventory[product.id] || {};
                                        const { totalStock, remaining, totalCost, sellingPrice, totalProfit } = calculateRow(product.id, data);
                                        grandTotalAmount += totalCost;
                                        grandTotalProfit += totalProfit;

                                        return (
                                            <tr key={product.id} className="hover:bg-gray-50">
                                                <td className="px-4 py-2 whitespace-nowrap text-sm font-medium text-gray-900 sticky left-0 bg-white z-10 text-center">
                                                    <span>{product.type || product.name}</span>
                                                    <span className="block text-xs text-gray-500">{product.unit}</span>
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
                                    })}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                </table>
            </div>



            {
                !isAggregated && (
                    <div className="flex justify-center">
                        <button
                            onClick={handleSave}
                            disabled={saving || isDisabled}
                            className="flex items-center px-6 py-3 bg-blue-600 text-white font-semibold rounded-lg shadow-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 transition-all"
                        >
                            <Save className="w-5 h-5 mr-2" />
                            {saving ? 'Saving...' : 'Save Stock Balance'}
                        </button>
                    </div>
                )
            }
            {/* Confirmation Modal */}
            {showConfirmation && (
                <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50 flex items-center justify-center">
                    <div className="relative p-5 border w-96 shadow-lg rounded-md bg-white">
                        <div className="mt-3 text-center">
                            <h3 className="text-lg leading-6 font-medium text-gray-900">Confirm Save</h3>
                            <div className="mt-2 px-7 py-3">
                                <p className="text-sm text-gray-500">
                                    Are you sure you want to save the stock balance?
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
        </div >
    );
};

export default InventoryForm;
