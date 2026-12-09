# wineguru.blog

The WineGuru website: landing page, privacy policy and terms of use. Served by GitHub Pages at https://wineguru.blog.

The privacy policy and terms are also kept in the app repository (`legal/`); change both together.

## /admin

Lesson copy and photo editor. Sign in with a WineGuru email code; only accounts in `public.admins` can change anything (enforced by the database). `schema.js` is built from the app's `src/lessons/schema.ts` (see the app repo), `map.json` from `curriculum/lessons.csv`, and `seed/` holds the photos bundled with the app for the one-time copy into Storage.

## /blog

Articles live in `blog-src/` as Markdown with a short header (see the top of `blog-src/build.py` for the fields). Photos go in `img/blog/` at 1200×750. After adding or editing an article, run:

    python3 blog-src/build.py

It writes the article pages, `blog/index.html`, `blog/feed.xml`, `sitemap.xml`, `robots.txt` and the three latest articles on the landing page. Commit the generated files too. Files starting with `_` are drafts and are skipped. The build warns about em dashes, semicolons and long descriptions.
