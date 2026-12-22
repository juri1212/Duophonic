# Duophonic website

The launch page for Duophonic. It opens like a game: a high-speed train crosses the scenery, the camera flies through a window and down the aisle to seats 41 and 42, and the visitor flips the switch that shares her sound with him. The film ends in the hero of a normal page.

Everything runs in the visitor's browser: the film is drawn live with [three.js](https://threejs.org), nothing is a video, and nothing is loaded from other servers.

## Development

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # writes dist/
npm run preview   # serves dist/
```

- `?t=25` starts the film at second 25, without sound.
- `#download`, or any other hash, skips the film. So does the *reduce motion* setting; the film still plays from **Watch the intro**.
- Without WebGL or JavaScript, the page shows stills instead.

## Where things are

| Path | What it does |
| --- | --- |
| `index.html`, `src/styles.css` | The page and all of its text |
| `src/main.js` | Title screen, film, switch and page; keeps the film in step with the music |
| `src/film/time.js` | Tempo and length of the parts, shared by the picture and the sound |
| `src/film/film.js` | The script: shots, camera, acting, the whale's path |
| `src/film/stage.js` | Light, characters and rendering for a given moment |
| `src/film/game.js` | *Nightwhale*, the game on her display |
| `src/world/`, `src/cabin/` | Landscape, train, whale; coach and props |
| `src/post.js` | Depth of field, bloom, grading |
| `src/sound.js` | The four pieces of music, and one volume per ear in "Try it" |
| `tools/` | Scripts that made the characters, skies, music and stills |

The resolution of the film adapts to the graphics hardware while it plays.

## Assets

The results are checked in, so a build needs none of these steps.

```bash
node tools/build-characters.mjs   # public/models, from Microsoft Rocketbox
node tools/build-skies.mjs        # public/sky, from Poly Haven
node tools/compose.mjs            # public/audio, needs ffmpeg
node tools/build-stills.mjs       # public/images/title*.webp and hero*.webp, needs a browser
```

The stills in `public/images` are frames of the film. The ones of the title and the hero are what a visitor sees while the film loads. They are its first frame, laid out by the styles exactly like the live picture, so run `build-stills.mjs` again after changing those shots. Licenses and credits are in [`public/credits.txt`](public/credits.txt), which the page links to and which has to ship with it.

## Deployment

The [Website workflow](../.github/workflows/website.yml) builds the page for every pull request that changes it, and publishes it to GitHub Pages when the change lands on `main`. To publish without a change, run the workflow by hand (Actions → Website → Run workflow) on `main`.

## GitHub or App Store

The download buttons in the header, the hero and at the end of the page are the same one, and `APP_STORE_ID` in [`vite.config.js`](vite.config.js) decides where it leads:

- **Empty**: "Get it on GitHub", to the install steps in the repository's README.
- **The app's number**: Apple's Mac App Store badge, to the app in the store. The descriptions for search engines and link previews change with it.

Fill it in once Apple has approved the app, since the store link doesn't work before that. The number is the "Apple ID" under App Information in App Store Connect. The page is published again once the change is on `main`.

`public/images/mac-app-store.svg` is Apple's official badge and has to stay unchanged.
