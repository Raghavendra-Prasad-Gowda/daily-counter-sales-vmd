// SYSTEM_USER_ID is the reserved user ID for system-generated inventory rows
// (e.g., opening stock propagation after day lock). Never a real person.
const SYSTEM_USER_ID = 1;

// Minimum password length enforced across registration, reset, and change flows
const MIN_PASSWORD_LENGTH = 8;

// bcrypt salt rounds used when hashing passwords
const BCRYPT_ROUNDS = 10;

// JWT token lifetime in seconds (2 hours)
const JWT_EXPIRES_IN = 7200;

// Auto-lock kicks in once the India clock passes this hour on the following day
const AUTO_LOCK_HOUR = 1;

// Prisma interactive and batch transaction timeout in milliseconds
const DB_TRANSACTION_TIMEOUT_MS = 30000;

// Customer ledger entry types and payment modes
const LEDGER_TYPES = { OPENING: 'OPENING', CREDIT_GIVEN: 'CREDIT_GIVEN', PAYMENT: 'PAYMENT', REVERSAL: 'REVERSAL' };
const PAYMENT_MODES = ['CASH', 'UPI', 'BANK'];

module.exports = { LEDGER_TYPES, PAYMENT_MODES, SYSTEM_USER_ID, MIN_PASSWORD_LENGTH, BCRYPT_ROUNDS, JWT_EXPIRES_IN, AUTO_LOCK_HOUR, DB_TRANSACTION_TIMEOUT_MS };
