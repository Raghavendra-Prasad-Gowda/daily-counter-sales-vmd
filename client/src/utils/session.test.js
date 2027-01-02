import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { keepSession } from './session';

describe('keepSession', () => {
    beforeEach(() => localStorage.setItem('token', 'old'));
    afterEach(() => localStorage.clear());

    it('replaces the stored token', () => {
        keepSession('new');
        expect(localStorage.getItem('token')).toBe('new');
    });

    it('keeps the stored one when the server sent none', () => {
        keepSession(undefined);
        expect(localStorage.getItem('token')).toBe('old');
    });
});
