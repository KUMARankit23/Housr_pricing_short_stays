import { useEffect, useLayoutEffect, useState } from 'react';
import { applyEmbed, embedConfig, embedThemeFromMessage, setEmbedTheme } from '../lib/embed';

/**
 * Is the app inside the founder dashboard's frame (`?embed=1`)? Read once; marks <html> with
 * `data-embed="1"` and, while embedded, follows the parent's `postMessage({ housrTheme })`.
 */
export function useEmbed(): boolean {
  const [config] = useState(embedConfig);

  useLayoutEffect(() => {
    applyEmbed(config);
  }, [config]);

  useEffect(() => {
    if (!config.on) return;
    const onMessage = (event: MessageEvent) => {
      const theme = embedThemeFromMessage(event.data);
      if (theme) setEmbedTheme(theme);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [config.on]);

  return config.on;
}
