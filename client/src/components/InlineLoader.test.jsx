import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import InlineLoader from './InlineLoader';

describe('InlineLoader', () => {
  it('shows the bouncing milk glass with a default message, as a status region', () => {
    render(<InlineLoader />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.getByText('🥛')).toHaveClass('animate-bounce');
  });

  it('accepts a custom message', () => {
    render(<InlineLoader message="Loading ledger…" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading ledger…');
  });
});
