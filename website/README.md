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
- `?t=42&hold` stops it there, to look at one moment. `<html>` gets the class `film-held` once the picture is ready to be captured. This only works with `npm run dev`, and so do seconds after the switch (33.6) without `hold`; the built page waits at the switch.
- `#top`, or any other hash, skips the film. So does the *reduce motion* setting; the film still plays from **Watch the intro**.
- Without WebGL or JavaScript, the page shows stills instead.

## Where things are

| Path | What it does |
| --- | --- |
| `index.html`, `src/styles.css` | The page and all of its text |
| `two-airpods-one-mac/index.html` | Guide for people who search for a way to do this |
| `src/main.js` | Title screen, film, switch and page; keeps the film in step with the music |
| `src/film/time.js` | Tempo and length of the parts, shared by the picture and the sound |
| `src/film/film.js` | The script: shots, camera, acting |
| `src/film/stage.js` | Light, characters and rendering for a given moment |
| `src/film/pace.js` | How sharp the film is drawn, and how often |
| `src/film/game.js` | *Loamline*, the downhill mountain bike game on her display |
| `src/film/rider.js` | The rider of the game, who also turns up outside the train |
| `src/downhill/` | The shapes of the game: its trail, the woods, the rider and the bike |
| `src/race/` | The same rider in the real night: his way along the ridge and over the train |
| `src/world/`, `src/cabin/` | Landscape, train; coach and props |
| `src/shapes/` | Works out the shapes of the landscape, the coach and the game in a worker, next to the page |
| `src/post.js` | Depth of field, bloom, grading |
| `src/sound.js` | The four pieces of music, and one volume per ear in "Try it" |
| `tools/` | Scripts that made the characters, skies, music and stills |

## Search engines

`PAGES` in [`vite.config.js`](vite.config.js) lists the pages of the site. The build puts all of them into `sitemap.xml`, with the date of the last commit that changed their `index.html`, and `public/robots.txt` points there. To add a page, create a folder with an `index.html` and add it to `PAGES`.

## Loading and speed

- The film loads in two steps. The world outside comes first: as soon as it is there, the title moves and the film can start. The coach and the two of them follow, and are needed when the camera reaches the train after twelve seconds (`BOARDING`). If they are late, the film fades out and waits; if the title already took long, it doesn't start before everything is there. The music comes last, except for its first seconds (`opening.m4a`), which are a copy of the start of `intro.m4a` that the film can start with.
- The canvas has up to two pixels for each one of the page. `pace.js` decides how many of them the scene is drawn with: it times a frame at the start and again when frames are late, so that a phone in power-saving mode, which shows 30 frames per second at most, keeps its sharp picture. On weak graphics it halves the frame rate before the picture gets soft.
- Nothing of the landscape, the coach or the game is loaded: their shapes and surfaces are worked out in a worker (`src/shapes`), so the page stays free to react and to draw the title. `scenery.js`, `interior.js`, `forest.js` and the other files it uses must not touch the page or WebGL. The coach is put together while the two of them are still being downloaded.
- Phones get smaller textures of the two of them (`public/models/small`).
- The film may be running while the coach is put together, so nothing there may take long at once: `#introduce` in `stage.js` hands the coach to the graphics a few objects at a time.
- Shaders are compiled side by side and before they are needed. Three.js makes all of them anew when the number of lights changes, so every light is in the scene from the start.
- On the page, only the blurred world outside moves. While the pointer rests, the film is drawn half as often there (`rest` in `pace.js`), which leaves time for a sharper picture and takes load off the graphics. A display that shows only 30 frames per second keeps all of them.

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
