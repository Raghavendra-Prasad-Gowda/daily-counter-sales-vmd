import { Link } from 'react-router-dom';
import VersionTag from '../VersionTag';
import clsx from 'clsx';

/** Sidebar for desktop (lg and up = 1024px+). The aside stretches the full page height (so the blue never stops
 *  short of the content); the inner panel is sticky so the menu stays in view while the page scrolls. */
const DesktopSidebar = ({ items, pathname }) => (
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
            {items.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.path;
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
);

export default DesktopSidebar;
