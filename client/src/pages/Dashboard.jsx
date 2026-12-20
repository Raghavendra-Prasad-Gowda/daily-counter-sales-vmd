import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import { IndianRupee, Package, TrendingUp, Award, Calendar } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import Notification from '../components/Notification';

import { getIndiaDate } from '../utils/dateUtils';

const Dashboard = () => {
    const { user } = useAuth();
    const isAdmin = user?.role === 'admin' || user?.isSuperAdmin;

    const [date, setDate] = useState(getIndiaDate());
    const [stats, setStats] = useState({
        todayTotal: 0,
        dailyProfit: 0,
        productsCount: 0,
        topProduct: null,
        items: []
    });
    const [loading, setLoading] = useState(true);
    const [notification, setNotification] = useState(null);

    useEffect(() => {
        const controller = new AbortController();

        const fetchStats = async () => {
            try {
                const [reportRes, productsRes] = await Promise.all([
                    api.get(`/api/reports/daily/${date}`, { signal: controller.signal }),
                    api.get('/api/products', { signal: controller.signal })
                ]);

                const report = reportRes.data;
                const products = productsRes.data;

                setStats({
                    todayTotal: report.totalAmount,
                    dailyProfit: report.totalProfit || 0,
                    productsCount: products.length,
                    topProduct: report.topProduct || 'N/A',
                    items: report.items || []
                });
            } catch (error) {
                if (error.name !== 'CanceledError' && error.name !== 'AbortError') {
                    setNotification({ type: 'error', message: 'Failed to load dashboard data. Please refresh.' });
                }
            } finally {
                setLoading(false);
            }
        };

        fetchStats();
        return () => controller.abort();
    }, [date]);

    const StatCard = ({ title, value, icon: Icon, color, link, bgClass }) => (
        <Link to={link} className={`${bgClass || 'bg-white'} p-6 rounded-xl shadow-sm border border-gray-100 hover:shadow-md transition-shadow relative overflow-hidden group`}>
            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                <Icon className="w-24 h-24" />
            </div>
            <div className="flex items-center justify-between relative z-10">
                <div>
                    <p className="text-sm font-medium text-gray-600 uppercase tracking-wide">{title}</p>
                    <p className="text-2xl font-bold mt-2 text-gray-900 truncate max-w-[140px]" title={value}>{value}</p>
                </div>
                <div className={`p-3 rounded-xl shadow-md ${color} transform group-hover:scale-110 transition-transform`}>
                    <Icon className="w-6 h-6 text-white" />
                </div>
            </div>
        </Link>
    );

    if (loading) return (
        <div className="flex flex-col items-center justify-center py-16 gap-4">
            <span className="text-5xl animate-bounce">🥛</span>
            <p className="text-blue-700 font-semibold tracking-wide">Loading dashboard…</p>
        </div>
    );

    return (
        <div className="space-y-8">
            {notification && (
                <Notification
                    type={notification.type}
                    message={notification.message}
                    onClose={() => setNotification(null)}
                />
            )}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-6">
                <div className="flex items-center gap-3">
                    <span className="text-4xl">🥛</span>
                    <h1 className="text-3xl font-extrabold text-gray-900 sm:text-4xl">
                        Daily Sales Overview - Vikas Milk Dairy
                    </h1>
                </div>
            </div>

            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-start gap-6">
                <div className="flex items-center gap-4 w-full sm:w-auto">
                    <div className="flex items-center gap-3">
                        <span className="text-sm font-bold text-gray-700 whitespace-nowrap">Sales Overview for</span>
                        <input
                            type="date"
                            aria-label="Sales overview date"
                            value={date}
                            max={getIndiaDate()}
                            onChange={(e) => setDate(e.target.value)}
                            className="bg-white border border-gray-300 text-gray-900 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2.5 shadow-sm"
                        />
                    </div>
                    <div className="h-8 w-px bg-gray-300 hidden sm:block"></div>
                    <div className="hidden sm:flex items-center gap-2 p-1.5 bg-blue-50/80 rounded-full px-4 border border-blue-100">
                        <span className="text-sm font-bold text-blue-800">{new Date(date).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <StatCard
                    title="Total Sales"
                    value={`₹${stats.todayTotal.toLocaleString('en-IN')}`}
                    icon={IndianRupee}
                    color="bg-gradient-to-br from-blue-500 to-blue-700"
                    bgClass="bg-blue-50"
                    link={isAdmin ? `/reports?date=${date}` : "#"}
                />

                {isAdmin && (
                    <StatCard
                        title="Daily Profit"
                        value={`₹${stats.dailyProfit.toLocaleString('en-IN')}`}
                        icon={TrendingUp}
                        color="bg-gradient-to-br from-emerald-500 to-emerald-700"
                        bgClass="bg-emerald-50"
                        link={`/reports?date=${date}`}
                    />
                )}

                <StatCard
                    title="Total Products"
                    value={stats.productsCount}
                    icon={Package}
                    color="bg-gradient-to-br from-amber-500 to-amber-700"
                    bgClass="bg-amber-50"
                    link="/products"
                />

                <StatCard
                    title="Top Product"
                    value={stats.topProduct}
                    icon={Award}
                    color="bg-gradient-to-br from-purple-500 to-purple-700"
                    bgClass="bg-purple-50"
                    link={isAdmin ? `/reports?date=${date}` : "#"}
                />
            </div>

            {/* Sales Distribution Graph */}
            {isAdmin && (
                <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6">
                    <div className="flex items-center justify-between mb-6">
                        <h3 className="text-lg font-bold text-gray-900">Sales Distribution</h3>
                        <Link to={`/reports?date=${date}`} className="text-sm text-blue-600 hover:text-blue-700 font-medium">View Full Report</Link>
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
                                        <div className="absolute inset-0 m-6 bg-white/90 backdrop-blur rounded-full flex items-center justify-center flex-col">
                                            <span className="text-xs text-gray-400 font-medium">Total</span>
                                            <span className="text-lg font-bold text-gray-900">₹{total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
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
                            <p className="text-gray-500 font-medium">No sales data recorded for this date.</p>
                            <p className="text-sm text-gray-400 mt-1">Add inventory to see stats.</p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default Dashboard;

