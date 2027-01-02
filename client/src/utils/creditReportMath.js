import { formatRupees } from './constants';

// Credit given minus recovered, in whole paise so no floating-point residue is carried.
export const balanceOf = ({ credit_given: given, recovered }) => (Math.round(given * 100) - Math.round(recovered * 100)) / 100;
export const signedRupees = (value) => `${value < 0 ? '−' : ''}${formatRupees(Math.abs(value))}`;
export const balanceTone = (value) => (value > 0 ? 'text-red-600' : 'text-green-600');
export const percentRecovered = ({ credit_given: given, recovered }) => (given > 0 ? `${Math.round((recovered / given) * 100)}%` : '—');
