# Nafisa

The desktop editor for this website. Rust and Tauri, Windows, about 4 MB.

- She edits a copy on her laptop (`%APPDATA%\Nafisa`). Nothing is public until she presses publish.
- Publishing saves the source to `main` and the finished pages to `gh-pages`. It never forces a push: if `main` moved, the two versions are merged first.
- Draft notes, private PDFs and uploads that no public page uses never leave the laptop.
- The preview uses this repo's own `site/render.mjs`, so the preview and the website cannot differ.

## Connecting a laptop

Publishing needs a GitHub fine-grained token made by the repo's owner: only this repository, Contents read and write, nothing else. It is pasted once and kept in Windows Credential Manager. To cut a laptop off, revoke the token on GitHub.

## Build and test

- `npm install`, then `npm run build`. The installer appears in `src-tauri/target/release/bundle/nsis`.
- `cargo test` in `src-tauri` checks merging, paths and the key store.
- `node tests/app.mjs` drives the real program against a pretend GitHub (needs puppeteer-core through `PPTR`, and `node build.mjs` run once in the repo root).
- `node tests/real.mjs <empty folder>` reads the real repo without a key.
