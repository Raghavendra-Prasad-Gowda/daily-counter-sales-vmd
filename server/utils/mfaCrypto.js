'use strict';

const crypto = require('crypto');

/**
 * Encrypts/decrypts a User's TOTP secret at rest (AES-256-GCM).
 *
 * No separate secret is provisioned for this — JWT_SECRET is already a
 * required env var, so the encryption key is derived from it via SHA-256
 * with a fixed, purpose-specific salt. MFA is deployable with zero new
 * environment variables. Note: rotating JWT_SECRET invalidates stored MFA
 * secrets (affected admins must re-enroll).
 *
 * The key is derived lazily so JWT_SECRET is read at call time, not at
 * require time.
 */
const ALGORITHM = 'aes-256-gcm';

function getKey() {
    return crypto.createHash('sha256').update(`${process.env.JWT_SECRET}:mfa-secret-encryption`).digest();
}

/** Encrypts plaintext, returning "iv:authTag:ciphertext" (all hex). */
function encrypt(plaintext) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return [iv.toString('hex'), authTag.toString('hex'), ciphertext.toString('hex')].join(':');
}

/** Reverses encrypt() — throws if the payload was tampered with or malformed. */
function decrypt(payload) {
    const [ivHex, authTagHex, ciphertextHex] = String(payload).split(':');
    if (!ivHex || !authTagHex || !ciphertextHex) {
        throw new Error('Malformed MFA secret payload');
    }
    const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    const plaintext = Buffer.concat([
        decipher.update(Buffer.from(ciphertextHex, 'hex')),
        decipher.final()
    ]);
    return plaintext.toString('utf8');
}

module.exports = { encrypt, decrypt };
