import { Lock, CheckCircle, AlertTriangle } from 'lucide-react';

/** The lock and previous-shift notices above the stock sheet. */
const SheetBanners = ({ user, lockStatus, shiftLocks, myShiftLock, prevShiftBanner, onDismiss }) => {
    const isAdmin = user?.role === 'admin';

    return (
        <>
            {/* Day-level lock status banner */}
            {lockStatus?.is_locked && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded-lg flex items-center gap-2">
                    <Lock className="w-4 h-4" />
                    <span className="font-medium">This inventory sheet is locked for the day</span>
                </div>
            )}

            {/* Salesperson: own shift lock banner */}
            {!isAdmin && myShiftLock?.is_locked && (
                <div className="bg-orange-50 border border-orange-200 text-orange-700 px-4 py-2 rounded-lg flex items-center gap-2">
                    <CheckCircle className="w-4 h-4" />
                    <span className="font-medium">
                        Your shift has been submitted — stock entries are locked.
                        {myShiftLock?.locked_at && (
                            <span className="ml-2 text-sm font-normal">
                                Submitted at {new Date(myShiftLock.locked_at).toLocaleTimeString()}
                            </span>
                        )}
                        <span className="ml-2 text-sm font-normal">Contact admin if you need to edit.</span>
                    </span>
                </div>
            )}

            {/* Salesperson: stock editable again but customer credit still locked by admin */}
            {!isAdmin && myShiftLock && !myShiftLock.is_locked && myShiftLock.credit_locked && (
                <div className="bg-orange-50 border border-orange-200 text-orange-700 px-4 py-2 rounded-lg flex items-center gap-2">
                    <Lock className="w-4 h-4" />
                    <span className="font-medium">Customer credit is locked for your shift. Contact admin to unlock it.</span>
                </div>
            )}

            {/* Salesperson: previous shift not submitted warning */}
            {!isAdmin && user?.shift && user.shift.display_order > 1 && (() => {
                const prevShiftLock = shiftLocks.find(sl => sl.display_order === user.shift.display_order - 1);
                if (prevShiftLock && !prevShiftLock.is_locked) {
                    return (
                        <div className="bg-yellow-50 border border-yellow-200 text-yellow-700 px-4 py-2 rounded-lg flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4" />
                            <span className="font-medium">
                                The {prevShiftLock.shift_name} shift has not submitted yet.
                                Your opening stock will be empty and you cannot finalize until they submit.
                            </span>
                        </div>
                    );
                }
                return null;
            })()}

            {/* Banner: previous shift unlocked by admin for corrections */}
            {prevShiftBanner === 'unlocked' && (
                <div className="bg-orange-50 border border-orange-300 text-orange-800 px-4 py-3 rounded-lg flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="w-5 h-5 text-orange-600 flex-shrink-0" />
                        <span className="font-medium">
                            Admin has unlocked the previous shift for corrections. Your opening stock may change once they re-submit.
                            You cannot finalize until the previous shift is re-submitted.
                        </span>
                    </div>
                    <button
                        onClick={onDismiss}
                        className="px-3 py-1.5 bg-orange-200 text-orange-800 text-sm font-semibold rounded-lg hover:bg-orange-300 flex-shrink-0"
                    >
                        Dismiss
                    </button>
                </div>
            )}

            {/* Banner: previous shift (re-)finalized — reload to get updated opening stock */}
            {prevShiftBanner === 'finalized' && (
                <div className="bg-blue-50 border border-blue-300 text-blue-800 px-4 py-3 rounded-lg flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="w-5 h-5 text-blue-600 flex-shrink-0" />
                        <span className="font-medium">
                            Previous shift has been finalized. Reload the page to get the updated opening stock.
                        </span>
                    </div>
                    <button
                        onClick={() => window.location.reload()}
                        className="px-4 py-1.5 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 flex-shrink-0"
                    >
                        Reload Now
                    </button>
                </div>
            )}
        </>
    );
};

export default SheetBanners;
