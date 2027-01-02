import { Link } from 'react-router-dom';
import { LogOut, Menu, Settings as SettingsIcon, ChevronDown } from 'lucide-react';

/** The signed-in user at the top right, with Settings and Logout. */
const UserMenu = ({ user, open, setOpen, onLogout }) => (
    <div className="relative">
        <button
            onClick={() => setOpen(!open)}
            className="flex items-center gap-3 px-4 py-2 bg-white/10 hover:bg-white/20 backdrop-blur-sm rounded-lg border border-white/20 transition-all duration-200 group"
        >
            <div className="w-9 h-9 bg-gradient-to-br from-white/30 to-white/10 rounded-full flex items-center justify-center text-white font-bold text-sm border-2 border-white/40 shadow-lg">
                {user?.username?.charAt(0).toUpperCase()}
            </div>
            <div className="text-left">
                <p className="text-sm font-semibold text-white">{user?.username}</p>
                <p className="text-xs text-blue-100 capitalize">{user?.role}</p>
            </div>
            <ChevronDown className={`w-4 h-4 text-white/80 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        </button>

        {/* Dropdown Menu */}
        {open && (
            <>
                {/* Backdrop to close menu when clicking outside */}
                <div
                    className="fixed inset-0 z-40"
                    onClick={() => setOpen(false)}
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
                            onClick={() => setOpen(false)}
                            className="flex items-center gap-3 px-4 py-2.5 text-gray-700 hover:bg-blue-50 transition-colors group"
                        >
                            <SettingsIcon className="w-5 h-5 text-gray-500 group-hover:text-blue-600 transition-colors" />
                            <span className="text-sm font-medium">Settings</span>
                        </Link>

                        <button
                            onClick={() => {
                                setOpen(false);
                                onLogout();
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
);

export default UserMenu;
