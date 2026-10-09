import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import PageLoader from './PageLoader';

describe('PageLoader', () => {
  it('shows the brand and a default loading message', () => {
    render(<PageLoader />);
    expect(screen.getByText('Vikas Milk Dairy')).toBeInTheDocument();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('shows a custom message', () => {
    render(<PageLoader message="Waking server" />);
    expect(screen.getByText('Waking server')).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });
});
