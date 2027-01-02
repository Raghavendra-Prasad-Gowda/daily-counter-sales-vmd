import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useState } from 'react';
import ConfirmationModal from '../components/ConfirmationModal';
import DesktopSidebar from './layout/DesktopSidebar';
import MobileMenu from './layout/MobileMenu';
import UserMenu from './layout/UserMenu';
import { NAV_ITEMS } from './layout/navItems';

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

    const filteredNavItems = NAV_ITEMS.filter(item => {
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
            <DesktopSidebar items={filteredNavItems} pathname={location.pathname} />
            <MobileMenu items={filteredNavItems} pathname={location.pathname} open={isMobileMenuOpen} setOpen={setIsMobileMenuOpen} onLogout={handleLogout} />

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

                    <UserMenu user={user} open={isUserMenuOpen} setOpen={setIsUserMenuOpen} onLogout={handleLogout} />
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
