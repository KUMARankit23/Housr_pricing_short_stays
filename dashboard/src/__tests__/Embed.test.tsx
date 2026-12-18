import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { freezeDate, standardApi } from '../test/fixtures';
import { mockApi } from '../test/api';
import { embedThemeFromMessage, parseEmbed, resetEmbedConfig } from '../lib/embed';

// The site has one look, the founder dashboard's: the pages on the left, one slim bar on top (night,
// city, last check), the scoreboard as a sheet over the list. Embed mode (?embed=1, the founder
// dashboard's frame, see src/lib/embed.ts) is the same page without the sidebar. Phones keep their
// own layout: the sidebar is the bar on top and the scoreboard covers the screen.

const html = () => document.documentElement;
const BAR = 'Night, city and last check';

function setup(search: string) {
  window.history.replaceState(null, '', `/${search}#home`);
  resetEmbedConfig();
  freezeDate();
  mockApi(standardApi());
  const user = userEvent.setup();
  render(<App />);
  return user;
}

const postTheme = (data: unknown) => act(() => { window.dispatchEvent(new MessageEvent('message', { data })); });
const firstRow = async () => (await screen.findAllByRole('button', { name: /: show details$/ }))[0];
const scrim = () => screen.queryByRole('button', { name: 'Close the property details' });
const main = () => document.querySelector<HTMLElement>('.hb-main')!;

/** Make the window phone-sized (or not) for usePhone. */
function setPhone(phone: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    matches: phone && query === '(max-width:860px)',
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  }) as MediaQueryList);
}

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
  resetEmbedConfig();
  delete html().dataset.embed;
  delete html().dataset.theme;
  html().style.colorScheme = '';
});

describe('embed settings from the address', () => {
  it('reads ?embed=1 and the theme word', () => {
    expect(parseEmbed('?embed=1')).toEqual({ on: true, theme: null });
    expect(parseEmbed('?embed=1&theme=dark')).toEqual({ on: true, theme: 'dark' });
    expect(parseEmbed('?theme=light&embed=1')).toEqual({ on: true, theme: 'light' });
    expect(parseEmbed('?embed=1&theme=blue')).toEqual({ on: true, theme: null });
    // Not embedded: the theme word does nothing, and only "1" switches embed on.
    expect(parseEmbed('?theme=dark')).toEqual({ on: false, theme: null });
    expect(parseEmbed('?embed=true')).toEqual({ on: false, theme: null });
    expect(parseEmbed('')).toEqual({ on: false, theme: null });
  });

  it('accepts only "light" or "dark" from a parent message', () => {
    expect(embedThemeFromMessage({ housrTheme: 'light' })).toBe('light');
    expect(embedThemeFromMessage({ housrTheme: 'dark' })).toBe('dark');
    expect(embedThemeFromMessage({ housrTheme: 'blue' })).toBeNull();
    expect(embedThemeFromMessage({ housrTheme: { toString: () => 'dark' } })).toBeNull();
    expect(embedThemeFromMessage({ type: 'housr-embed-signin' })).toBeNull();
    expect(embedThemeFromMessage('dark')).toBeNull();
    expect(embedThemeFromMessage(null)).toBeNull();
  });
});

