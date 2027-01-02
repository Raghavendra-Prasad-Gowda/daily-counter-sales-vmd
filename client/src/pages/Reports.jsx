import { useState } from 'react';
import { BarChart3, Users, Wallet, FileText } from 'lucide-react';
import clsx from 'clsx';
import CustomerCreditReport from '../components/CustomerCreditReport';
import CustomerStatementReport from '../components/CustomerStatementReport';
import PageHeader from '../components/PageHeader';
import CounterSalesReport from '../components/reports/CounterSalesReport';
import SalespersonReport from '../components/reports/SalespersonReport';

// ─── Main Reports Page ────────────────────────────────────────────────────────
const TABS = [
    { id: 'counter', label: 'Counter Sales Report', icon: BarChart3, description: 'Total sold & sales across all shifts for any date range' },
    { id: 'salesperson', label: 'Salesperson Report', icon: Users, description: 'Individual salesperson sales, earnings & profit' },
    { id: 'customerCredit', label: 'Customer Credit Report', icon: Wallet, description: 'Credit given to customers and amounts recovered, by who added it' },
    { id: 'customerStatement', label: 'Customer Statement', icon: FileText, description: 'One customer\'s ledger for a date range, with running balance' }
];

const Reports = () => {
    const [activeTab, setActiveTab] = useState('counter');

    return (
        <div className="space-y-6">
            {/* Page Header */}
            <PageHeader title="Reports" subtitle="Generate and print sales reports for any date range" />

            {/* Tab Switcher */}
            <div className="no-print">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {TABS.map(tab => {
                        const Icon = tab.icon;
                        const active = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id)}
                                className={clsx(
                                    'flex items-center gap-4 p-4 md:p-5 rounded-xl border-2 text-left transition-all touch-manipulation min-h-[64px]',
                                    active
                                        ? 'border-blue-500 bg-blue-50 shadow-md'
                                        : 'border-gray-200 bg-white hover:border-blue-300 hover:bg-blue-50/50'
                                )}
                            >
                                <div className={clsx(
                                    'w-10 h-10 md:w-11 md:h-11 rounded-xl flex items-center justify-center shrink-0',
                                    active ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500'
                                )}>
                                    <Icon className="w-5 h-5" />
                                </div>
                                <div>
                                    <p className={clsx('font-bold text-sm md:text-base', active ? 'text-blue-800' : 'text-gray-700')}>
                                        {tab.label}
                                    </p>
                                    <p className="text-xs text-gray-500 mt-0.5">{tab.description}</p>
                                </div>
                                {active && <div className="ml-auto w-2 h-2 rounded-full bg-blue-500 shrink-0" />}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Active Report */}
            {activeTab === 'counter' && <CounterSalesReport />}
            {activeTab === 'salesperson' && <SalespersonReport />}
            {activeTab === 'customerCredit' && <CustomerCreditReport />}
            {activeTab === 'customerStatement' && <CustomerStatementReport />}
        </div>
    );
};

export default Reports;
