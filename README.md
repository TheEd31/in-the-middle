# In the Middle

The website for **In the Middle**, the Episcopal Academy Middle School newspaper.

- **Read it:** https://theed31.github.io/in-the-middle/home-page.html (also embedded in the [newspaper's Google Site](https://sites.google.com/episcopalacademy.org/inthemiddle-eamsnewspaper/in-the-middle))
- **Edit it:** https://theed31.github.io/in-the-middle/editor.html

## New editors: start here

Read **[HANDOFF.md](HANDOFF.md)**. It explains how to get access, publish articles and photos, start a new edition, and hand the site to next year's team. No coding needed. The same guide is in the editor's **Help** tab.

## How it's built

A static site on GitHub Pages. No build step and no server.

| File | What it is |
| --- | --- |
| `content/site.json` | Editions, current edition, sections, staff, join box |
| `content/articles.json` | Every article (text in Markdown) |
| `images/` | Photos uploaded through the editor |
| `home-page.html`, `article.html`, `archive.html` | Reader pages, filled in by `assets/site.js` |
| `editor.html`, `assets/editor.js` | The editor; saves to this repo through the GitHub API |
| `assets/style.css`, `assets/editor.css` | Styles (EA navy `#003057` and light blue `#9BCBEB`) |
| `boston-trip.html` etc. | Old links, forwarded to `article.html?a=...` |

To preview locally, run `python3 -m http.server` in this folder and open http://localhost:8000/home-page.html.

Originally created by Victor Tsai (Class of '30). Articles from 2025 are in [InTheMiddleArchive](https://github.com/TheEd31/InTheMiddleArchive).
