# Moonweave

A little space for games. Explore a growing collection of games and discover other game sites.

[Visit Moonweave](https://bin2hellnbak.github.io/Moonweave/)

## Layout

```
index.html            The site's only hand-edited page
css/                  Stylesheets (site + shared Unity player)
js/
  content.js          Site text and the list of games — edit this to add a game
  app.js              Game grid, filters and details dialog
  appearance.js       Theme and accent settings
  music.js            Background music
  navigation.js       Switching between the home page and a game
  seasonal.js         Seasonal background effects
  unity-player.js     Shared Unity WebGL player used by every game
games/<name>/
  index.html          Generated — don't edit (see below)
  build/<date>/       The game's Unity WebGL build
  StreamingAssets/
assets/
  branding/           Site icon
  games/<name>/       Cover art and screenshots for each game
  music/              Background music tracks
  site-logos/         Logos for the "More worlds to play in" section
tools/
  build-pages.mjs     Updates cache versions and rebuilds the game pages
```

There's no build step to run the site: GitHub Pages serves these files as they are.

## Making changes

After editing anything in `css/` or `js/`, or after adding a game, run this from the repo root:

```
node tools/build-pages.mjs
```

It does two things:
- Sets one new `?v=` cache version on every CSS and JS link in `index.html`, so visitors get the new files.
- Rebuilds each `games/<name>/index.html` as a copy of `index.html` with the game's title, so links straight to a game work.

## Adding a game

1. Put the Unity WebGL build in `games/<name>/build/<date>/` and its `StreamingAssets` in `games/<name>/StreamingAssets/`.
2. Put the cover and screenshots in `assets/games/<name>/`.
3. Add an entry to `games` in `js/content.js`. Copy an existing one and set `url: 'games/<name>/'` and the `webBuild` details.
4. Run `node tools/build-pages.mjs`.

## Updating a game

Games are saved on players' devices after the first visit, so repeat visits skip the download.

**Always upload a new build to a new folder**, e.g. `build/20261203/` (or `build/20261203-2/` for a second build on the same day), then update `folder`, the part counts and `downloadBytes` in `js/content.js`. Never replace the files in an existing build folder: players who already saved that build could keep the old version. Saved copies of older builds are deleted automatically the next time the game is played.
