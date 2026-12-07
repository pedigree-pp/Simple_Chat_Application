import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const configPath = path.resolve(__dirname, '../client/config.js');

const serverUrl = (process.env.VITE_SERVER_URL || process.env.SERVER_URL || '')
  .trim()
  .replace(/\/+$/, '');

const content = `// Auto-generated at build time by scripts/build-client.mjs
window.APP_CONFIG = {
  SERVER_URL: ${JSON.stringify(serverUrl)}
};
`;

fs.writeFileSync(configPath, content, 'utf8');
console.log(`[build-client] Generated client/config.js with SERVER_URL="${serverUrl || '(same-origin)'}"`);
