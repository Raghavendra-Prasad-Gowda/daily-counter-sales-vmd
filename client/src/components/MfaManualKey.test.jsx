import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import MfaManualKey from './MfaManualKey';

const URI = 'otpauth://totp/Vikas:admin?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Vikas';

describe('MfaManualKey', () => {
  beforeEach(() => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  });

  it('shows the secret from the otpauth link in groups of four', () => {
    render(<MfaManualKey otpauth={URI} />);
    expect(screen.getByLabelText('Setup key')).toHaveTextContent('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP');
    expect(screen.getByText(/can't scan/i)).toBeInTheDocument();
  });

  it('copies the key without spaces and says so', async () => {
    render(<MfaManualKey otpauth={URI} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy key' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP');
  });

  it('tells the person to copy by hand when the clipboard is blocked', async () => {
    navigator.clipboard.writeText.mockRejectedValue(new Error('denied'));
    render(<MfaManualKey otpauth={URI} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy key' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/press and hold/i);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copy key' })).toBeInTheDocument());
  });

  it('renders nothing when the link is missing, invalid or has no secret', () => {
    const { container, rerender } = render(<MfaManualKey otpauth={undefined} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<MfaManualKey otpauth="not a url" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<MfaManualKey otpauth="otpauth://totp/x?issuer=y" />);
    expect(container).toBeEmptyDOMElement();
  });
});
