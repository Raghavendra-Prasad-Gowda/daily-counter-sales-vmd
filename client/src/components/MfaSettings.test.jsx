/**
 * MfaSettings tests — status, enrollment, backup codes, disable.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockApi, resolved, rejected } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: MfaSettings } = await import('./MfaSettings');

const onNotify = vi.fn();
const mount = (enabled) => {
  api.get.mockImplementation(() => resolved({ mfaEnabled: enabled }));
  return render(<MfaSettings onNotify={onNotify} />);
};

beforeEach(() => vi.clearAllMocks());

describe('MfaSettings — status', () => {
  it('offers to enable MFA when it is off', async () => {
    mount(false);
    expect(await screen.findByRole('button', { name: 'Enable MFA' })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/mfa/status');
  });

  it('shows it is on, with a Disable button, when enabled', async () => {
    mount(true);
    expect(await screen.findByText('MFA is enabled on your account')).toBeInTheDocument();
  });

  it('tells the user when the status cannot be loaded', async () => {
    api.get.mockImplementation(() => rejected('boom', 500));
    render(<MfaSettings onNotify={onNotify} />);
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('Failed to load MFA status', 'error'));
  });
});

describe('MfaSettings — enrollment', () => {
  const startEnrollment = async () => {
    mount(false);
    api.post.mockResolvedValueOnce({ data: { qrCodeDataUrl: 'data:image/png;base64,AAA', otpauth: 'otpauth://totp/V:a?secret=JBSWY3DPEHPK3PXP&issuer=V' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Enable MFA' }));
    return screen.findByLabelText('6-digit code');
  };

  it('shows the QR, confirms the code and displays the backup codes once', async () => {
    const input = await startEnrollment();
    expect(api.post).toHaveBeenCalledWith('/api/mfa/setup');
    expect(screen.getByAltText('MFA enrollment QR code')).toBeInTheDocument();
    expect(screen.getByLabelText('Setup key')).toHaveTextContent('JBSW Y3DP EHPK 3PXP');
    expect(screen.getByRole('button', { name: 'Confirm & enable' })).toBeDisabled();

    api.post.mockResolvedValueOnce({ data: { backupCodes: ['AAAAA-11111'] } });
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & enable' }));

    expect(await screen.findByText('AAAAA-11111')).toBeInTheDocument();
    expect(api.post).toHaveBeenLastCalledWith('/api/mfa/confirm', { code: '123456' });
    expect(onNotify).toHaveBeenCalledWith('MFA enabled successfully', 'success');
    expect(screen.getByText('MFA is enabled on your account')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "I've saved them" }));
    expect(screen.queryByText('AAAAA-11111')).not.toBeInTheDocument();
  });

  it('reports a wrong code and stays on the QR step; Cancel abandons setup', async () => {
    const input = await startEnrollment();
    api.post.mockImplementationOnce(() => rejected('Invalid code. Please try again.'));
    fireEvent.change(input, { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & enable' }));
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('Invalid code. Please try again.', 'error'));
    expect(screen.getByAltText('MFA enrollment QR code')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Enable MFA' })).toBeInTheDocument();
  });

  it('reports a failure to start setup', async () => {
    mount(false);
    api.post.mockImplementationOnce(() => rejected('MFA is already enabled. Disable it first to re-enroll.'));
    fireEvent.click(await screen.findByRole('button', { name: 'Enable MFA' }));
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('MFA is already enabled. Disable it first to re-enroll.', 'error'));
  });
});

describe('MfaSettings — disable', () => {
  const openDisable = async () => {
    mount(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Disable MFA' }));
    return screen.findByLabelText('Confirm your password');
  };

  it('needs the password, then turns MFA off', async () => {
    const input = await openDisable();
    expect(screen.getAllByRole('button', { name: 'Disable MFA' })[0]).toBeDisabled();
    api.post.mockResolvedValueOnce({ data: { message: 'MFA disabled' } });
    fireEvent.change(input, { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Disable MFA' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/mfa/disable', { password: 'secret123' }));
    expect(await screen.findByRole('button', { name: 'Enable MFA' })).toBeInTheDocument();
    expect(onNotify).toHaveBeenCalledWith('MFA disabled', 'success');
  });

  it('shows the server message for a wrong password and Cancel closes the form', async () => {
    const input = await openDisable();
    api.post.mockImplementationOnce(() => rejected('Password is incorrect', 401));
    fireEvent.change(input, { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Disable MFA' }));
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('Password is incorrect', 'error'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Confirm your password')).not.toBeInTheDocument();
  });
});
