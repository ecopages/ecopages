# wiki

Vault catalog, collection access, graph lint, ingest, and wiki link rewriting.

| Module                            | Role                                                                                                                                               |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `is-enoent.ts`                    | Shared `ENOENT` guard for vault, catalog, lint, and ingest                                                                                         |
| `vault.ts`                        | Read pages and sortspec from `wiki/`                                                                                                               |
| `ingest.ts`                       | Vault → generated collection, catalog rewrite. Replaces pages and removes those whose source is gone; sort-order and catalog skip identical writes |
| `sources.ts`                      | The raw sources in `sources/`, for `/sources/<name>.md` and the lint                                                                               |
| `catalog.ts`                      | Idempotent vault-root `index.md` and `writeFileIfChanged` for generated JSON                                                                       |
| `links.ts`                        | Wiki markdown link resolution (ingest, lint, MDX remark)                                                                                           |
| `lint.ts`                         | Graph lint (`pnpm lint:wiki`)                                                                                                                      |
| `collection.ts`                   | Generated collection access and `WIKI_HOME_SLUG`                                                                                                   |
| `markdown.ts` / `remark-links.ts` | A page's Markdown for `/api/wiki`, and MDX leftover `/wiki/*.md` URLs                                                                              |

Catalog ordering preserves every page by slug, including pages with the same title. Graph lint parses Markdown links and reference definitions; code examples, images, and unused definitions do not count as inbound links.
