/**
 * Embed mode: the app inside the Housr founder dashboard's frame.
 *
 * Switched on by `?embed=1` in the address, read once when the page loads. The whole site already
 * has the founder dashboard's look (its palette in tokens.css; the slim bar, the list and the
 * scoreboard sheet in home.css), so the frame and the site look the same. The only difference in
 * this mode: the founder page has its own sidebar, so the app leaves its sidebar out
 * (home.css, `.hb-app[data-embed]`).
 *
 * Theme: `&theme=light|dark` sets the first theme; the parent can switch it later with
 * `postMessage({ housrTheme: 'light' | 'dark' })`. A theme is just a word, so any sender is accepted,
 * but only those two words are.
 */
export type EmbedTheme = 'light' | 'dark';

export interface EmbedConfig {
  /** `?embed=1` was in the address. */
  on: boolean;
  /** The theme asked for (only with embed on), or null for the usual saved preference. */
  theme: EmbedTheme | null;
}

export function isEmbedTheme(value: unknown): value is EmbedTheme {
  return value === 'light' || value === 'dark';
}

/** Read `embed` and `theme` from a query string. */
export function parseEmbed(search: string): EmbedConfig {
  const params = new URLSearchParams(search);
  const on = params.get('embed') === '1';
  const theme = params.get('theme');
  return { on, theme: on && isEmbedTheme(theme) ? theme : null };
}

let current: EmbedConfig | null = null;

/** The page's embed settings, read once from the address (later theme switches update it). */
export function embedConfig(): EmbedConfig {
  current ??= parseEmbed(window.location.search);
  return current;
}

/** Forget the settings read so far (tests). */
export function resetEmbedConfig(): void {
  current = null;
}

/** Put the theme on <html> the way useTheme does. */
function paintTheme(theme: EmbedTheme): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

/** Mark <html> as embedded (and paint the asked-for theme). Nothing happens when embed is off. */
export function applyEmbed(config: EmbedConfig = embedConfig()): void {
  if (!config.on) return;
  document.documentElement.dataset.embed = '1';
  if (config.theme) paintTheme(config.theme);
}

/** Switch the theme while embedded (the parent asked). Ignored when embed is off. */
export function setEmbedTheme(theme: EmbedTheme): void {
  const config = embedConfig();
  if (!config.on) return;
  current = { ...config, theme };
  paintTheme(theme);
}

/** The theme in a `{ housrTheme }` message from the parent, or null when the message is something else. */
export function embedThemeFromMessage(data: unknown): EmbedTheme | null {
  if (!data || typeof data !== 'object') return null;
  const theme = (data as { housrTheme?: unknown }).housrTheme;
  return isEmbedTheme(theme) ? theme : null;
}
