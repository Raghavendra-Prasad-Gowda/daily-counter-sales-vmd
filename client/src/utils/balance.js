/**
 * Customer balance presentation. A balance is positive when the customer owes money,
 * zero when settled and negative when they hold an advance (paid more than was owed).
 * Colour is always paired with a word (owed / advance) so it never carries meaning alone.
 */
import { formatRupees } from './constants';

export const balanceKind = (balance) => (balance > 0 ? 'owed' : balance < 0 ? 'advance' : 'settled');

const TEXT = { owed: 'text-red-600', advance: 'text-purple-600', settled: 'text-green-600' };
const AVATAR = { owed: 'bg-red-100 text-red-700', advance: 'bg-purple-100 text-purple-700', settled: 'bg-green-100 text-green-700' };

export const balanceTextClass = (balance) => TEXT[balanceKind(balance)];
export const balanceAvatarClass = (balance) => AVATAR[balanceKind(balance)];

/** "₹740.50" when owed or settled; "Adv ₹5,758.50" when the customer holds an advance. */
export const formatBalance = (balance) => (balance < 0 ? `Adv ${formatRupees(-balance)}` : formatRupees(balance));
