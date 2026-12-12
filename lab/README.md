# StoryStitcher Lab

The Lab is a copy of StoryStitcher for trying out new mechanics, tile sets and kits before learners see them.

- Editor: https://endlessm.github.io/storystitcher/lab/
- Village: https://endlessm.github.io/storystitcher/lab/village.html

It runs the same code as the real StoryStitcher. The only difference is `lab/lab.js`, which the lab pages load and the real pages never do. It:

1. turns lab mode on (`window.TB_CONFIG.lab`), so anything marked lab-only shows up,
2. keeps the lab's saved projects, hearts and settings apart from the real ones (they're saved under `lab:` names),
3. sends games, hearts and sessions to the lab's own Village: the same Village script keeps them in a "Lab test games" folder and under `lab_` settings, so nothing from the lab reaches the real Village,
4. shows a purple LAB badge.

## Making something lab-only

- A kit: add `lab: true` to it in `KITS` (app.js).
- Art or tiles: give the item `lab: true` when it's added to `A.items` (assets.js). Lab art files can live in `lab/`, so the real StoryStitcher never downloads them.
- Anything else (a mechanic, an Inspector option): wrap it in `if (window.TB_CONFIG && window.TB_CONFIG.lab) { ... }`.

To release something, remove its lab marking. It's live for everyone on the next deploy.

New mechanics that change how games play (play.js) still ship in the real code, so they need to leave existing games playing exactly as before until a game uses them.

## Keeping the lab pages up to date

`lab/index.html` and `lab/village.html` are made from the real pages. After changing `index.html` or `village.html`, run:

    python3 lab/make_lab.py

and commit the two lab pages with your change.
