import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import { DollarSign, Package, TrendingUp, Award } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';

const Dashboard = () => {
    const { user } = useAuth();

    // Redirect salesperson to inventory as they shouldn't see dashboard stats
    if (user?.roles === 'salesperson') {
        return <Navigate to="/inventory" replace />;
    }

    const [stats, setStats] = useState({
        todayTotal: 0,
        dailyProfit: 0,
        productsCount: 0,
        topProduct: null,
        items: []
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

                setStats({
                    todayTotal: report.totalAmount,
                    dailyProfit: report.totalProfit || 0,
                    productsCount: products.length,
                    topProduct: report.topProduct ? report.topProduct.name : 'N/A',
                    items: report.items || []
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
                    <p className="text-2xl font-bold mt-2 text-gray-900 truncate max-w-[140px]" title={value}>{value}</p>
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
                    <h2 className="text-3xl font-bold text-gray-900">Dashboard</h2>
                    <p className="text-gray-500">Overview for {new Date().toLocaleDateString()}</p>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <StatCard
                    title="Today's Sales"
                    value={`₹${stats.todayTotal.toLocaleString('en-IN')}`}
                    icon={DollarSign}
                    color="bg-gradient-to-br from-[#4A90E2] to-[#2C5282]"
                    link="/reports"
                />
                <StatCard
                    title="Today's Profit"
                    value={`₹${stats.dailyProfit.toLocaleString('en-IN')}`}
                    icon={TrendingUp}
                    color="bg-gradient-to-br from-[#10B981] to-[#059669]"
                    link="/reports"
                />
                <StatCard
                    title="Total Products"
                    value={stats.productsCount}
                    icon={Package}
                    color="bg-gradient-to-br from-[#F59E0B] to-[#D97706]"
                    link="/products"
                />
                <StatCard
                    title="Today's Top Product"
                    value={stats.topProduct}
                    icon={Award}
                    color="bg-gradient-to-br from-[#8B5CF6] to-[#7C3AED]"
                    link="/reports"
                />
            </div>

            {/* Sales Distribution Graph */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
                <div className="flex items-center justify-between mb-6">
                    <h3 className="text-lg font-bold text-gray-900">Today's Sales Distribution</h3>
                    <Link to="/reports" className="text-sm text-blue-600 hover:text-blue-700 font-medium">View Full Report</Link>
                </div>

                {stats.items.length > 0 ? (
                    (() => {
                        // Prepare Data for Donut Chart
                        const sortedItems = [...stats.items].sort((a, b) => b.total_sales - a.total_sales);
                        const topItems = sortedItems.slice(0, 5);
                        const otherItems = sortedItems.slice(5);
                        const otherTotal = otherItems.reduce((sum, item) => sum + item.total_sales, 0);

                        const chartData = [...topItems];
                        if (otherTotal > 0) {
                            chartData.push({ productName: 'Others', total_sales: otherTotal });
                        }

                        const total = chartData.reduce((sum, item) => sum + item.total_sales, 0);
                        const colors = ['#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#9CA3AF']; // Blue, Green, Amber, Purple, Pink, Gray

                        // Generate Conic Gradient
                        let currentAngle = 0;
                        const gradientParts = chartData.map((item, index) => {
                            const percentage = (item.total_sales / total) * 100;
                            const start = currentAngle;
                            const end = currentAngle + percentage;
                            currentAngle = end;
                            return `${colors[index % colors.length]} ${start}% ${end}%`;
                        });
                        const gradientString = `conic-gradient(${gradientParts.join(', ')})`;

                        return (
                            <div className="flex flex-col md:flex-row items-center justify-around gap-8">
                                {/* Donut Chart */}
                                <div className="relative w-48 h-48 rounded-full shadow-inner" style={{ background: gradientString }}>
                                    <div className="absolute inset-0 m-6 bg-white rounded-full flex items-center justify-center flex-col">
                                        <span className="text-xs text-gray-400 font-medium">Total</span>
                                        <span className="text-lg font-bold text-gray-900">₹{Math.round(total).toLocaleString('en-IN')}</span>
                                    </div>
                                </div>

                                {/* Legend */}
                                <div className="w-full md:w-1/2 space-y-3">
                                    {chartData.map((item, index) => {
                                        const percentage = ((item.total_sales / total) * 100).toFixed(1);
                                        return (
                                            <div key={index} className="flex items-center justify-between group">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: colors[index % colors.length] }}></div>
                                                    <span className="text-sm font-medium text-gray-700">{item.productName}</span>
                                                </div>
                                                <div className="flex items-center gap-4">
                                                    <span className="text-xs text-gray-500 font-medium bg-gray-50 px-2 py-1 rounded">{percentage}%</span>
                                                    <span className="text-sm font-bold text-gray-900">₹{item.total_sales.toLocaleString('en-IN')}</span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })()
                ) : (
                    <div className="text-center py-12 bg-gray-50 rounded-lg border border-dashed border-gray-300">
                        <TrendingUp className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                        <p className="text-gray-500 font-medium">No sales data recorded today.</p>
                        <p className="text-sm text-gray-400 mt-1">Add inventory to see stats.</p>
                    </div>
                )}
            </div>
        </div>
    );
};

export default Dashboard;

