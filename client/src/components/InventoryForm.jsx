import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import { Save, AlertCircle } from 'lucide-react';
import clsx from 'clsx';

const InventoryForm = ({ date, isAggregated = false, lockStatus, onSave }) => {
    const { user } = useAuth();
    const isSalesperson = user?.roles === 'salesperson';
    const [products, setProducts] = useState([]);
    const [inventory, setInventory] = useState({});
    const [rates, setRates] = useState({});
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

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
                    api.get('/api/rates'),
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

    const handleInputChange = (productId, field, value) => {
        setInventory(prev => ({
            ...prev,
            [productId]: {
                ...prev[productId],
                [field]: value
            }
        }));
    };

    const calculateRow = (productId, data) => {
        const stock5am = parseFloat(data.stock_5am) || 0;
        const stock12pm = parseFloat(data.stock_12pm) || 0;
        const stock3pm = parseFloat(data.stock_3pm) || 0;
        const routeReturn = parseFloat(data.route_return) || 0;
        const nightStock = parseFloat(data.night_stock) || 0;

        const totalStock = stock5am + stock12pm + stock3pm - routeReturn;
        const remaining = totalStock - nightStock;

        const rate = rates[productId];
        const purchasePrice = rate ? parseFloat(rate.purchase_price) : 0;
        const totalCost = remaining * purchasePrice;

        return { totalStock, remaining, totalCost };
    };

    const handleSave = async () => {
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
            alert('Inventory saved successfully!');
            if (onSave) onSave();
        } catch (error) {
            console.error(error);
            setError(error.response?.data?.message || 'Failed to save inventory');
        } finally {
            setSaving(false);
        }
    };

    if (loading) return <div>Loading inventory data...</div>;

    // Determine if form should be disabled
    // If locked, NO ONE can edit (including admin)
    // If past deadline, only admin can edit (unless locked)
    const isAdmin = user?.roles === 'admin';
    const isDisabled = isAggregated || lockStatus?.is_locked || (!isAdmin && lockStatus?.is_past_deadline);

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

    return (
        <div className="space-y-4">
            {error && (
                <div className="bg-red-50 text-red-700 p-4 rounded-lg flex items-center">
                    <AlertCircle className="w-5 h-5 mr-2" />
                    {error}
                </div>
            )}

            <div className="overflow-x-auto bg-white rounded-xl shadow-sm border border-gray-200">
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                        <tr>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider sticky left-0 bg-gray-50 z-10">Product</th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">5 AM</th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">12 PM</th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">3 PM</th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Returns</th>
                            {!isSalesperson && <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider bg-blue-50">Total</th>}
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Night Stock</th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider bg-green-50">Remaining</th>
                            {!isSalesperson && <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider bg-yellow-50">Cost (₹)</th>}
                        </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                        {Object.entries(groupedProducts).map(([category, categoryProducts]) => (
                            <React.Fragment key={category}>
                                {/* Category Header Row */}
                                <tr className="bg-gray-100">
                                    <td
                                        colSpan={isSalesperson ? 7 : 9}
                                        className="px-4 py-2 text-sm font-bold text-gray-800 uppercase tracking-wide"
                                    >
                                        {category}
                                    </td>
                                </tr>
                                {/* Product Rows */}
                                {categoryProducts.map(product => {
                                    const data = inventory[product.id] || {};
                                    const { totalStock, remaining, totalCost } = calculateRow(product.id, data);
                                    grandTotalAmount += totalCost;

                                    return (
                                        <tr key={product.id} className="hover:bg-gray-50">
                                            <td className="px-4 py-2 whitespace-nowrap text-sm font-medium text-gray-900 sticky left-0 bg-white z-10">
                                                <span className="ml-4">{product.type || product.name}</span>
                                                <span className="block ml-4 text-xs text-gray-500">{product.unit}</span>
                                            </td>
                                            {['stock_5am', 'stock_12pm', 'stock_3pm', 'route_return'].map(field => (
                                                <td key={field} className="px-4 py-2 whitespace-nowrap">
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={data[field]}
                                                        onChange={(e) => handleInputChange(product.id, field, e.target.value)}
                                                        disabled={isDisabled}
                                                        className={clsx(
                                                            "w-20 px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-blue-500 outline-none text-right",
                                                            isDisabled && "bg-gray-100 text-gray-500"
                                                        )}
                                                    />
                                                </td>
                                            ))}

                                            {!isSalesperson && (
                                                <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-blue-600 bg-blue-50 text-right">
                                                    {totalStock.toFixed(2)}
                                                </td>
                                            )}
                                            <td className="px-4 py-2 whitespace-nowrap">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={data.night_stock}
                                                    onChange={(e) => handleInputChange(product.id, 'night_stock', e.target.value)}
                                                    disabled={isDisabled}
                                                    className={clsx(
                                                        "w-20 px-2 py-1 border border-gray-300 rounded focus:ring-1 focus:ring-blue-500 outline-none text-right",
                                                        isDisabled && "bg-gray-100 text-gray-500"
                                                    )}
                                                />
                                            </td>
                                            <td className={clsx(
                                                "px-4 py-2 whitespace-nowrap text-sm font-bold bg-green-50 text-right",
                                                remaining < 0 ? "text-red-600" : "text-green-600"
                                            )}>
                                                {remaining.toFixed(2)}
                                            </td>
                                            {!isSalesperson && (
                                                <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-gray-900 bg-yellow-50 text-right">
                                                    {totalCost.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                                </td>
                                            )}
                                        </tr>
                                    );
                                })}
                            </React.Fragment>
                        ))}
                    </tbody>
                    {!isSalesperson && (
                        <tfoot className="bg-gray-100 font-bold">
                            <tr>
                                <td colSpan={8} className="px-4 py-3 text-right text-gray-900">Daily Total Amount:</td>
                                <td className="px-4 py-3 text-right text-blue-700 text-lg">
                                    {grandTotalAmount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                </td>
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>



            {
                !isAggregated && (
                    <div className="flex justify-end">
                        <button
                            onClick={handleSave}
                            disabled={saving || isDisabled}
                            className="flex items-center px-6 py-3 bg-blue-600 text-white font-semibold rounded-lg shadow-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 transition-all"
                        >
                            <Save className="w-5 h-5 mr-2" />
                            {saving ? 'Saving...' : 'Save Inventory'}
                        </button>
                    </div>
                )
            }
        </div >
    );
};

export default InventoryForm;
