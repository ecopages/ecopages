---
'ecopages': patch
---

`ecopages init` scaffolds theme scripts without `defer`, so the theme applies before first paint. The docs-starter template serves its Markdown twins, `llms.txt` and `skill.txt` from route files in place of the removed generate script, and every template carries the re-synced skill packs.

Migrating a docs-starter project made with 0.10 to the route files: delete `src/public/llms.txt` and `src/public/docs-llm/`, which the removed `generate:llms` script wrote and `.gitignore` hid, and in `package.json` remove the `generate:llms` script and the `pnpm run generate:llms &&` step from the `dev`, `build` and `start` scripts, which otherwise stop at the missing script before Ecopages runs. The `scripts/generate-llm-docs.ts` file can go too. A public file at a path a route file serves stops `ecopages dev` and `ecopages build` with an error naming both files. The Markdown twins move from `/docs-llm/<section>/<slug>.md` to `/docs/<section>/<slug>.md`, on ecopages.app too, so links to the old paths, such as those in the skill packs `ecopages init` copied in 0.10, now return 404; copy the skill packs from a new template to update them.
