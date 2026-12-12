# StoryStitcher Dev mode

Dev mode is a copy of StoryStitcher for trying out new mechanics, tile sets and kits before learners see them.

- Editor: https://endlessm.github.io/storystitcher/dev/
- Village: https://endlessm.github.io/storystitcher/dev/village.html
- To switch: StoryStitcher's Admin button (PIN) → Open Dev mode / Leave Dev mode.

It runs the same code as the real StoryStitcher. The only difference is `dev/dev.js`, which the Dev pages load and the real pages never do. It:

1. turns Dev mode on (`window.TB_CONFIG.dev`), so anything marked dev-only shows up,
2. keeps Dev mode's saved projects, hearts and settings apart from the real ones (they're saved under `dev:` names),
3. sends games, hearts and sessions to Dev mode's own Village: the same Village script keeps them in a "Dev test games" folder and under `dev_` settings, so nothing from Dev mode reaches the real Village,
4. shows a DEV badge.

## Making something dev-only

- A kit: add `dev: true` to it in `KITS` (app.js).
- Art or tiles: give the item `dev: true` when it's added to `A.items` (assets.js). Dev art files can live in `dev/`, so the real StoryStitcher never downloads them.
- Anything else (a mechanic, an Inspector option): wrap it in `if (window.TB_CONFIG && window.TB_CONFIG.dev) { ... }`.

To release something, remove its dev marking. It's live for everyone on the next deploy.

New mechanics that change how games play (play.js) still ship in the real code, so they need to leave existing games playing exactly as before until a game uses them.

## Keeping the Dev pages up to date

`dev/index.html` and `dev/village.html` are made from the real pages. After changing `index.html` or `village.html`, run:

    python3 dev/make_dev.py

and commit the two Dev pages with your change.
