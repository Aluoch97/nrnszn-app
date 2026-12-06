# Team SOPs

Each `.md` file here (except this one) is one SOP on www.nrnszn.com/team, which only signed-in team members can open.
These files are NOT published as pages: `scripts/gen-sops.mjs` bundles them into the server code (`src/edge/sops-data.js`).

To add one: copy an existing file, give it a lowercase-with-dashes name, fill in the front block, write it, then run `npm run build`
(it regenerates `src/edge/sops-data.js`; commit both). What you can use: `## Heading`, `### Smaller heading`, paragraphs,
`- list`, `1. numbered`, `- [ ] a step to tick off`, `> Note: …`, `---`, `**bold**`, `` `exact words` ``, `[link](https://…)`.
Write for someone on their first week: every click, what they should see, and how they know it worked.
