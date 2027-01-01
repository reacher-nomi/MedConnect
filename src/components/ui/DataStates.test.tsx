import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ClinicalValue, ErrorState } from './DataStates';

// In a health app, "no reading", "still loading" and "failed to load" must
// never look the same. These tests pin that behaviour down.
describe('ClinicalValue', () => {
  it('shows the value, unit and where it came from', () => {
    render(
      <ClinicalValue label="Blood pressure" value="120/80" unit="mmHg" source="Clinic" recordedAt="2 Jan" />,
    );
    expect(screen.getByText('120/80')).toBeInTheDocument();
    expect(screen.getByText('mmHg')).toBeInTheDocument();
    expect(screen.getByText('Clinic · 2 Jan')).toBeInTheDocument();
  });

  it('says "Not recorded" instead of leaving a blank', () => {
    render(<ClinicalValue label="Weight" state="missing" value={72} />);
    expect(screen.getByText('Not recorded')).toBeInTheDocument();
    expect(screen.queryByText('72')).not.toBeInTheDocument();
  });

  it('says "Unavailable" when loading failed, and hides the source', () => {
    render(<ClinicalValue label="Weight" state="error" source="Home scale" />);
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Home scale')).not.toBeInTheDocument();
  });
});

describe('ErrorState', () => {
  it('is announced to screen readers and tells the user nothing was deleted', () => {
    render(<ErrorState />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('It has not been deleted');
  });

  it('offers a retry button only when there is something to retry', async () => {
    const onRetry = vi.fn();
    const { rerender } = render(<ErrorState />);
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();

    rerender(<ErrorState onRetry={onRetry} />);
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
