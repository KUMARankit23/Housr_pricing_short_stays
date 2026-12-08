import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StayDateBar, NoStayData } from '../filters/StayDateBar';
import { StayDateProvider } from '../../hooks/useStayDate';
import { useStayDate } from '../../hooks/stayDateContext';
import { freezeDate, pricingRecords, TODAY } from '../../test/fixtures';

const records = pricingRecords();

function Probe() {
  const stay = useStayDate();
  return <output data-testid="probe">{`${stay.mode}|${stay.night}|${stay.from}|${stay.to}|${stay.isTonight}`}</output>;
}

function renderBar(props: Partial<Parameters<typeof StayDateBar>[0]> = {}) {
  freezeDate();
  const user = userEvent.setup();
  render(
    <StayDateProvider>
      <StayDateBar records={records} {...props} />
      <NoStayData records={records} />
      <Probe />
    </StayDateProvider>
  );
  return { user, bar: screen.getByRole('region', { name: 'Stay date' }) };
}

const probe = () => screen.getByTestId('probe').textContent;

describe('StayDateBar', () => {
  it('defaults to tonight (IST) with a Tonight badge and the capture count', () => {
    const { bar } = renderBar();
    expect(probe()).toBe(`night|${TODAY}|2026-11-25|${TODAY}|true`);
    expect(within(bar).getByText('Tonight')).toBeInTheDocument();
    expect(within(bar).getByText(/Tue,? 8 Dec → Wed,? 9 Dec/)).toBeInTheDocument();
    expect(within(bar).getByText('13 price captures for this night')).toBeInTheDocument();
    expect(within(bar).queryByRole('button', { name: 'Tonight' })).not.toBeInTheDocument();
    expect(within(bar).getByLabelText('Check-in date')).toHaveValue(TODAY);
  });

  it('steps nights with the arrows and returns with the Tonight button', async () => {
    const { user, bar } = renderBar();
    await user.click(within(bar).getByRole('button', { name: 'Previous night' }));
    expect(probe()).toContain('night|2026-12-07|');
    expect(within(bar).getByText('Last night')).toBeInTheDocument();
    expect(within(bar).getByText('3 price captures for this night')).toBeInTheDocument();
    await user.click(within(bar).getByRole('button', { name: 'Next night' }));
    await user.click(within(bar).getByRole('button', { name: 'Next night' }));
    expect(within(bar).getByText('Tomorrow')).toBeInTheDocument();
    expect(within(bar).getByText('No prices collected yet for this selection')).toBeInTheDocument();
    await user.click(within(bar).getByRole('button', { name: 'Tonight' }));
    expect(probe()).toContain(`night|${TODAY}|`);
  });

  it('shows a 14-night strip of real buttons ending tonight, without stray punctuation', async () => {
    const { user, bar } = renderBar();
    const strip = within(bar).getByRole('list', { name: 'Recent nights' });
    const items = within(strip).getAllByRole('listitem');
    expect(items).toHaveLength(14);
    const buttons = within(strip).getAllByRole('button');
    expect(buttons).toHaveLength(14);
    expect(buttons[13]).toHaveAttribute('aria-current', 'date');
    expect(buttons[13]).toHaveTextContent(/^Tue8$/);
    expect(buttons[0]).toHaveTextContent(/^Wed25$/);
    expect(buttons[12]).toHaveAttribute('title', expect.stringContaining('3 captures'));
    expect(buttons[11]).toHaveAttribute('title', expect.stringContaining('no data'));
    await user.click(buttons[12]);
    expect(probe()).toContain('night|2026-12-07|');
    expect(within(bar).getAllByRole('button').find(b => b.getAttribute('aria-current') === 'date')).toHaveTextContent('7');
  });

  it('jumps to the latest night with data from an empty night', async () => {
    const { user, bar } = renderBar();
    fireEvent.change(within(bar).getByLabelText('Check-in date'), { target: { value: '2026-12-03' } });
    expect(probe()).toContain('night|2026-12-03|');
    expect(screen.getByText(/No prices collected for/)).toBeInTheDocument();
    await user.click(within(bar).getByRole('button', { name: /Latest: 10 Dec/ }));
    expect(probe()).toContain('night|2026-12-10|');
  });

  it('shows the empty state with "Show latest night with data"', async () => {
    const { user } = renderBar();
    expect(screen.getByText('Tonight’s prices will appear here as soon as the extension captures them.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Show latest night with data/ }));
    expect(probe()).toContain('night|2026-12-10|');
    expect(screen.getByText('Pick another night, or switch to a date range to browse history.')).toBeInTheDocument();
  });

  it('ignores invalid date input', () => {
    const { bar } = renderBar();
    fireEvent.change(within(bar).getByLabelText('Check-in date'), { target: { value: '' } });
    expect(probe()).toContain(`night|${TODAY}|`);
  });

  it('switches to range mode with from/to inputs and quick spans', async () => {
    const { user, bar } = renderBar();
    await user.click(within(bar).getByRole('button', { name: /Date range/ }));
    expect(within(bar).getByRole('button', { name: /Date range/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(bar).getByText('Check-ins between')).toBeInTheDocument();
    expect(within(bar).getByText('25 Nov – 8 Dec')).toBeInTheDocument();
    expect(within(bar).getByText('18 price captures for this range')).toBeInTheDocument(); // all but the future stay
    expect(within(bar).queryByRole('list', { name: 'Recent nights' })).not.toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: '14d' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(bar).getByRole('button', { name: '7d' }));
    expect(probe()).toBe(`range|${TODAY}|2026-12-02|${TODAY}|false`);
    expect(within(bar).getByText('16 price captures for this range')).toBeInTheDocument();

    fireEvent.change(within(bar).getByLabelText('To check-in'), { target: { value: '2026-12-01' } });
    expect(probe()).toBe(`range|${TODAY}|2026-12-01|2026-12-02|false`); // reversed range is swapped
    fireEvent.change(within(bar).getByLabelText('From check-in'), { target: { value: '2026-11-20' } });
    expect(probe()).toContain('|2026-11-20|2026-12-02|');

    await user.click(within(bar).getByRole('button', { name: /One night/ }));
    expect(probe()).toBe(`night|${TODAY}|2026-11-20|2026-12-02|true`);
  });

  it('forceRange shows the range without switching the shared mode', async () => {
    const { user, bar } = renderBar({ forceRange: true });
    expect(within(bar).queryByRole('group', { name: 'View mode' })).not.toBeInTheDocument();
    await user.click(within(bar).getByRole('button', { name: '30d' }));
    expect(probe()).toBe(`night|${TODAY}|2026-11-09|${TODAY}|true`);
  });

  it('says loading while prices load', () => {
    renderBar({ loading: true });
    expect(screen.getByText('Loading prices…')).toBeInTheDocument();
  });
});

describe('StayDateProvider', () => {
  it('restores the selection from sessionStorage and ignores bad values', () => {
    freezeDate();
    window.sessionStorage.setItem('housr-stay-selection', JSON.stringify({ mode: 'range', night: 'bad', from: '2026-12-01', to: 7 }));
    render(<StayDateProvider><Probe /></StayDateProvider>);
    expect(probe()).toBe(`range|${TODAY}|2026-12-01|${TODAY}|false`);
    expect(JSON.parse(window.sessionStorage.getItem('housr-stay-selection')!)).toEqual({ mode: 'range', night: TODAY, from: '2026-12-01', to: TODAY });
  });

  it('survives corrupt storage', () => {
    freezeDate();
    window.sessionStorage.setItem('housr-stay-selection', '{not json');
    render(<StayDateProvider><Probe /></StayDateProvider>);
    expect(probe()).toBe(`night|${TODAY}|2026-11-25|${TODAY}|true`);
  });

  it('rolls "tonight" over at midnight IST while the tab stays open', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T18:29:30.000Z')); // 23:59:30 IST
    render(<StayDateProvider><Probe /></StayDateProvider>);
    expect(probe()).toContain(`night|${TODAY}|`);
    act(() => { vi.advanceTimersByTime(60_000); }); // 00:00:30 IST on the 9th
    expect(probe()).toContain('night|2026-12-09|');
    expect(probe()).toMatch(/\|true$/);
  });

  it('keeps a manually chosen night across midnight', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T18:29:30.000Z'));
    window.sessionStorage.setItem('housr-stay-selection', JSON.stringify({ mode: 'night', night: '2026-12-01', from: '2026-11-25', to: TODAY }));
    render(<StayDateProvider><Probe /></StayDateProvider>);
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(probe()).toBe('night|2026-12-01|2026-11-25|2026-12-08|false');
  });

  it('throws a clear error outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Probe />)).toThrow('useStayDate must be used inside <StayDateProvider>');
  });
});
