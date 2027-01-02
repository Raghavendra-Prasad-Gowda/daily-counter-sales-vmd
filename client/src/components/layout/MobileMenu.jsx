import { Link } from 'react-router-dom';
import VersionTag from '../VersionTag';
import { LogOut, Menu, X } from 'lucide-react';
import clsx from 'clsx';

/** Below lg: the top bar, and the drawer it opens over a dimmed page. */
const MobileMenu = ({ items, pathname, open, setOpen, onLogout }) => (
    <>
        {/* Mobile/Tablet Header */}
        <div className="lg:hidden fixed top-0 left-0 right-0 h-16 md:h-20 bg-gradient-to-r from-[#2C5282] to-[#4A90E2] flex items-center justify-between px-4 md:px-6 z-40">
            <div className="flex items-center space-x-2 text-white">
                <span className="text-2xl md:text-3xl">🥛</span>
                <div>
                    <h1 className="text-base md:text-lg font-bold">Vikas Milk Dairy</h1>
                    <p className="hidden md:block text-xs text-blue-100">Sales Counter System</p>
                </div>
            </div>
            <button onClick={() => setOpen(!open)} className="text-white p-2 md:p-3 touch-manipulation">
                {open ? <X size={24} /> : <Menu size={24} />}
            </button>
        </div>

        {/* Mobile/Tablet Sidebar Overlay */}
        <div
            className={clsx(
                "lg:hidden fixed inset-0 bg-black/50 z-40 transition-opacity duration-300",
                open ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
            )}
            onClick={() => setOpen(false)}
        />

        {/* Mobile/Tablet Sidebar Drawer */}
        <div
            className={clsx(
                "lg:hidden fixed top-0 left-0 w-72 md:w-80 h-full bg-gradient-to-b from-[#2C5282] to-[#4A90E2] text-white shadow-2xl z-50 transform transition-transform duration-300 ease-in-out flex flex-col",
                open ? "translate-x-0" : "-translate-x-full"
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
                <button onClick={() => setOpen(false)} className="text-white p-1">
                    <X size={22} />
                </button>
            </div>

            {/* Sidebar Nav */}
            <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
                {items.map((item) => {
                    const Icon = item.icon;
                    const isActive = pathname === item.path;
                    return (
                        <Link
                            key={item.path}
                            to={item.path}
                            aria-current={isActive ? 'page' : undefined}
                            onClick={() => setOpen(false)}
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
                    onClick={onLogout}
                    className="flex items-center w-full px-4 py-3 md:py-4 text-sm md:text-base font-medium text-red-300 rounded-lg hover:bg-white/10 transition-colors touch-manipulation"
                >
                    <LogOut className="w-5 h-5 md:w-6 md:h-6 mr-3" />
                    Logout
                </button>
                <VersionTag className="px-4 pt-2 text-blue-100/70" />
            </div>
        </div>
    </>
);

export default MobileMenu;
