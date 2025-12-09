import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
    LayoutDashboard,
    ClipboardList,
    Package,
    DollarSign,
    FileText,
    LogOut,
    Menu,
    X,
    Users,
    BarChart3,
    FolderTree
} from 'lucide-react';
import { useState } from 'react';
import clsx from 'clsx';

import ConfirmationModal from '../components/ConfirmationModal';

const Layout = () => {
    const { user, logout } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isLogoutOpen, setIsLogoutOpen] = useState(false);

    const handleLogout = () => {
        setIsLogoutOpen(true);
    };

    const confirmLogout = () => {
        logout();
        navigate('/login');
        setIsLogoutOpen(false);
    };

    const navItems = [
        { path: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'user', 'salesperson'] },
        { path: '/inventory', label: 'Daily Counter Sales', icon: ClipboardList, roles: ['admin', 'user', 'salesperson'] },
        { path: '/aggregated', label: 'Aggregated Sales', icon: BarChart3, roles: ['admin'] },
        { path: '/products', label: 'Products', icon: Package, roles: ['admin'] },
        { path: '/categories', label: 'Categories', icon: FolderTree, roles: ['admin'] },
        { path: '/rates', label: 'Rate Sheet', icon: DollarSign, roles: ['admin'] },
        { path: '/reports', label: 'Reports', icon: FileText, roles: ['admin'] },
        { path: '/users', label: 'Users', icon: Users, roles: ['admin'] },
    ];

    const filteredNavItems = navItems.filter(item => item.roles.includes(user?.roles));

    return (
        <div className="min-h-screen bg-[#FEFDFB] flex">
            {/* Sidebar for Desktop */}
            <aside className="hidden md:flex flex-col w-64 bg-gradient-to-b from-[#2C5282] to-[#4A90E2] text-white">
                <div className="p-6 border-b border-white/20">
                    <div className="flex items-center space-x-2">
                        <span className="text-3xl">🥛</span>
                        <div>
                            <h1 className="text-lg font-bold">Vikas Milk Dairy</h1>
                            <p className="text-xs text-blue-100">Sales Counter System</p>
                        </div>
                    </div>
                    <p className="text-xs text-blue-100 mt-3">Welcome, {user?.username}</p>
                </div>

                <nav className="flex-1 p-4 space-y-1">
                    {filteredNavItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = location.pathname === item.path;
                        return (
                            <Link
                                key={item.path}
                                to={item.path}
                                className={clsx(
                                    "flex items-center px-4 py-3 text-sm font-medium rounded-lg transition-colors",
                                    isActive
                                        ? "bg-white/20 text-white backdrop-blur-sm"
                                        : "text-blue-100 hover:bg-white/10"
                                )}
                            >
                                <Icon className="w-5 h-5 mr-3" />
                                {item.label}
                            </Link>
                        );
                    })}
                </nav>

                <div className="p-4 border-t border-white/20">
                    <button
                        onClick={handleLogout}
                        className="flex items-center w-full px-4 py-2 text-sm font-medium text-white rounded-lg hover:bg-white/10 transition-colors"
                    >
                        <LogOut className="w-5 h-5 mr-3" />
                        Logout
                    </button>
                </div>
            </aside>

            {/* Mobile Header */}
            <div className="md:hidden fixed top-0 left-0 right-0 h-16 bg-gradient-to-r from-[#2C5282] to-[#4A90E2] flex items-center justify-between px-4 z-20">
                <div className="flex items-center space-x-2 text-white">
                    <span className="text-2xl">🥛</span>
                    <h1 className="text-base font-bold">Vikas Milk Dairy</h1>
                </div>
                <button onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} className="text-white">
                    {isMobileMenuOpen ? <X /> : <Menu />}
                </button>
            </div>

            {/* Mobile Menu */}
            {isMobileMenuOpen && (
                <div className="md:hidden fixed inset-0 bg-gray-800 bg-opacity-50 z-10" onClick={() => setIsMobileMenuOpen(false)}>
                    <div className="absolute top-16 left-0 w-64 h-[calc(100vh-4rem)] bg-white shadow-xl p-4" onClick={e => e.stopPropagation()}>
                        <nav className="space-y-1">
                            {filteredNavItems.map((item) => {
                                const Icon = item.icon;
                                const isActive = location.pathname === item.path;
                                return (
                                    <Link
                                        key={item.path}
                                        to={item.path}
                                        onClick={() => setIsMobileMenuOpen(false)}
                                        className={clsx(
                                            "flex items-center px-4 py-3 text-sm font-medium rounded-lg transition-colors",
                                            isActive
                                                ? "bg-blue-50 text-blue-700"
                                                : "text-gray-700 hover:bg-gray-100"
                                        )}
                                    >
                                        <Icon className="w-5 h-5 mr-3" />
                                        {item.label}
                                    </Link>
                                );
                            })}
                            <button
                                onClick={handleLogout}
                                className="flex items-center w-full px-4 py-3 text-sm font-medium text-red-600 rounded-lg hover:bg-red-50 transition-colors mt-4"
                            >
                                <LogOut className="w-5 h-5 mr-3" />
                                Logout
                            </button>
                        </nav>
                    </div>
                </div>
            )}

            {/* Main Content */}
            <main className="flex-1 overflow-auto md:p-8 p-4 pt-20 md:pt-8">
                <Outlet />
            </main>

            <ConfirmationModal
                isOpen={isLogoutOpen}
                onClose={() => setIsLogoutOpen(false)}
                onConfirm={confirmLogout}
                title="Confirm Logout"
                message="Are you sure you want to log out of the application?"
                confirmText="Logout"
                isDanger={true}
            />
        </div>
    );
};

export default Layout;
