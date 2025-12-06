import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import { DollarSign, Package, TrendingUp, AlertTriangle } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';

const Dashboard = () => {
    const { user } = useAuth();

    // Redirect salesperson to inventory as they shouldn't see dashboard stats
    if (user?.roles === 'salesperson') {
        return <Navigate to="/inventory" replace />;
    }

    const [stats, setStats] = useState({
        todayTotal: 0,
        productsCount: 0,
        zeroStockCount: 0,
        lastEntryTime: null
    });
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchStats = async () => {
            try {
                // Get today's date in local timezone (not UTC)
                const today = new Date();
                const year = today.getFullYear();
                const month = String(today.getMonth() + 1).padStart(2, '0');
                const day = String(today.getDate()).padStart(2, '0');
                const todayStr = `${year}-${month}-${day}`;

                // Fetch daily report for today to get totals
                const reportRes = await api.get(`/api/reports/daily/${todayStr}`);
                const productsRes = await api.get('/api/products');

                const report = reportRes.data;
                const products = productsRes.data;

                const zeroStock = report.items.filter(item => item.remaining <= 0).length;

                setStats({
                    todayTotal: report.totalAmount,
                    productsCount: products.length,
                    zeroStockCount: zeroStock,
                    lastEntryTime: new Date().toLocaleTimeString() // This is just a placeholder, ideally from DB
                });
            } catch (error) {
                console.error("Error fetching dashboard stats:", error);
            } finally {
                setLoading(false);
            }
        };

        fetchStats();
    }, []);

    const StatCard = ({ title, value, icon: Icon, color, link }) => (
        <Link to={link} className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 hover:shadow-md transition-shadow">
            <div className="flex items-center justify-between">
                <div>
                    <p className="text-sm font-medium text-gray-500">{title}</p>
                    <p className="text-2xl font-bold mt-2 text-gray-900">{value}</p>
                </div>
                <div className={`p-3 rounded-full ${color}`}>
                    <Icon className="w-6 h-6 text-white" />
                </div>
            </div>
        </Link>
    );

    if (loading) return <div className="p-8">Loading dashboard...</div>;

    return (
        <div className="space-y-8">
            <div className="flex items-center space-x-3">
                <span className="text-4xl">🥛</span>
                <div>
                    <h2 className="text-3xl font-bold text-[#2C5282]">Dashboard</h2>
                    <p className="text-gray-500">Overview for {new Date().toLocaleDateString()}</p>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <StatCard
                    title="Today's Sales"
                    value={`₹${stats.todayTotal.toLocaleString()}`}
                    icon={DollarSign}
                    color="bg-gradient-to-br from-[#4A90E2] to-[#2C5282]"
                    link="/reports"
                />
                <StatCard
                    title="Total Products"
                    value={stats.productsCount}
                    icon={Package}
                    color="bg-gradient-to-br from-[#10B981] to-[#059669]"
                    link="/products"
                />
                <StatCard
                    title="Zero Stock Items"
                    value={stats.zeroStockCount}
                    icon={AlertTriangle}
                    color="bg-gradient-to-br from-[#F59E0B] to-[#D97706]"
                    link="/inventory"
                />
                <StatCard
                    title="Active Session"
                    value="Online"
                    icon={TrendingUp}
                    color="bg-gradient-to-br from-[#8B5CF6] to-[#7C3AED]"
                    link="/"
                />
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
                <h3 className="text-lg font-semibold text-gray-900 mb-4">Quick Actions</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {user?.roles === 'user' && (
                        <Link to="/inventory" className="flex items-center justify-center p-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-blue-500 hover:bg-blue-50 text-gray-600 hover:text-blue-600 transition-all">
                            <span className="font-medium">+ Enter Daily Stock</span>
                        </Link>
                    )}
                    {user?.roles === 'admin' && (
                        <Link to="/products" className="flex items-center justify-center p-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-blue-500 hover:bg-blue-50 text-gray-600 hover:text-blue-600 transition-all">
                            <span className="font-medium">+ Add New Product</span>
                        </Link>
                    )}
                    <Link to="/reports" className="flex items-center justify-center p-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-blue-500 hover:bg-blue-50 text-gray-600 hover:text-blue-600 transition-all">
                        <span className="font-medium">View Reports</span>
                    </Link>
                </div>
            </div>
        </div>
    );
};

export default Dashboard;
