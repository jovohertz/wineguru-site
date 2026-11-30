# wineguru.blog

The WineGuru website: landing page, privacy policy and terms of use. Served by GitHub Pages at https://wineguru.blog.

The privacy policy and terms are also kept in the app repository (`legal/`); change both together.

## /admin

Lesson copy and photo editor. Sign in with a WineGuru email code; only accounts in `public.admins` can change anything (enforced by the database). `schema.js` is built from the app's `src/lessons/schema.ts` (see the app repo), `map.json` from `curriculum/lessons.csv`, and `seed/` holds the photos bundled with the app for the one-time copy into Storage.
