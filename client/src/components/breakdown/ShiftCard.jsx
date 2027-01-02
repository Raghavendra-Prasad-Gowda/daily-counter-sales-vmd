import clsx from 'clsx';
import { CheckCircle, Clock, Users, ChevronsDown, ChevronsUp } from 'lucide-react';
import { formatAmount, formatFinalizedAt } from '../../utils/sheetFormat';
import ShiftTable from './ShiftTable';
import { byCategory, salesIn } from '../../utils/breakdownMath';

/** One shift: its status header, expand / collapse buttons and product table. */
const ShiftCard = ({ shift, shiftIdx, products, isCollapsed, onToggle, onExpandAll, onCollapseAll }) => {
    const sortedCats = byCategory(products);
    const catNames = sortedCats.map(([n]) => n);
    const totals = salesIn(products, shiftIdx);
    const finalizedLabel = formatFinalizedAt(shift.finalized_at, { withYear: true });

    return (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            {/* Shift header */}
            <div className={clsx(
                'px-5 py-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3',
                shift.is_finalized ? 'bg-green-700' : 'bg-amber-600'
            )}>
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 bg-white/20">
                        {shift.is_finalized
                            ? <CheckCircle className="w-5 h-5 text-white" />
                            : <Clock className="w-5 h-5 text-white" />}
                    </div>
                    <div>
                        <h3 className="text-white font-bold text-lg">
                            {shift.shift_name}
                        </h3>
                        {shift.user_names?.length > 0 && (
                            <p className="text-white/80 text-sm flex items-center gap-1">
                                <Users className="w-3.5 h-3.5" />{shift.user_names.join(', ')}
                            </p>
                        )}
                        {/* Finalization timestamp */}
                        {shift.is_finalized && finalizedLabel && (
                            <p className="text-white/70 text-xs mt-0.5 flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                Finalized on {finalizedLabel}
                                {shift.finalized_by && ` by ${shift.finalized_by}`}
                            </p>
                        )}
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="bg-white/20 rounded-xl px-4 py-2 text-center">
                        <p className="text-white/70 text-xs font-medium">Sales</p>
                        <p className="text-white font-bold text-base">{formatAmount(totals.sales)}</p>
                    </div>
                    <div className="bg-white/20 rounded-xl px-4 py-2 text-center">
                        <p className="text-white/70 text-xs font-medium">Profit</p>
                        <p className="text-white font-bold text-base">{formatAmount(totals.profit)}</p>
                    </div>
                    {shift.is_finalized ? (
                        <span className="bg-white/20 text-white text-xs font-semibold px-3 py-1.5 rounded-full">
                            ✓ Finalized
                        </span>
                    ) : (
                        <span className="bg-white/20 text-white text-xs font-semibold px-3 py-1.5 rounded-full">
                            ⏳ Pending
                        </span>
                    )}
                </div>
            </div>

            {/* Expand / Collapse toolbar */}
            <div className="flex gap-2 px-4 py-3 border-b border-gray-200 bg-gray-50">
                <button onClick={() => onExpandAll(catNames)}
                    className="flex items-center gap-2 px-3 py-2 md:px-4 md:py-2.5 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-xs md:text-sm font-medium border border-gray-200 touch-manipulation min-h-[44px]">
                    <ChevronsDown className="w-3.5 h-3.5" /> Expand All
                </button>
                <button onClick={() => onCollapseAll(catNames)}
                    className="flex items-center gap-2 px-3 py-2 md:px-4 md:py-2.5 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-xs md:text-sm font-medium border border-gray-200 touch-manipulation min-h-[44px]">
                    <ChevronsUp className="w-3.5 h-3.5" /> Collapse All
                </button>
            </div>

            <ShiftTable shift={shift} shiftIdx={shiftIdx} products={products} categories={sortedCats}
                isCollapsed={isCollapsed} onToggle={onToggle} />
        </div>
    );
};

export default ShiftCard;
