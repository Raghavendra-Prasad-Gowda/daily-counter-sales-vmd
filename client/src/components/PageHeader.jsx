/** The heading card at the top of every page: title and subtitle on the left, page actions on the right. */
const PageHeader = ({ title, subtitle, children }) => (
    <div className="no-print bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-4">
        <div className="min-w-0">
            <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">{title}</h2>
            {subtitle && <div className="mt-1 text-sm text-gray-500">{subtitle}</div>}
        </div>
        {children}
    </div>
);

export default PageHeader;
