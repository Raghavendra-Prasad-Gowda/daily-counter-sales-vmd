import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import CategoryNavigator from './CategoryNavigator';

const categories = [{ name: 'Milk', count: 4 }, { name: 'Curd', count: 2 }];

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

describe('CategoryNavigator', () => {
  it('lists each category with its product count and the total number of categories', () => {
    render(<CategoryNavigator categories={categories} activeCategory="Milk" />);
    expect(screen.getByText('Milk')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('Curd')).toBeInTheDocument();
    expect(screen.getAllByText('2')).toHaveLength(2); // the Curd count and the header total
  });

  it('highlights only the active category', () => {
    render(<CategoryNavigator categories={categories} activeCategory="Curd" />);
    expect(screen.getByText('Curd').className).toMatch(/text-blue-700/);
    expect(screen.getByText('Milk').className).not.toMatch(/text-blue-700/);
  });

  it('collapses and expands from the header', () => {
    render(<CategoryNavigator categories={categories} activeCategory="Milk" />);
    fireEvent.click(screen.getByText('Categories'));
    expect(screen.queryByText('Milk')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Categories'));
    expect(screen.getByText('Milk')).toBeInTheDocument();
  });

  it('scrolls to the matching section (with a 20px offset) when a category is clicked', () => {
    const target = document.createElement('div');
    target.id = 'category-Curd';
    target.getBoundingClientRect = () => ({ top: 500 });
    document.body.appendChild(target);
    window.scrollTo = vi.fn();
    Object.defineProperty(window, 'pageYOffset', { value: 100, configurable: true });

    render(<CategoryNavigator categories={categories} activeCategory="Milk" />);
    fireEvent.click(screen.getByText('Curd'));
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 580, behavior: 'smooth' });
  });

  it('does nothing when the section is not on the page', () => {
    window.scrollTo = vi.fn();
    render(<CategoryNavigator categories={categories} activeCategory="Milk" />);
    fireEvent.click(screen.getByText('Curd'));
    expect(window.scrollTo).not.toHaveBeenCalled();
  });
});
