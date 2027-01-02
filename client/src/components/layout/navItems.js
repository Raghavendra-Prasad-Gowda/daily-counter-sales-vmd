import { LayoutDashboard, ClipboardList, Package, DollarSign, FileText, Users, BarChart3, FolderTree, Settings as SettingsIcon, LayoutList, ShieldCheck, Wallet, HandCoins } from 'lucide-react';

/** The side menu, in order, and who sees each entry. */
export const NAV_ITEMS = [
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
