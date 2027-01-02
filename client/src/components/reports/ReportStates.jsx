import { AlertCircle, Printer } from 'lucide-react';

export const ReportLoading = () => (
    <div className="flex flex-col items-center justify-center py-16 gap-4 bg-white rounded-2xl border border-gray-200 shadow-md">
        <span className="text-5xl animate-bounce">🥛</span>
        <p className="text-blue-700 font-semibold">Loading report…</p>
    </div>
);

export const ReportEmpty = ({ children }) => (
    <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
        <AlertCircle className="w-10 h-10 mb-2" />
        <p className="text-lg font-medium">{children}</p>
    </div>
);

export const PrintButton = () => (
    <button
        onClick={() => window.print()}
        className="flex items-center gap-2 px-4 py-2 md:py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium text-sm touch-manipulation min-h-[44px] md:ml-auto"
    >
        <Printer className="w-4 h-4" /> Print Report
    </button>
);

/** The card an on-screen report table scrolls inside. */
export const ScreenTable = ({ children }) => (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div
            className="overflow-x-auto overflow-y-auto max-h-[65vh]"
            style={{ WebkitOverflowScrolling: 'touch' }}
        >
            <table className="min-w-full text-sm border-separate border-spacing-0">
                {children}
            </table>
        </div>
    </div>
);
