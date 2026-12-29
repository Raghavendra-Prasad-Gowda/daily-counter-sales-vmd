// SYSTEM_USER_ID is the reserved user ID for system-generated inventory rows
// (e.g., opening stock propagation after day lock). Never a real person.
const SYSTEM_USER_ID = 1;

// Minimum password length enforced across registration, reset, and change flows
const MIN_PASSWORD_LENGTH = 8;

// bcrypt salt rounds used when hashing passwords
const BCRYPT_ROUNDS = 10;

// JWT token lifetime in seconds (2 hours)
const JWT_EXPIRES_IN = 7200;

// How long a login gets to complete the MFA step before it must restart (seconds)
const MFA_PENDING_EXPIRES_IN = 300;

// One-time backup codes issued when MFA is enabled
const MFA_BACKUP_CODE_COUNT = 8;

// Auto-lock kicks in once the India clock passes this hour on the following day
const AUTO_LOCK_HOUR = 1;

// Prisma interactive and batch transaction timeout in milliseconds
const DB_TRANSACTION_TIMEOUT_MS = 30000;

// Bulk credit / recovery entry: customers per save, and how long an identical bulk row is refused (a lost reply
// followed by a second tap must not record the money twice)
const BULK_ENTRY_MAX_ROWS = 50;
const BULK_DUPLICATE_WINDOW_MS = 5 * 60 * 1000;

// Customer ledger entry types and payment modes
const LEDGER_TYPES = { OPENING: 'OPENING', CREDIT_GIVEN: 'CREDIT_GIVEN', PAYMENT: 'PAYMENT', REVERSAL: 'REVERSAL' };
const PAYMENT_MODES = ['CASH', 'UPI', 'BANK'];

module.exports = { LEDGER_TYPES, PAYMENT_MODES, SYSTEM_USER_ID, MIN_PASSWORD_LENGTH, BCRYPT_ROUNDS, JWT_EXPIRES_IN, MFA_PENDING_EXPIRES_IN, MFA_BACKUP_CODE_COUNT, AUTO_LOCK_HOUR, DB_TRANSACTION_TIMEOUT_MS, BULK_ENTRY_MAX_ROWS, BULK_DUPLICATE_WINDOW_MS };
