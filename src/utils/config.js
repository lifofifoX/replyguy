import { config } from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: join(__dirname, '../../.env') });

export default {
  x: {
    bearerToken: process.env.X_BEARER_TOKEN,
    cookies: process.env.X_COOKIES  // JSON string of cookies from browser extension
  },
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY
  },
  server: {
    port: parseInt(process.env.PORT || '3001')
  },
  proxy: {
    url: process.env.PROXY_URL  // e.g., http://user:pass@proxy.example.com:8080
  }
};
