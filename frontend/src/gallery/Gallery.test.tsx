import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { Gallery } from './Gallery';
import { galleryGroups } from './registry';

describe('Gallery', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.location.hash = '';
  });

  it('finds components by name', () => {
    const first = render(<Gallery />);

    first.unmount();
    render(<Gallery />);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a component' }), {
      target: { value: 'buttons' },
    });
    expect(screen.queryByRole('button', { name: 'Typography' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Buttons' }));
    expect(screen.getByRole('heading', { name: 'Buttons', level: 1 })).toBeInTheDocument();
  });

  it('navigates between foundation, control, and standalone feature pages', () => {
    render(<Gallery />);

    expect(screen.getByRole('heading', { name: 'Colors', level: 1 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Buttons' }));
    expect(screen.getByRole('heading', { name: 'Buttons', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve & merge' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Header Widgets' }));
    expect(screen.getByRole('heading', { name: 'Header Widgets', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole('group', { name: 'Provider limits' }).length).toBeGreaterThan(0);
  });

  it('switches preview width without a theme picker', () => {
    render(<Gallery initialPage="foundations/typography" />);

    expect(screen.queryByRole('combobox', { name: 'Theme palette' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '720px' }));
    expect(screen.getByTestId('gallery-canvas')).toHaveAttribute('data-width', '720');
  });

  it('renders every registered gallery page without throwing or duplicating headers', () => {
    const pages = galleryGroups.flatMap((group) => group.items);
    for (const page of pages) {
      const { unmount } = render(<Gallery initialPage={page.id} />);
      if (page.hasOwnHeader) {
        expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      } else {
        expect(screen.getAllByRole('heading', { name: page.label, level: 1 })).toHaveLength(1);
      }
      expect(screen.getByTestId('gallery-canvas').textContent.trim().length).toBeGreaterThan(0);
      unmount();
    }
  });
});
