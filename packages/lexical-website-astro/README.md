# Lexical website on Astro

[lexical.dev](https://lexical.dev), built with [Astro](https://astro.build). It replaced the Docusaurus site in [`lexical-website`](../lexical-website), which still has the guides, images and components that this one uses.

```sh
pnpm run start      # develop, at http://localhost:3001
pnpm run build      # build into dist/, with the examples the pages embed
pnpm run serve      # serve dist/ as Vercel would
pnpm run test-site  # check the pages, links and editors of dist/ in a browser
```

## Where the pages come from

| Pages | Source |
| --- | --- |
| Guides | `../lexical-website/docs`, and the README of each package |
| API reference | Doc comments in the source of the public packages |
| Home, community and gallery | `src/pages`, with the React components and images of `../lexical-website` |
| Styles | [Infima](https://infima.dev) and `../lexical-website/src/css`, and in `theme.css` the parts of Docusaurus's theme that the site uses |
| Editors | `examples/`, running the Lexical of this checkout |

Edit a guide in `../lexical-website/docs`, and both sites change. `scripts/guides.mjs` writes a copy of it to `.generated`, with what only Docusaurus understands turned into plain MDX. `scripts/api.mjs` writes the API reference there. While the dev server runs, a guide that changes is written again; a change to a doc comment, or a new guide, needs a restart. A component from `../lexical-website` gets what it imports from Docusaurus from `src/docusaurus`. The dev server has no search, and shows the embedded examples only after a `pnpm run build`. Vercel builds this site from `main`, with the command and the redirects in `vercel.json`.

## Deleting the Docusaurus site

1. Make the output of `scripts/guides.mjs` the source of the guides, and delete that script.
2. Move the images, the styles and the components that `@site` finds in `../lexical-website` here, and delete `src/docusaurus`.
3. Delete `lexical-website`.
