/**
 * Entry point for local development and Vercel.
 * Vercel (@vercel/node) uses the default export as the request handler.
 */

import dotenv from 'dotenv';
import { pathToFileURL } from 'url';
import { createApp, loadConfig } from './app.js';

dotenv.config({ quiet: true });

const config = loadConfig(process.env);

if (config.problems.length > 0) {
  console.error(
    `[config] Missing or invalid environment variables: ${config.problems.join(', ')}. ` +
    'The API will answer 503 until they are set. See backend/README.md.'
  );
}

const app = createApp(config);

export default app;

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const port = Number(process.env.PORT) || 3001;
  app.listen(port, 'localhost', () => {
    console.log(`Housr API listening on http://localhost:${port} (${config.nodeEnv})`);
    console.log(`Allowed dashboard origins: ${config.frontendOrigins.join(', ') || '(same-origin only)'}`);
  });
}
