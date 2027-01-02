import { Save, CheckCircle, ChevronsDown, ChevronsUp, IndianRupee, Lock } from 'lucide-react';

/** The summary bar used by the salesperson page: shift total, expand / collapse, Save and Finalize. */
const ActionBar = ({ dailyTotal, onExpandAll, onCollapseAll, canSubmit, shiftLocked, saving, finalizing, isDisabled, prevShiftFinalized, onSave, onFinalize }) => (
    <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-4 -mx-6 -mt-6 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Totals */}
            <div className="flex flex-wrap gap-3">
                <div className="flex items-center gap-4 bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-3 rounded-xl shadow-lg text-white">
                    <div className="p-2 bg-white/20 rounded-lg backdrop-blur-sm">
                        <IndianRupee className="w-6 h-6 text-white" />
                    </div>
                    <div>
                        <p className="text-xs font-medium text-blue-100 uppercase tracking-widest">My Shift Sales</p>
                        <p className="text-2xl font-bold tracking-tight">
                            {dailyTotal.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }).replace('₹', '')}
                        </p>
                    </div>
                </div>
            </div>

            {/* Buttons */}
            <div className="flex flex-wrap gap-2 items-center">
                <button onClick={onExpandAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200">
                    <ChevronsDown className="w-4 h-4" /> Expand All
                </button>
                <button onClick={onCollapseAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200">
                    <ChevronsUp className="w-4 h-4" /> Collapse All
                </button>

                {canSubmit && (
                    <>
                        {/* Save (interim, no lock) */}
                        <button
                            onClick={onSave}
                            disabled={saving || isDisabled}
                            className="flex items-center gap-2 px-5 py-2.5 bg-gray-700 text-white hover:bg-gray-800 rounded-lg font-semibold shadow-md disabled:opacity-50"
                        >
                            <Save className="w-4 h-4" />
                            Save
                        </button>

                        {/* Finalize & Submit (saves + locks shift) */}
                        <button
                            onClick={onFinalize}
                            disabled={finalizing || isDisabled || !prevShiftFinalized}
                            title={!prevShiftFinalized ? 'Previous shift must be finalized first' : undefined}
                            className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg font-semibold shadow-md disabled:opacity-50"
                        >
                            <Lock className="w-4 h-4" />
                            {finalizing ? 'Finalizing...' : 'Finalize & Submit'}
                        </button>
                    </>
                )}

                {shiftLocked && (
                    <span className="flex items-center gap-2 px-4 py-2.5 bg-green-100 text-green-700 rounded-lg font-medium text-sm border border-green-200">
                        <CheckCircle className="w-4 h-4" /> Shift Finalized
                    </span>
                )}
            </div>
        </div>
    </div>
);

/** The sticky row used elsewhere (admin), which may also offer to save the layout (`onSaveLayout`). */
const ActionRow = ({ onExpandAll, onCollapseAll, canSubmit, saving, finalizing, isDisabled, prevShiftFinalized, onSave, onFinalize, onSaveLayout, savingLayout }) => (
    <div className="flex justify-between items-center sticky top-[380px] z-10 bg-white py-4 -mx-4 px-4 rounded-lg shadow-sm border-b border-gray-200">
        {onSaveLayout && (
            <button onClick={onSaveLayout} disabled={savingLayout}
                className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg font-semibold shadow-md disabled:opacity-50">
                <Save className="w-5 h-5" /> {savingLayout ? 'Saving Layout...' : 'Save Layout'}
            </button>
        )}
        <div className={`flex gap-2 ${onSaveLayout ? '' : 'ml-auto'}`}>
            <button onClick={onExpandAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200">
                <ChevronsDown className="w-4 h-4" /> Expand All
            </button>
            <button onClick={onCollapseAll} className="flex items-center gap-2 px-4 py-2 bg-gray-50 text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200">
                <ChevronsUp className="w-4 h-4" /> Collapse All
            </button>
            {canSubmit && (
                <>
                    <button onClick={onSave} disabled={saving || isDisabled}
                        className="flex items-center gap-2 px-5 py-2.5 bg-gray-700 text-white hover:bg-gray-800 rounded-lg font-semibold shadow-md disabled:opacity-50">
                        <Save className="w-4 h-4" /> Save
                    </button>
                    <button
                        onClick={onFinalize}
                        disabled={finalizing || isDisabled || !prevShiftFinalized}
                        title={!prevShiftFinalized ? 'Previous shift must be finalized first' : undefined}
                        className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg font-semibold shadow-md disabled:opacity-50">
                        <Lock className="w-4 h-4" /> {finalizing ? 'Finalizing...' : 'Finalize & Submit'}
                    </button>
                </>
            )}
        </div>
    </div>
);

const StockActions = ({ inBar, ...props }) => (inBar ? <ActionBar {...props} /> : <ActionRow {...props} />);

export default StockActions;
