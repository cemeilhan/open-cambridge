# Berkshire Street, realistic demo

One block of the Walk view with precalculated light. It is separate from the Walk page and nothing links to it.

Open it: from the repository folder run `python3 -m http.server 8014 --bind 127.0.0.1`, then go to http://127.0.0.1:8014/demo/berkshire/

What is real: building shapes, colors, streets, curbs, fences and tree positions, all exported from the Walk page.
What is illustrative: tree shapes and leaves, sun position (one fixed afternoon), clouds, rooms and curtains behind the glass, road patches, wear and grass.

Limits: light and time of day are fixed, only this block is covered, no cars or people, and buildings beyond the block stay simple.

## Rebuild
`build/export.mjs` saves the block, `list.mjs` lists it, `bake.cpp` calculates the light, `pack.mjs` makes the web files, `page.sh` builds the page. `all.sh` runs the last three. `shots.mjs` takes pictures and `check.mjs` tests the controls and speed. `all.sh` and `shots.mjs` expect the working folders used on the machine that made this.
Before exporting, apply `build/export.patch` and rebuild the Walk page: it gives the windows real depth and lets the export read the scene. Undo it afterward. The Walk page itself is unchanged here.

## Photo textures
From ambientCG, CC0: Asphalt031, Asphalt012, Concrete034, Bricks059, Bark014, Grass004.
