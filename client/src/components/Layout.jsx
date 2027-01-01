import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import VersionTag from './VersionTag';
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
    FolderTree,
    Settings as SettingsIcon,
    ChevronDown,
    User as UserIcon,
    LayoutList,
    ShieldCheck,
    Wallet,
    HandCoins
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
    const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

    const handleLogout = () => {
        setIsLogoutOpen(true);
    };

    const confirmLogout = () => {
        logout();
        navigate('/login');
        setIsLogoutOpen(false);
    };

    const navItems = [
        { path: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'salesperson'] },
        { path: '/inventory', label: 'Daily Sales Counter', icon: ClipboardList, roles: ['admin', 'salesperson'] },
        { path: '/aggregated', label: 'Aggregated Sales', icon: BarChart3, roles: ['admin'] },
        { path: '/customers/daily-summary/salespersons', label: 'Aggregated Credit', icon: HandCoins, roles: ['admin'] },
        { path: '/breakdown', label: 'Sales Breakdown', icon: LayoutList, roles: ['admin'] },
        { path: '/products', label: 'Products', icon: Package, roles: ['admin'] },
        { path: '/categories', label: 'Categories', icon: FolderTree, roles: ['admin'] },
        { path: '/rates', label: 'Rate Sheet', icon: DollarSign, roles: ['admin'] },
        { path: '/reports', label: 'Reports', icon: FileText, roles: ['admin'] },
        { path: '/customers', label: 'Customer Credit', icon: Wallet, roles: ['admin'] },
        { path: '/sales-credit', label: 'Customer Credit', icon: Wallet, roles: ['salesperson'] },
        { path: '/sales-credit/report', label: 'My Credit Report', icon: HandCoins, roles: ['salesperson'] },
        { path: '/users', label: 'Users', icon: Users, roles: ['admin'] },
        { path: '/settings', label: 'Settings', icon: SettingsIcon, roles: ['admin', 'salesperson'] },
        { path: '/audit-logs', label: 'Audit Logs', icon: ShieldCheck, roles: ['admin'], superAdminOnly: true },
    ];

    const filteredNavItems = navItems.filter(item => {
        if (!item.roles.includes(user?.role)) return false;
        if (item.superAdminOnly && !user?.isSuperAdmin) return false;
        return true;
    });

    // The most specific menu entry that contains this page, so /customers/bulk is still "Customer Credit".
    const pageTitle = filteredNavItems
        .filter(({ path }) => location.pathname === path || location.pathname.startsWith(`${path}/`))
        .sort((a, b) => b.path.length - a.path.length)[0]?.label || 'Dashboard';

    return (
        <div className="min-h-screen bg-[#FEFDFB] flex print:block print:min-h-0 print:bg-white">
            {/* Sidebar for Desktop (lg and up = 1024px+) */}
            {/* The aside stretches the full page height (so the blue never stops short of the content);
                the inner panel is sticky so the menu stays in view while the page scrolls. */}
            <aside className="hidden lg:block w-64 shrink-0 bg-gradient-to-b from-[#2C5282] to-[#4A90E2] text-white z-30">
              <div className="sticky top-0 h-screen flex flex-col overflow-y-auto">
                <div className="py-4 px-6 border-b border-white/20">
                    <div className="flex items-center space-x-2">
                        <span className="text-3xl">🥛</span>
                        <div>
                            <h1 className="text-lg font-bold">Vikas Milk Dairy</h1>
                            <p className="text-xs text-blue-100">Sales Counter System</p>
                        </div>
                    </div>
                </div>

                <nav className="flex-1 p-4 space-y-1">
                    {filteredNavItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = location.pathname === item.path;
                        return (
                            <Link
                                key={item.path}
                                to={item.path}
                                aria-current={isActive ? 'page' : undefined}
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
                <VersionTag className="px-6 pb-3 text-blue-100/70" />
              </div>
            </aside>

            {/* Mobile/Tablet Header */}
            <div className="lg:hidden fixed top-0 left-0 right-0 h-16 md:h-20 bg-gradient-to-r from-[#2C5282] to-[#4A90E2] flex items-center justify-between px-4 md:px-6 z-40">
                <div className="flex items-center space-x-2 text-white">
                    <span className="text-2xl md:text-3xl">🥛</span>
                    <div>
                        <h1 className="text-base md:text-lg font-bold">Vikas Milk Dairy</h1>
                        <p className="hidden md:block text-xs text-blue-100">Sales Counter System</p>
                    </div>
                </div>
                <button onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} className="text-white p-2 md:p-3 touch-manipulation">
                    {isMobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
                </button>
            </div>

            {/* Mobile/Tablet Sidebar Overlay */}
            <div
                className={clsx(
                    "lg:hidden fixed inset-0 bg-black/50 z-40 transition-opacity duration-300",
                    isMobileMenuOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
                )}
                onClick={() => setIsMobileMenuOpen(false)}
            />

            {/* Mobile/Tablet Sidebar Drawer */}
            <div
                className={clsx(
                    "lg:hidden fixed top-0 left-0 w-72 md:w-80 h-full bg-gradient-to-b from-[#2C5282] to-[#4A90E2] text-white shadow-2xl z-50 transform transition-transform duration-300 ease-in-out flex flex-col",
                    isMobileMenuOpen ? "translate-x-0" : "-translate-x-full"
                )}
                onClick={e => e.stopPropagation()}
            >
                {/* Sidebar Header */}
                <div className="py-4 px-6 border-b border-white/20 flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                        <span className="text-2xl">🥛</span>
                        <div>
                            <h1 className="text-base font-bold">Vikas Milk Dairy</h1>
                            <p className="text-xs text-blue-100">Sales Counter System</p>
                        </div>
                    </div>
                    <button onClick={() => setIsMobileMenuOpen(false)} className="text-white p-1">
                        <X size={22} />
                    </button>
                </div>

                {/* Sidebar Nav */}
                <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
                    {filteredNavItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = location.pathname === item.path;
                        return (
                            <Link
                                key={item.path}
                                to={item.path}
                                aria-current={isActive ? 'page' : undefined}
                                onClick={() => setIsMobileMenuOpen(false)}
                                className={clsx(
                                    "flex items-center px-4 py-3 md:py-4 text-sm md:text-base font-medium rounded-lg transition-colors touch-manipulation",
                                    isActive
                                        ? "bg-white/20 text-white backdrop-blur-sm"
                                        : "text-blue-100 hover:bg-white/10"
                                )}
                            >
                                <Icon className="w-5 h-5 md:w-6 md:h-6 mr-3" />
                                {item.label}
                            </Link>
                        );
                    })}
                </nav>

                {/* Sidebar Footer */}
                <div className="p-4 border-t border-white/20">
                    <button
                        onClick={handleLogout}
                        className="flex items-center w-full px-4 py-3 md:py-4 text-sm md:text-base font-medium text-red-300 rounded-lg hover:bg-white/10 transition-colors touch-manipulation"
                    >
                        <LogOut className="w-5 h-5 md:w-6 md:h-6 mr-3" />
                        Logout
                    </button>
                    <VersionTag className="px-4 pt-2 text-blue-100/70" />
                </div>
            </div>

            {/* Main Content Area */}
            <div className="flex-1 min-w-0 flex flex-col print:block">
                {/* Top Navigation Bar - Desktop Only */}
                <div id="top-nav-bar" className="hidden lg:flex items-center justify-between px-8 py-4 bg-gradient-to-r from-[#2C5282] via-[#3668a0] to-[#3668a0] sticky top-0 z-40 shadow-lg border-b border-white/20">
                    <div className="flex items-center gap-2">
                        <div className="h-8 w-1 bg-white/80 rounded-full"></div>
                        <h2 className="text-lg font-semibold text-white">
                            {pageTitle}
                        </h2>
                    </div>

                    {/* Premium User Menu Dropdown */}
                    <div className="relative">
                        <button
                            onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                            className="flex items-center gap-3 px-4 py-2 bg-white/10 hover:bg-white/20 backdrop-blur-sm rounded-lg border border-white/20 transition-all duration-200 group"
                        >
                            <div className="w-9 h-9 bg-gradient-to-br from-white/30 to-white/10 rounded-full flex items-center justify-center text-white font-bold text-sm border-2 border-white/40 shadow-lg">
                                {user?.username?.charAt(0).toUpperCase()}
                            </div>
                            <div className="text-left">
                                <p className="text-sm font-semibold text-white">{user?.username}</p>
                                <p className="text-xs text-blue-100 capitalize">{user?.role}</p>
                            </div>
                            <ChevronDown className={`w-4 h-4 text-white/80 transition-transform duration-200 ${isUserMenuOpen ? 'rotate-180' : ''}`} />
                        </button>

                        {/* Dropdown Menu */}
                        {isUserMenuOpen && (
                            <>
                                {/* Backdrop to close menu when clicking outside */}
                                <div
                                    className="fixed inset-0 z-40"
                                    onClick={() => setIsUserMenuOpen(false)}
                                />

                                {/* Dropdown Content */}
                                <div className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-200">
                                    {/* User Info Header */}
                                    <div className="px-4 py-3 bg-gradient-to-r from-blue-50 to-indigo-50 border-b border-gray-200">
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-full flex items-center justify-center text-white font-bold shadow-md">
                                                {user?.username?.charAt(0).toUpperCase()}
                                            </div>
                                            <div>
                                                <p className="text-sm font-semibold text-gray-900">{user?.username}</p>
                                                <p className="text-xs text-gray-600 capitalize">{user?.role}</p>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Menu Items */}
                                    <div className="py-2">
                                        <Link
                                            to="/settings"
                                            onClick={() => setIsUserMenuOpen(false)}
                                            className="flex items-center gap-3 px-4 py-2.5 text-gray-700 hover:bg-blue-50 transition-colors group"
                                        >
                                            <SettingsIcon className="w-5 h-5 text-gray-500 group-hover:text-blue-600 transition-colors" />
                                            <span className="text-sm font-medium">Settings</span>
                                        </Link>

                                        <button
                                            onClick={() => {
                                                setIsUserMenuOpen(false);
                                                handleLogout();
                                            }}
                                            className="w-full flex items-center gap-3 px-4 py-2.5 text-red-600 hover:bg-red-50 transition-colors group"
                                        >
                                            <LogOut className="w-5 h-5 text-red-500 group-hover:text-red-700 transition-colors" />
                                            <span className="text-sm font-medium">Logout</span>
                                        </button>
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                </div>

                {/* Page Content */}
                <main className="flex-1 overflow-auto lg:p-8 p-4 pt-20 md:pt-24 lg:pt-6 print:overflow-visible print:p-0">
                    <Outlet />
                </main>
            </div>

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