describe('embed mode (?embed=1)', () => {
  it('marks the page and keeps only the night, the city and the last check, in one bar', async () => {
    setup('?embed=1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Tonight' })).toBeInTheDocument();
    expect(html().dataset.embed).toBe('1');
    expect(document.querySelector('.hb-app')).toHaveAttribute('data-embed');

    // No sidebar, and none of the chrome the host page already has.
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Housr home' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Home' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'More pages' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load the newest prices' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Switch to (light|dark) theme/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();

    // One bar on top with what the founder still needs.
    const bar = within(screen.getByLabelText(BAR));
    expect(bar.getByRole('button', { name: 'Previous night' })).toBeInTheDocument();
    expect(bar.getByRole('button', { name: 'Next night' })).toBeInTheDocument();
    expect(bar.getByRole('button', { name: /^Night of .*Open the calendar$/ })).toBeInTheDocument();
    expect(bar.getByText('Tonight', { selector: '.hb-tb-night > .hb-pill' })).toBeInTheDocument();
    const cities = within(bar.getByRole('group', { name: 'Choose a city' }));
    expect(cities.getByRole('button', { name: /^All cities/ })).toHaveAttribute('aria-pressed', 'true');
    expect(cities.getByRole('button', { name: /^Pune/ })).toBeInTheDocument();
    await waitFor(() => expect(bar.getByRole('status')).toHaveTextContent(/^Checked /));
  });

  it('the bar still works: the night and the city change the page', async () => {
    const user = setup('?embed=1');
    await screen.findByRole('heading', { level: 1, name: 'Tonight' });
    const bar = within(screen.getByLabelText(BAR));
    await user.click(bar.getByRole('button', { name: 'Previous night' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Last night');
    expect(bar.getByText('Last night', { selector: '.hb-tb-night > .hb-pill' })).toBeInTheDocument();

    await waitFor(() => expect(screen.getByRole('main')).toHaveTextContent('Housr Banjara'));
    await user.click(bar.getByRole('button', { name: /^Pune/ }));
    await waitFor(() => expect(screen.getByRole('main')).not.toHaveTextContent('Housr Banjara'));
    expect(screen.getByRole('main')).toHaveTextContent('Housr Wakad');
  });

  it('without ?embed the page is the same, plus the sidebar with the pages', async () => {
    setup('');
    expect(await screen.findByRole('heading', { level: 1, name: 'Tonight' })).toBeInTheDocument();
    expect(html().dataset.embed).toBeUndefined();
    expect(document.querySelector('.hb-app')).not.toHaveAttribute('data-embed');

    // The same bar on top: night, city, last check.
    const bar = within(screen.getByLabelText(BAR));
    expect(bar.getByRole('button', { name: 'Previous night' })).toBeInTheDocument();
    expect(bar.getByText('Tonight', { selector: '.hb-tb-night > .hb-pill' })).toBeInTheDocument();
    expect(bar.getByRole('group', { name: 'Choose a city' })).toBeInTheDocument();
    await waitFor(() => expect(bar.getByRole('status')).toHaveTextContent(/^Checked /));

    // The sidebar holds the pages and the buttons; the night and the city are only in the bar.
    const side = within(screen.getByRole('complementary', { name: 'Navigation' }));
    expect(side.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    expect(side.getByRole('navigation', { name: 'More pages' })).toBeInTheDocument();
    expect(side.getByRole('button', { name: 'Load the newest prices' })).toBeInTheDocument();
    expect(side.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(side.queryByRole('button', { name: 'Previous night' })).not.toBeInTheDocument();
    expect(side.queryByRole('group', { name: 'Choose a city' })).not.toBeInTheDocument();
    expect(side.queryByRole('status')).not.toBeInTheDocument();
  });

  it('on a phone the sidebar is the bar on top and carries the night and the city itself', async () => {
    setPhone(true);
    setup('');
    expect(await screen.findByRole('heading', { level: 1, name: 'Tonight' })).toBeInTheDocument();
    expect(screen.queryByLabelText(BAR)).not.toBeInTheDocument();
    const side = within(screen.getByRole('complementary', { name: 'Navigation and filters' }));
    expect(side.getByRole('button', { name: 'Previous night' })).toBeInTheDocument();
    expect(side.getByRole('group', { name: 'Choose a city' })).toBeInTheDocument();
    await waitFor(() => expect(side.getByRole('status')).toHaveTextContent(/^Checked /));
    expect(side.getByRole('button', { name: 'Home' })).toBeInTheDocument();
    // One night stepper and one city filter on the page, not two.
    expect(screen.getAllByRole('button', { name: 'Previous night' })).toHaveLength(1);
    expect(screen.getAllByRole('group', { name: 'Choose a city' })).toHaveLength(1);
  });

  it('takes the theme from the address, then from the parent page', async () => {
    window.localStorage.setItem('housr-theme', 'light');
    setup('?embed=1&theme=dark');
    await screen.findByRole('heading', { level: 1, name: 'Tonight' });
    expect(html().dataset.theme).toBe('dark');
    expect(html().style.colorScheme).toBe('dark');

    postTheme({ housrTheme: 'light' });
    expect(html().dataset.theme).toBe('light');
    expect(html().style.colorScheme).toBe('light');

    // Anything that is not one of the two words is ignored.
    postTheme({ housrTheme: 'blue' });
    postTheme({ type: 'housr-embed-signin', userId: 'x', password: 'y' });
    expect(html().dataset.theme).toBe('light');

    postTheme({ housrTheme: 'dark' });
    expect(html().dataset.theme).toBe('dark');
    // The saved preference is not touched.
    expect(window.localStorage.getItem('housr-theme')).toBe('light');
  });

  it('not embedded, a theme message from a parent does nothing', async () => {
    setup('');
    await screen.findByRole('heading', { level: 1, name: 'Tonight' });
    expect(html().dataset.theme).toBe('light');
    postTheme({ housrTheme: 'dark' });
    expect(html().dataset.theme).toBe('light');
  });

  it('opens the scoreboard as a sheet: Close, the backdrop and Escape close it', async () => {
    const user = setup('?embed=1');
    const row = await firstRow();
    expect(main()).not.toHaveAttribute('data-phone-open');
    expect(scrim()).not.toBeInTheDocument();

    await user.click(row);
    expect(main()).toHaveAttribute('data-phone-open', 'true');
    const sheet = screen.getByRole('region', { name: /: prices, nearby hotels, rooms and guest rating$/ });
    const close = within(sheet).getByRole('button', { name: 'Close' });
    expect(close).toHaveFocus();
    expect(scrim()).toBeInTheDocument();

    await user.click(close);
    expect(main()).not.toHaveAttribute('data-phone-open');
    expect(scrim()).not.toBeInTheDocument();

    await user.click(row);
    await user.click(scrim()!);
    expect(main()).not.toHaveAttribute('data-phone-open');

    await user.click(row);
    expect(main()).toHaveAttribute('data-phone-open', 'true');
    await user.keyboard('{Escape}');
    expect(main()).not.toHaveAttribute('data-phone-open');
    expect(scrim()).not.toBeInTheDocument();
  });

  it('without ?embed the scoreboard is the same sheet: Close, the backdrop and Escape', async () => {
    const user = setup('');
    const row = await firstRow();
    await user.click(row);
    expect(main()).toHaveAttribute('data-phone-open', 'true');
    const sheet = screen.getByRole('region', { name: /: prices, nearby hotels, rooms and guest rating$/ });
    expect(within(sheet).getByRole('button', { name: 'Close' })).toHaveFocus();
    expect(scrim()).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(main()).not.toHaveAttribute('data-phone-open');

    await user.click(row);
    await user.click(scrim()!);
    expect(main()).not.toHaveAttribute('data-phone-open');
    expect(scrim()).not.toBeInTheDocument();
  });

  it('on a phone the scoreboard covers the screen: Back, no backdrop', async () => {
    setPhone(true);
    const user = setup('');
    await user.click(await firstRow());
    expect(main()).toHaveAttribute('data-phone-open', 'true');
    expect(scrim()).not.toBeInTheDocument();
    const sheet = screen.getByRole('region', { name: /: prices, nearby hotels, rooms and guest rating$/ });
    await user.click(within(sheet).getByRole('button', { name: 'Back' }));
    expect(main()).not.toHaveAttribute('data-phone-open');
  });
});
