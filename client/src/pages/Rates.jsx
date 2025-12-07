import { useState, useEffect } from 'react';
import api from '../api/axios';
import { Edit2, Save, X, Plus, Trash2 } from 'lucide-react';

const Rates = () => {
    const [rates, setRates] = useState([]);
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingRate, setEditingRate] = useState(null);
    const [formData, setFormData] = useState({
        product_id: '',
        purchase_price: '',
        selling_price: '',
        effective_date: new Date().toISOString().split('T')[0]
    });

    const fetchData = async () => {
        try {
            const [ratesRes, productsRes] = await Promise.all([
                api.get('/api/rates'),
                api.get('/api/products?active=true')
            ]);
            setRates(ratesRes.data);
            setProducts(productsRes.data);
        } catch (error) {
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        try {
            if (editingRate) {
                await api.put(`/api/rates/${editingRate.id}`, formData);
            } else {
                await api.post('/api/rates', formData);
            }
            setIsModalOpen(false);
            setEditingRate(null);
            setFormData({
                product_id: '',
                purchase_price: '',
                selling_price: '',
                effective_date: new Date().toISOString().split('T')[0]
            });
            fetchData();
        } catch (error) {
            console.error(error);
            alert('Failed to save rate');
        }
    };

    const handleEdit = (rate) => {
        setEditingRate(rate);
        setFormData({
            product_id: rate.product_id,
            purchase_price: rate.purchase_price,
            selling_price: rate.selling_price,
            effective_date: new Date(rate.effective_date).toISOString().split('T')[0],
            is_current: rate.is_current
        });
        setIsModalOpen(true);
    };

    const handleDelete = async (id) => {
        if (window.confirm('Are you sure you want to remove this rate?')) {
            try {
                await api.delete(`/api/rates/${id}`);
                fetchData();
            } catch (error) {
                console.error(error);
                alert('Failed to delete rate');
            }
        }
    };

    return (
        <div className="space-y-6">
            <div className="flex justify-between items-center">
                <h2 className="text-2xl font-bold text-gray-900">Rate Sheet</h2>
                <button
                    onClick={() => {
                        setEditingRate(null);
                        setFormData({
                            product_id: products[0]?.id || '',
                            purchase_price: '',
                            selling_price: '',
                            effective_date: new Date().toISOString().split('T')[0]
                        });
                        setIsModalOpen(true);
                    }}
                    className="flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                    <Plus className="w-5 h-5 mr-2" />
                    Update Rates
                </button>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                        <tr>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Product</th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Purchase Price</th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Selling Price</th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Profit</th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Effective Date</th>
                            <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                        {rates.map((rate) => (
                            <tr key={rate.id} className="hover:bg-gray-50">
                                <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{rate.product.name}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">₹{rate.purchase_price}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">₹{rate.selling_price}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-green-600 font-medium">₹{rate.profit.toFixed(2)}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{new Date(rate.effective_date).toLocaleDateString()}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                                    <button onClick={() => handleEdit(rate)} className="text-blue-600 hover:text-blue-900">
                                        <Edit2 className="w-4 h-4" />
                                    </button>
                                    <button onClick={() => handleDelete(rate.id)} className="text-red-600 hover:text-red-900 ml-4">
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {isModalOpen && (
                <div className="fixed inset-0 bg-gray-500 bg-opacity-75 flex items-center justify-center z-50">
                    <div className="bg-white rounded-lg p-8 max-w-md w-full">
                        <h3 className="text-lg font-bold mb-4">{editingRate ? 'Edit Rate' : 'Add New Rate'}</h3>
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Product</label>
                                <select
                                    value={formData.product_id}
                                    onChange={e => setFormData({ ...formData, product_id: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    disabled={!!editingRate}
                                    required
                                >
                                    <option value="">Select Product</option>
                                    {products.map(p => (
                                        <option key={p.id} value={p.id}>{p.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Purchase Price</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    value={formData.purchase_price}
                                    onChange={e => setFormData({ ...formData, purchase_price: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Selling Price</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    value={formData.selling_price}
                                    onChange={e => setFormData({ ...formData, selling_price: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Effective Date</label>
                                <input
                                    type="date"
                                    value={formData.effective_date}
                                    onChange={e => setFormData({ ...formData, effective_date: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required
                                />
                            </div>
                            <div className="flex justify-end space-x-3 mt-6">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
                                >
                                    Save
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Rates;
