import { defineConfig } from 'vite';

/**
 * The number behind "id" in the app's App Store link; in App Store Connect it is the "Apple ID"
 * under App Information. The page can't be published without it.
 */
const APP_STORE_ID = '';

function appStoreLink() {
  return {
    name: 'app-store-link',
    transformIndexHtml: (html) => {
      if (!/^\d+$/.test(APP_STORE_ID)) {
        if (process.env.PUBLISH) throw new Error('Set APP_STORE_ID in website/vite.config.js before publishing.');
        console.warn('APP_STORE_ID is not set in vite.config.js: the download links only open the App Store.');
      }
      return html.replaceAll('%APP_STORE%', APP_STORE_ID ? `https://apps.apple.com/app/id${APP_STORE_ID}` : 'https://apps.apple.com/');
    },
  };
}

export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  plugins: [appStoreLink()],
});
