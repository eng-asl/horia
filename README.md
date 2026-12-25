# Horia

Engineering maths lessons, moving tools and a small MATLAB simulator, in Arabic and English.

- `content/` holds every word, colour, lesson, note and PDF entry as JSON. The desktop editor changes only this folder and `public/`.
- `site/` holds the page renderer, the tools and the styles.
- `node build.mjs` writes the website to `dist/`. No packages to install.
- `node --test tests/site.test.mjs` checks links, maths, both languages and strange input.
- `node tests/look.mjs <folder>` opens every page in a hidden browser (needs puppeteer-core; set `PPTR` and `BROWSER`).
- `editor/` is the desktop editor (Rust and Tauri).

`main` holds the source and `gh-pages` holds the finished website that GitHub Pages serves. The desktop editor updates both. Without it: `node build.mjs`, then commit `dist/` to `gh-pages` (`sh publish.sh` does this).
