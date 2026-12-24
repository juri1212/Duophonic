import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vite';

const SITE = 'https://duophonic.be4th.com/';

/** Every page of the site: its folder, '' for the launch page. All of them are built and listed in sitemap.xml. */
const PAGES = ['', 'two-airpods-one-mac/'];

/**
 * The switch between GitHub and the Mac App Store. While this is empty, every download button leads to GitHub.
 * Once the app is in the store, fill in its number and all buttons and texts change to the Mac App Store: it is the
 * digits after "id" in the store link, or the "Apple ID" under App Information in App Store Connect.
 */
const APP_STORE_ID = '6836431356';

const REPOSITORY = 'https://github.com/juri1212/Duophonic';
const githubMark = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>';

/** What index.html says in its %PLACEHOLDERS%. */
const download = APP_STORE_ID ? {
  GET: `<a class="badge" href="https://apps.apple.com/app/id${APP_STORE_ID}"><img src="./images/mac-app-store.svg" alt="Download on the Mac App Store" width="219" height="56"></a>`,
  PLACE: 'on the Mac App Store',
  SOURCE: `<a href="${REPOSITORY}">GitHub</a>`,
  TRADEMARKS: ' Mac App Store is a service mark of Apple Inc.',
} : {
  GET: `<a class="badge github" href="${REPOSITORY}#quick-download--install">${githubMark}Get it on GitHub</a>`,
  PLACE: 'on GitHub',
  SOURCE: '',
  TRADEMARKS: ' GitHub and its logo are trademarks of GitHub, Inc.',
};

function downloadLinks() {
  if (APP_STORE_ID && !/^\d+$/.test(APP_STORE_ID)) throw new Error('APP_STORE_ID in website/vite.config.js has to be a number, without "id".');
  return {
    name: 'download-links',
    // Pages in a folder reach the badge one level up.
    transformIndexHtml: (html, { path }) => html.replace(/%(GET|PLACE|SOURCE|TRADEMARKS)%/g, (_, name) => download[name].replace('./images/', path === '/index.html' ? './images/' : '../images/')),
  };
}

/** Lets the page fetch the film's code and its first sky right away, and work out the landscape. */
function firstNeeds() {
  return {
    name: 'first-needs',
    transformIndexHtml: {
      order: 'post',
      handler: (html, { bundle }) => {
        const code = Object.values(bundle ?? {}).find(({ type, name }) => type === 'chunk' && name === 'stage');
        const links = [{ rel: 'preload', as: 'fetch', href: './sky/golden.avif' }];
        // What it shares with others is in files of its own; the page's code is on its way already.
        const shared = (code?.imports ?? []).filter((file) => !bundle[file].isEntry);
        for (const file of code ? [code.fileName, ...shared] : []) links.push({ rel: 'modulepreload', href: `./${file}` });
        // Taken over by src/shapes/index.js, which starts it itself while developing.
        const worker = Object.keys(bundle ?? {}).find((file) => /^assets\/worker-[^/]+\.js$/.test(file));
        const start = worker ? `try { (window.early = new Worker('./${worker}')).onerror = () => { window.early.failed = true; }; } catch {}` : '';
        return html.replace('%FIRST%', JSON.stringify(links)).replace('%WORKER%', () => start);
      },
    },
  };
}

/** Tells search engines which pages there are, and when the text of each one last changed. */
function sitemap() {
  const changed = (file) => {
    try { return execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { cwd: import.meta.dirname, encoding: 'utf8' }).trim(); } catch { return ''; }
  };
  return {
    name: 'sitemap',
    apply: 'build',
    generateBundle() {
      const urls = PAGES.map((page) => {
        const date = changed(`${page}index.html`);
        return `  <url>\n    <loc>${SITE}${page}</loc>\n${date && `    <lastmod>${date}</lastmod>\n`}  </url>\n`;
      });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('')}</urlset>\n` });
    },
  };
}

export default defineConfig({
  base: './',
  // One file of styles for all pages, because the fonts are imported by main.js, which guides don't load.
  build: { target: 'es2022', chunkSizeWarningLimit: 900, cssCodeSplit: false, rolldownOptions: { input: PAGES.map((page) => `${import.meta.dirname}/${page}index.html`) } },
  plugins: [downloadLinks(), firstNeeds(), sitemap()],
});
