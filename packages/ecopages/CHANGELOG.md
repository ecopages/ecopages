# Changelog

## 0.17.1

### Patch Changes

- Updated dependencies [[`8f20ec4`](https://github.com/ecopages/ecopages/commit/8f20ec4287f240a305e06fb2b920587fb69797eb)]:
    - @ecopages/core@0.17.1
    - @ecopages/file-system@0.17.1

## 0.17.0

### Patch Changes

- [#1581](https://github.com/ecopages/ecopages/pull/1581) [`5b87215`](https://github.com/ecopages/ecopages/commit/5b87215f5d0f0096203988e706441f9443749248) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages init --install` works with pnpm 11. The new project has a `pnpm-workspace.yaml` that approves the install script of esbuild. Before, pnpm stopped with `ERR_PNPM_IGNORED_BUILDS`. A project created inside a pnpm workspace does not get the file: approve esbuild in the workspace root. One created inside an npm, Yarn or Bun workspace gets it only when pnpm runs `init`.

    `ecopages init` no longer deletes the project when the install or the dev server fails. The error names the command that failed and the one to run to continue.

    `ecopages init` no longer deletes or writes into something it did not create at the target: a link that leads nowhere, or a folder that appears during the download, is refused and kept.

    `ecopages init --install` and `--start` start npm and pnpm on Windows, where Node cannot run their `.cmd` files directly.

- [#1583](https://github.com/ecopages/ecopages/pull/1583) [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781) Thanks [@andeeplus](https://github.com/andeeplus)! - Update dependencies, with security fixes in `ws` (`@ecopages/core`) and `sharp` (`@ecopages/image-processor`).
- Updated dependencies [[`cccf6bd`](https://github.com/ecopages/ecopages/commit/cccf6bdf6b92b008c275faae35314f950114cc92), [`242bbcb`](https://github.com/ecopages/ecopages/commit/242bbcb9bb896d353c101141dcbdfebd708f0759), [`39dbeff`](https://github.com/ecopages/ecopages/commit/39dbeff2f4744d98f57cf7f483456b1219f59b40), [`b8f2f39`](https://github.com/ecopages/ecopages/commit/b8f2f39424c1a9c002626b4a4e377f02f79ef08c), [`53e597f`](https://github.com/ecopages/ecopages/commit/53e597f5fddb48f76ce4a24c82840e389f8753aa), [`72acfe9`](https://github.com/ecopages/ecopages/commit/72acfe9511b0909d0ca9b79bce6b388ee7c5df67), [`9314bb3`](https://github.com/ecopages/ecopages/commit/9314bb39824863bb11e44da25fa3b8caf24116e1), [`3bdaa69`](https://github.com/ecopages/ecopages/commit/3bdaa6903e916dafa6b61b286295eb5a0876f397), [`cb6fd5c`](https://github.com/ecopages/ecopages/commit/cb6fd5c7f31fabdbd04aa0e4be61164e0651ee0f), [`c754fec`](https://github.com/ecopages/ecopages/commit/c754fec07d80e7320b35e73e379ab7a9b1a99421), [`6fe9b5c`](https://github.com/ecopages/ecopages/commit/6fe9b5c0bd348f80a86833e7177dfa7d1703cb1a), [`483683c`](https://github.com/ecopages/ecopages/commit/483683c378f7c74c210f4b5b6f8f71c95d7b5916), [`c4a7e19`](https://github.com/ecopages/ecopages/commit/c4a7e19399289b02b35c03f89207a94c0d284826), [`faffd35`](https://github.com/ecopages/ecopages/commit/faffd35acb4a24609ebc04ebfdcdf624cfab245f), [`753a950`](https://github.com/ecopages/ecopages/commit/753a950e14effc64358734a97c954ba3e07b0891), [`7128cdf`](https://github.com/ecopages/ecopages/commit/7128cdf153ac7a50eb96f7fda18b268a3fb35357), [`f159089`](https://github.com/ecopages/ecopages/commit/f159089bed147bb5d4b1ecadd7b3b40c0acf26aa), [`57068a0`](https://github.com/ecopages/ecopages/commit/57068a0ec1e35d344c7c573e0d951e858b12a321), [`4c8df5a`](https://github.com/ecopages/ecopages/commit/4c8df5a20d40b74037d4bfcdef9868a26c9f7d9f), [`1d1e504`](https://github.com/ecopages/ecopages/commit/1d1e504f005a9e995dfd0bb1173a3ab15309f451), [`3217630`](https://github.com/ecopages/ecopages/commit/3217630c5464b955690bb1cd11a8b07735d0f183), [`18e2084`](https://github.com/ecopages/ecopages/commit/18e208488861368225cbc53a91056b2a4d33b937), [`f9eabdd`](https://github.com/ecopages/ecopages/commit/f9eabdd3e1bd964d224309f1a515cfcb060a4c4f), [`26878dc`](https://github.com/ecopages/ecopages/commit/26878dc1bfb61c05f97153fb0ee520dba4266822), [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781), [`11c0bc8`](https://github.com/ecopages/ecopages/commit/11c0bc82567eb1748dacde708f1b86fe363157c6)]:
    - @ecopages/core@0.17.0
    - @ecopages/file-system@0.17.0

## 0.16.2

### Patch Changes

- Updated dependencies [[`434db87`](https://github.com/ecopages/ecopages/commit/434db87be64dc6e3e762ea79898457667dbb7b1d)]:
    - @ecopages/core@0.16.2
    - @ecopages/file-system@0.16.2

## 0.16.1

### Patch Changes

- [#1561](https://github.com/ecopages/ecopages/pull/1561) [`3f38d67`](https://github.com/ecopages/ecopages/commit/3f38d672408a207617d4fd875f101bfacdacbad6) Thanks [@andeeplus](https://github.com/andeeplus)! - Update `@ecopages/logger` to 0.3.0 and `@ecopages/scripts-injector` to 0.1.6. `npm install` no longer warns about a TypeScript 5 peer dependency or installs a second TypeScript.

    - Logged errors show their cause and properties.
    - Output that goes to a file or a pipe has no color. Set `FORCE_COLOR` to keep it, or `NO_COLOR` to turn color off everywhere.
    - A click, key press or touch on a component whose lazy script is still loading runs once the script is ready, with the modifier keys it was made with. This also works for labels in Firefox and for touch in Safari.

- Updated dependencies [[`3f38d67`](https://github.com/ecopages/ecopages/commit/3f38d672408a207617d4fd875f101bfacdacbad6)]:
    - @ecopages/core@0.16.1
    - @ecopages/file-system@0.16.1

## 0.16.0

### Minor Changes

- [#1522](https://github.com/ecopages/ecopages/pull/1522) [`4cd1320`](https://github.com/ecopages/ecopages/commit/4cd1320dc5e995fc57c45157159b313195b1f900) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove API nothing used:

    - `assertIsViewReference` from `@ecopages/core/view-reference`; use `isViewReference`.
    - `assertContentEntryOwnerLane` from `@ecopages/content-processor/ownership`; `invokeContentEntry` applies the same check.
    - `normalizePageLayoutComponents` from `@ecopages/react/layout-compose`.
    - The `ECOPAGES_ROLLDOWN_BUILD_METRICS` variable, which logged nothing; set `ECOPAGES_REQUEST_PIPELINE_METRICS` for request measurements.

- [#1532](https://github.com/ecopages/ecopages/pull/1532) [`d1ff375`](https://github.com/ecopages/ecopages/commit/d1ff3757c9062c48af9b430f56ae3e095ba9296d) Thanks [@andeeplus](https://github.com/andeeplus)! - Require TypeScript 7.1 or later for type checking, up from TypeScript 5.

    To upgrade an app, set `typescript` to `^7.1.0` and use an editor that runs the TypeScript 7 language server. TypeScript 7 removed `baseUrl`, so write `paths` relative to `tsconfig.json`, and it loads a global `@types` package only when `compilerOptions.types` names it: install `@types/node` and add `"types": ["node"]`. A script that imports the compiler API from `typescript` moves to `typescript/sync` and `typescript/ast`.

    `@ecopages/codemod` no longer needs TypeScript installed.

### Patch Changes

- Updated dependencies [[`69a6d14`](https://github.com/ecopages/ecopages/commit/69a6d1440ebddc137f504a8ddef28e83b8b76b94), [`dd019ee`](https://github.com/ecopages/ecopages/commit/dd019ee35595a63c8c4680e0655d048174163f0a), [`5d57318`](https://github.com/ecopages/ecopages/commit/5d57318fc02d2189da9282b2e54ff2836ee4c933), [`ecffedd`](https://github.com/ecopages/ecopages/commit/ecffedd2873b555e6e1a50454bed2c1d282a93aa), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`4cd1320`](https://github.com/ecopages/ecopages/commit/4cd1320dc5e995fc57c45157159b313195b1f900), [`aa33dd2`](https://github.com/ecopages/ecopages/commit/aa33dd2f70770e5d553672fe4078aeef3d38da70), [`0db8e5c`](https://github.com/ecopages/ecopages/commit/0db8e5c5c1e14a6add463f51b1f1626d3e0cc07e), [`dd07d46`](https://github.com/ecopages/ecopages/commit/dd07d4679f122b759f830f516717defbac40d8ea)]:
    - @ecopages/core@0.16.0
    - @ecopages/file-system@0.16.0

## 0.15.1

### Patch Changes

- Updated dependencies [[`11dea2e`](https://github.com/ecopages/ecopages/commit/11dea2e32828f8efa582c78133bfb4e096befbc1)]:
    - @ecopages/core@0.15.1
    - @ecopages/file-system@0.15.1

## 0.15.0

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.15.0
    - @ecopages/file-system@0.15.0

## 0.14.1

### Patch Changes

- Updated dependencies [[`e84cde4`](https://github.com/ecopages/ecopages/commit/e84cde43d269c3cdd57185e29591ef83098377ee)]:
    - @ecopages/core@0.14.1
    - @ecopages/file-system@0.14.1

## 0.14.0

### Patch Changes

- Updated dependencies [[`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01)]:
    - @ecopages/core@0.14.0
    - @ecopages/file-system@0.14.0

## 0.13.1

### Patch Changes

- Updated dependencies [[`5ab7364`](https://github.com/ecopages/ecopages/commit/5ab7364a50191b42ca372ced7c9a1eb278d46d33), [`c9235a8`](https://github.com/ecopages/ecopages/commit/c9235a84c10b2cfbac0d808f14bdcc9ed6fd5cba), [`34d5468`](https://github.com/ecopages/ecopages/commit/34d54689b5e2e62c566a42b67d0652403c42fc71), [`1bb5481`](https://github.com/ecopages/ecopages/commit/1bb548155c3accf68de9591f76f958f96b7bdfd9), [`1422b5d`](https://github.com/ecopages/ecopages/commit/1422b5d966b649267d91330971eeac7588119768)]:
    - @ecopages/core@0.13.1
    - @ecopages/file-system@0.13.1

## 0.13.0

### Patch Changes

- Updated dependencies [[`4924107`](https://github.com/ecopages/ecopages/commit/4924107282d34ddb3c292762bc6834470898eb35), [`8583087`](https://github.com/ecopages/ecopages/commit/85830879363ecf0bcf313be75ee484de1dddc231), [`27a441b`](https://github.com/ecopages/ecopages/commit/27a441bb459062d76509674c24c39b24717f0884)]:
    - @ecopages/core@0.13.0
    - @ecopages/file-system@0.13.0

## 0.12.3

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.12.3
    - @ecopages/file-system@0.12.3

## 0.12.2

### Patch Changes

- Updated dependencies [[`ac3628f`](https://github.com/ecopages/ecopages/commit/ac3628f4166a53d75e465a86d00851b9a52821bb)]:
    - @ecopages/core@0.12.2
    - @ecopages/file-system@0.12.2

## 0.12.1

### Patch Changes

- Updated dependencies [[`e5c095a`](https://github.com/ecopages/ecopages/commit/e5c095a7bf49526806c256b7892ada92e20ba6df), [`7223b97`](https://github.com/ecopages/ecopages/commit/7223b979351b3138e116171b7922e51ed1cf696e)]:
    - @ecopages/core@0.12.1
    - @ecopages/file-system@0.12.1

## 0.12.0

### Minor Changes

- [#1448](https://github.com/ecopages/ecopages/pull/1448) [`bbbccdc`](https://github.com/ecopages/ecopages/commit/bbbccdc8afafe3e51d5ebeea30548f8096018a30) Thanks [@andeeplus](https://github.com/andeeplus)! - The `docs-starter` template writes `/404.md`, the Markdown not-found page agents get at a missing URL, and shows the opt-in agent readiness options (organization, trust links and agent skills) in `src/docs.config.ts`.

- [#1447](https://github.com/ecopages/ecopages/pull/1447) [`4e65299`](https://github.com/ecopages/ecopages/commit/4e6529945dd73be9863002a5a0ebd92c9fd2d563) Thanks [@andeeplus](https://github.com/andeeplus)! - The `docs-starter` template is rebuilt on `@ecopages/docs-kit`: its config, Html, docs route and error pages are a few lines each, and it ships `llms.txt`, Markdown twins and search. The `llm-wiki` template searches with MiniSearch in a `RuiCommandPalette` from `@ecopages/radiant-ui`.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`e6d5f1c`](https://github.com/ecopages/ecopages/commit/e6d5f1cd9949b818c6e9f48ceb1bb9d095420154) Thanks [@andeeplus](https://github.com/andeeplus)! - The `docs-starter` template shows the new docs-kit page features: the Guides section has a landing page, `src/content/docs/guides/index.mdx`, at `/docs/guides`; the Writing content page wears the `experimental` badge; and its code example shows a file title with `title="..."`.

- [#1450](https://github.com/ecopages/ecopages/pull/1450) [`28d1965`](https://github.com/ecopages/ecopages/commit/28d196531e1b52f5149eacb66c8bc10c103ce1fa) Thanks [@andeeplus](https://github.com/andeeplus)! - The `llm-wiki` template is built on `@ecopages/docs-kit`: its Html, layout, theme toggle, Copy for LLM, pagination, error pages and Mermaid diagrams come from the kit, and wiki pages keep their `/wiki/<category>/<page>` URLs through the kit's `root` option, with the kit's wording set to the wiki's through `labels`. The page route, its Markdown twin, `/404.md` and a new `/llms.txt` are the kit's; the twin is now the page's extracted Markdown, without the frontmatter, which `/api/wiki/<category>/<page>` still returns. Each page's Markdown twin is a Generated File, so a clean build writes it and `Accept: text/markdown` on the page URL answers it with `Vary: Accept`; a missing page asked for as Markdown answers with `/404.md`. The `?format=md` query no longer selects Markdown: use the `.md` twin or the `Accept` header. `/api/wiki/<category>/<page>` now answers, and ingest writes a generated file only when its contents change, so an unchanged vault raises no watch event in `ecopages dev`. A category's `index.md` is its section landing page at `/wiki/<category>`: wiki links to it, `WIKI_HOME_SLUG` and the home catalog use that URL. The first build after a `sortspec.md` change orders pages by the new sort order.

### Patch Changes

- [#1448](https://github.com/ecopages/ecopages/pull/1448) [`bbbccdc`](https://github.com/ecopages/ecopages/commit/bbbccdc8afafe3e51d5ebeea30548f8096018a30) Thanks [@andeeplus](https://github.com/andeeplus)! - Official templates link the hosted Building with Ecopages skill at its new URL, `https://ecopages.app/.well-known/agent-skills/building-with-ecopages/SKILL.md`. The old `/skill/SKILL.md` and `/skill.txt` URLs are gone.
- Updated dependencies [[`7e99314`](https://github.com/ecopages/ecopages/commit/7e99314726ceef0f5f8441b88f9013e6cae670a4), [`e530bb8`](https://github.com/ecopages/ecopages/commit/e530bb87e2b9c0e341c71c0b34451b14971ee80e), [`9151f61`](https://github.com/ecopages/ecopages/commit/9151f61da8acefd709055da0d3588f0d310ef33c), [`ad54287`](https://github.com/ecopages/ecopages/commit/ad5428735f5629744252922762c2cedcd501e981), [`42a958c`](https://github.com/ecopages/ecopages/commit/42a958c4bcf3612d1b4e71a745ec12cabee48624), [`80a3792`](https://github.com/ecopages/ecopages/commit/80a37921691f70cfee4f1600b66e662f47d3c5be), [`801a6ee`](https://github.com/ecopages/ecopages/commit/801a6eeec61c2030cfc61467b9c6ed06b023bf81), [`1389029`](https://github.com/ecopages/ecopages/commit/13890292fe364bb2f3529fdaa5fa3752ffa9d40f), [`7069844`](https://github.com/ecopages/ecopages/commit/7069844ece2696cc851d6bc72724251e11154ab9), [`7589e6b`](https://github.com/ecopages/ecopages/commit/7589e6b3ca746bc35cb41935f2245f2b3a84f491), [`4ec0ffd`](https://github.com/ecopages/ecopages/commit/4ec0ffd1e3c75e87cd117cba9bb786f3aebfa841), [`bedd43e`](https://github.com/ecopages/ecopages/commit/bedd43eb5efcd54a26abf6c138a6f0f296286e63), [`4b329c6`](https://github.com/ecopages/ecopages/commit/4b329c664f19ba724d73f50bb45b69cbf851413a), [`4735982`](https://github.com/ecopages/ecopages/commit/4735982a288c241712431b6138ccbcb2710df423), [`c66b786`](https://github.com/ecopages/ecopages/commit/c66b7861634ddbc581491afddf61c0df9a8c7730), [`1e4fae0`](https://github.com/ecopages/ecopages/commit/1e4fae0280cb5a991276226d4264ebeb1126afbf)]:
    - @ecopages/core@0.12.0
    - @ecopages/file-system@0.12.0

## 0.11.3

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.11.3
    - @ecopages/file-system@0.11.3

## 0.11.2

### Patch Changes

- Updated dependencies [[`7259574`](https://github.com/ecopages/ecopages/commit/72595744afe1cb5e4b0192278444d52185cdbddd)]:
    - @ecopages/core@0.11.2
    - @ecopages/file-system@0.11.2

## 0.11.1

### Patch Changes

- Updated dependencies [[`48bbc3f`](https://github.com/ecopages/ecopages/commit/48bbc3fad96e9d47d0986befe1e83e6ee7a5b405), [`c63bdc0`](https://github.com/ecopages/ecopages/commit/c63bdc0d619cba7d8aeeb5967c0b0eff97b6c6b1)]:
    - @ecopages/core@0.11.1
    - @ecopages/file-system@0.11.1

## 0.11.0

### Minor Changes

- [#1316](https://github.com/ecopages/ecopages/pull/1316) [`814ff91`](https://github.com/ecopages/ecopages/commit/814ff91c028e6f63352525bfab81b31f294455d6) Thanks [@andeeplus](https://github.com/andeeplus)! - Submit a same-origin `<form method="get">` as a client navigation. The router goes to the form's action with the fields as the query, the URL the browser would load, so a search box or a filter form needs no script of its own and still works without JavaScript. The submitter's `formaction`, `formmethod` and `formtarget` win over the form's, and the router leaves a form to the browser when its method is not GET, its `target` is not `_self`, its action is on another origin or a static file, a `submit` listener already called `preventDefault()`, or the form or its submit button has `data-eco-reload` (the `reloadAttribute`). The query includes the submit button's `name` and `value` from Chrome 112, Safari 16.4 and Firefox 111, and the templates now target Chrome 112 instead of 111. `@ecopages/core/client` exports `getFormNavigationDecision()` and `getNavigableHrefFromSubmit()` for it.

- [#1358](https://github.com/ecopages/ecopages/pull/1358) [`b0f4473`](https://github.com/ecopages/ecopages/commit/b0f4473d98cfb958f749efb25bbe9fd0c7c968a9) Thanks [@andeeplus](https://github.com/andeeplus)! - A production build owns its layout: `ecopages start` and `node dist/server/app.mjs` take the client output and the config from the selected `dist/`, never from the working directory or from a root inferred from the config. Starting from the folder above the app, as `ecopages start --dist-dir app/dist` or `node app/dist/server/app.mjs`, now works. So does a relative `createApp({ configFile })`, which now resolves against the folder the build ran in, wherever the server starts.

    `ecopages start` and the server's serve config loader check the server entry and the serve config that `dist/server/manifest.json` names before they run or import them: a file outside `dist/`, or a link out of it, fails with a message naming it. `loadEcoPagesConfig({ directories })` in a host that runs an emitted server graph fails when `directories.distDir` names an output other than the graph's own.

    Breaking, acceptable before 1.0: `dist/server/processed-assets.json` is now format 9 and names each output relative to `dist/`, so a build from an earlier version fails `ecopages start` and asks for a new build. `@ecopages/core/cli` no longer exports `resolveEmittedEcoConfigPath`. It exports `resolveProductionEmittedConfig`, which reads the config from the deploy manifest.

- [#1334](https://github.com/ecopages/ecopages/pull/1334) [`9899529`](https://github.com/ecopages/ecopages/commit/9899529a9b17431b9df67bd3ee5b5ad1392285f5) Thanks [@andeeplus](https://github.com/andeeplus)! - Run `ecopages dev` from one server graph per process, as `ecopages build` does. The dev child no longer runs `app.ts` through tsx: before `app.ts` runs, the CLI builds and loads the config, sets each Processor up once, and builds `app.ts`'s graph into `<workDir>/server-graph/`, in a folder of the process's own that goes when it exits, then runs the graph's `app.mjs`. Each Page, Endpoint and view joins the graph on its first request and reuses every module the graph holds, so `app.ts`, the Pages and the Endpoints share one instance of each server module in dev, as under `ecopages start`; dev writes nothing under `distDir`. A save marks the modules that read the file stale, and a request rebuilds the stale modules it reaches before it is served, and an edit to a module only routes import applies without a restart, keeping the state of every module it did not change. An edit to `app.ts` or a module it imports restarts the dev server, as an edit to the config, a file it imports or a `.env` file does. A route that does not build keeps the last version that did, and the error shows in the browser overlay. When a Processor's data changes, the routes that import a module it provides, such as `ecopages:images` or a content collection, see the new data without a restart. A content collection's server module is built into the graph with the Pages that import it, instead of a separate build, so it shares their instance of every module it imports. A route that reaches a module of `app.ts`'s graph that imports a view, such as a barrel, restarts the dev server once and answers 503 meanwhile; `<workDir>/server-graph-shared-modules.json` remembers the module for the next start. On Node, stacks name the source files; Bun applies no source map to the graph's files, so its stacks name them instead. The files the config imports and the modules app code imports are two copies in dev too, as in `ecopages build`, so state the config writes into a module a Page imports is not what the Page reads. Without a config file `ecopages dev` now fails before `app.ts` runs, as `ecopages build` does, with a message to add `eco.config.ts` or pass `--config`. `ecopages dev:watch` now restarts the dev server on every server change through the CLI, instead of the runtime's `--watch`, and `ECOPAGES_ENTRY_WATCH` is gone.

- [#1369](https://github.com/ecopages/ecopages/pull/1369) [`22f1df3`](https://github.com/ecopages/ecopages/commit/22f1df3dc22ad67c33a972322e8ed7ab764792bc) Thanks [@andeeplus](https://github.com/andeeplus)! - Only the `ecopages` CLI sets an app's mode now. It passes the mode to the app process in an internal environment variable instead of a command-line flag. `createApp()` no longer reads `--dev`, `--build`, `--preview`, `--port` or `--hostname` from the command line, so a host program with flags of those names no longer switches the app into dev mode, a build or another port. Without the CLI, `createApp()` also leaves the process's `NODE_ENV` as it is. Run `ecopages dev`, `ecopages build` or `ecopages preview` instead of `node app.ts --dev`, `--build` or `--preview`, and set the port with `--port` on the CLI or `ECOPAGES_PORT`.

- [#1326](https://github.com/ecopages/ecopages/pull/1326) [`9dc8f48`](https://github.com/ecopages/ecopages/commit/9dc8f48f58d943a5de06b6e3574b2e11942a339e) Thanks [@andeeplus](https://github.com/andeeplus)! - Build and run production from one server graph. `app.ts`, every route and view, and the `ssr: true` scripts are entries of one build, so `ecopages start` evaluates each server module once: `app.ts`, Pages and Endpoints share module state and classes. Core and the Ecopages packages are no longer bundled into the server output: they load from `node_modules` like any package, so the app, the config, the build and every Worker run on one core. `ecopages build` and `ecopages preview` now run in one process, without tsx: the config is built and loaded, the Processors are set up once, the server graph is emitted into `dist/server/`, and its `app.mjs` runs the build, so the static export uses exactly the modules `start` serves; a static-only build leaves no `dist/server/`. During the build the config and the files it imports keep their source `import.meta`, so a build tool the config imports, such as a Markdown plugin, finds its files next to its source. The config is loaded from a build of its own, so during `ecopages build` and `ecopages preview` a module that both the config and app code import is two modules, one for each, where it was one before: state the config writes into it, such as a registry it fills, is not what a Page reads at build time. `ecopages start` does not run the config. Compute such values in the module app code imports instead. `dist/server/app.bundle.mjs` is gone: `app.mjs` is the compiled `app.ts`, and a wrapper that imports it needs no `ECOPAGES_CONFIG_FILE`, only `NODE_ENV=production`, which `ecopages start` sets. A view imported anywhere in `app.ts`'s import graph stays a View Reference, as before, and a Page that imports the same file shares its one instance; a module both `app.ts` and a Page reach, such as a barrel, gets the real view. App code's `import.meta` names its emitted file in `dist/server/` in production, as before, and now also during `ecopages build` and `ecopages preview`, which run `app.ts` and the modules it imports from the server graph where they ran from source before: declare a file app code reads next to its module, at build time or at runtime, in `serverFiles`, which the build copies before `app.mjs` runs. The config runs only at build, from its source, so a file it reads next to itself needs no `serverFiles` entry. Under `ecopages dev`, `build` and `preview` the config is the file the CLI resolves (`--config`, `ECOPAGES_CONFIG_FILE` or `eco.config.ts`), and the build evaluates `app.ts` once; a `createApp({ configFile })` that names another file now fails, naming both files, so pass it with `--config`. An inline `createApp({ userConfig })` fails there as well, with a message to move the config into `eco.config.ts`. Under `ecopages build` and `ecopages preview`, an `app.ts` that moves `distDir` or `workDir` away from what the config sets, through `loadEcoPagesConfig({ directories })` or a `createApp({ appConfig })` that builds into other folders, fails with a message to set it in `eco.config.ts`: the build emits the server graph into the config's `distDir` before `app.ts` runs. Programmatic hosts that call `createApp()` outside the CLI keep these options. A running server graph ignores `ECOPAGES_CONFIG_FILE`. A `serverFiles` entry named like a file the build writes into `dist/server/` (`manifest.json`, `package.json`, `app.mjs` and the others) now fails the build. A view whose Integration compiles it itself, such as an `.html` view, can now only be imported from `app.ts` or a module only `app.ts` reaches, where it becomes a View Reference: any other module that imports one, such as a Page, or a barrel both `app.ts` and a Page import, fails the build, naming the importer, the view and the route. `ECOPAGES_UNIFIED_PAGES_GRAPH` is removed: setting it to `0` made `ecopages build` skip `dist/server/server-modules.json`, which `ecopages start` requires; every production build now emits the server graph and its map. The production browser build now checks a CSS Module a Browser Script imports against every Page that loads the script, so one Page's stylesheet no longer stands in for another's: a Page that loads such a script and does not deliver the CSS Module fails the build, where it got the class names without the styles. `ecopages build` and `ecopages preview` now fail when `app.ts` finishes without calling `app.start()`, for example behind a condition that does not hold, instead of exiting without building. In a monorepo, the warning about server output that imports packages from outside the app folder is now one line for the whole server graph, instead of one line per output file. Core keeps one render context per instance, in its own module state instead of on `process`, and one core per process is now guaranteed in every mode: production keeps core external and refuses to bundle a copy, and `ecopages dev` loads it once too.

- [#1346](https://github.com/ecopages/ecopages/pull/1346) [`b2fe5d4`](https://github.com/ecopages/ecopages/commit/b2fe5d4ca1502adb278bd53325349549f3379662) Thanks [@andeeplus](https://github.com/andeeplus)! - Only `eco.page` makes a view, and a script view from a package is a View Reference.

    - A script file the server entry imports becomes a View Reference only when its default export is a literal `eco.page(...)` call in that file, directly or through a `const` it exports as default. A default-exported plain component imports as itself, and so does a file that re-exports another module's default: it evaluates as an ordinary module, and passing an arbitrary exported value to a render API fails, since only a View Reference or a declared Page is a view. A barrel is an ordinary module, but its own import of a view still becomes a View Reference; import a view from the file that declares it. A file that is not a script module (`.html`, `.mdx`) is still a view as a file.
    - A script Filesystem Route must default-export the `eco.page(...)` call it holds: a Page a wrapper function in the file returns, or an `eco.component(...)`, fails with the literal-call message. The identity transform marks the identity of that call with `defaultPage: true` (`ComponentIdentity.defaultPage`), the same reading that classifies a view.
    - A loader given to `app.static` or an error-page helper with a `filePath`, and the loader of a View Reference, must return the Page that file default-exports. A component passed directly and a loader without `filePath` are not checked.
    - An `eco.page` script view a package holds, linked in a workspace or installed in `node_modules`, is a View Reference named by its package key, as a view of the app is, so `ctx.render` and `app.static` build, load and hydrate it the same way in `ecopages dev` and from a build moved to another folder. The identity transform and the JSX setup now apply to an Integration-owned module under `node_modules`, so two installed copies of one such package, one per set of peer versions, fail with "Two installed copies". An `.html` or `.mdx` view of a package fails the build, naming the fixes. `ecopages dev` does not watch `node_modules`: restart it after editing an installed copy.
    - A server build resolves package imports with the request's conditions, or else those of the runtime that runs it: on Node 24 `node`, `node-addons` unless `--no-addons` and `module-sync` unless `--no-experimental-require-module`; on Bun `bun`, `node` and `node-addons` unless `--no-addons`; on both, its `--conditions`. On Node, `NODE_OPTIONS` is read as Node reads it, quotes included, and the command line overrides it, and `module-sync` follows the process's own `require(esm)` setting, `--no-require-module` included; Bun reads `BUN_OPTIONS` and not `NODE_OPTIONS`. With `externalPackages`, whether a declared package import stays external is decided from the file the build itself resolves it to, with the import's own resolve options, its kind and attributes included, so a `require()` and an `import` of the same package are each judged by their own file, afresh in each build. It is compiled with the app only when that file is TypeScript, JSX, a stylesheet (a CSS Module's class map, or the empty module of a side-effect import), an `.html` or `.mdx` file an Integration owns, or a `.js`, `.mjs` or `.cjs` file of an Integration's extension that declares an `eco.page` view, so a registered `.js` extension does not bundle the app's React; any other file, and an import that does not resolve, stays external.
    - The literal call is read whatever comments or spaces separate `eco`, `.` and the factory, and `eco[name](...)` is never one.
    - In `ecopages dev`, an edit that makes a view the server entry imports a plain module restarts the server, and the dev transform serves the modules of an installed package that a registered entrypoint reaches, and no other file of it, so a view of an installed package hydrates. The dev transform judges each file by its real path on every request. A module the server registers itself (a Page, a template, an Integration's runtime script) and every module a served module imports is served wherever its real path lies, a package linked from outside the workspace with `pnpm link` or `file:` included, as Vite serves the modules of its graph. A request for any other path is served only when its real path lies in the workspace root, outside `node_modules`: the nearest folder with `pnpm-workspace.yaml`, `lerna.json` or a `package.json` that declares `workspaces`, or the app root. A link retargeted outside it stops being served unless a graph reaches its new target. A file the server may not read now is never opened: not to hash it for the URL of a module that imports it, not to follow a tsconfig alias to an `index` barrel, which an import resolves by path alone, and not to discover the Components a module imports from it. A link moved to another file, of the same content or not, is compiled again, and a failed compile answers with the last good module only of the file the link names now. Before any of that, the files Vite's default `server.fs.deny` names are never served, whatever their extension: `.env`, `.env.*`, `*.{crt,pem,key,p12,pfx,cer,der}`, `.npmrc`, `.yarnrc.yml` and any file inside a `.git` folder. JSON files under the allowed roots are still served, as Vite serves them.
    - `scanSourceEntryViews` (`@ecopages/core/server-graph`) lists the views the server entry's import graph imports, with their Integration, for a process that does not run the app. `exactPathFilter` and `loaderPathSpelling` (`@ecopages/core/view-reference`) build a filter of exact paths in the spelling a loader uses.
    - `isExemptFromViewReference` takes only `entryPath`, `isIgnoredViewPath` is removed, `findViewOwner` owns a file under `node_modules` too, and `isViewModule`, now exported from `@ecopages/core/server-graph`, answers `true` for an `eco.page` default, or for a file that is not a script module.

    The `ecopages` source launch preload (`types`, `preview --serve-only`) applies the same rule, from a package as from the app, and classifies the resolved file, so a view a package exports without its extension is rewritten too. On a Bun release whose `onLoad` cannot fall through (oven-sh/bun#5303), it intercepts only the views the server graph build's scan of the entry finds, run in a process of its own with the launch's `--conditions`, `--no-addons`, `--tsconfig-override` and `--preserve-symlinks`, its working directory, and its environment without `BUN_OPTIONS`, so a `--watch` there does not keep the scan running, and the entry as its main module (`process.argv[1]` and `Bun.main`) followed by the entry's arguments, so a CommonJS module or a file another plugin loads keeps its loader; that scan adds about 170 ms to a Bun launch of the kitchen-sink app. On a Bun whose `onLoad` falls through, it scans nothing and leaves plain files to the next loader.

- [#1379](https://github.com/ecopages/ecopages/pull/1379) [`54005e4`](https://github.com/ecopages/ecopages/commit/54005e4d1663513b655caebb28495627951dbbe8) Thanks [@andeeplus](https://github.com/andeeplus)! - The config now runs at build time only. `ecopages build` no longer emits `dist/server/eco.config.mjs`: it writes `dist/server/eco.serve.mjs`, the serve config, which records the config fields a server reads (`baseUrl`, the directories, `maxRequestBodySize`, `trustProxy`, `allowedHosts`, `csrf`, `headers`, `defaultMetadata`, `cache`) and each Integration's serve module with its options, as data. `ecopages start` and `node dist/server/app.mjs` load that file and never import `eco.config.ts`, so a start sets up no Processor and loads none of the build tooling the config imports. `loadEcoPagesConfig()` in `app.ts` returns that serve config at start, with serving Integrations and no Processor or loader. `ECOPAGES_BASE_URL` still overrides the recorded `baseUrl` at start; other per-deploy values are read from the environment in `app.ts`. A `dist/` built by an earlier version fails to start with a message to run `ecopages build` again.

    Before:

    ```text
    dist/server/
      app.mjs
      eco.config.mjs   # the config, run again by every start
      manifest.json
    ```

    After:

    ```text
    dist/server/
      app.mjs
      eco.serve.mjs    # serve fields and Integration serve options, recorded at build
      manifest.json
    ```

    The config is build-time code, so a value it computes when it runs is fixed at build:

    ```ts
    // eco.config.ts
    export default defineConfig({ baseUrl: process.env.SITE_URL });
    // Before: `ecopages start` ran the config again, so SITE_URL was read at start.
    // After: SITE_URL is read by `ecopages build`; set ECOPAGES_BASE_URL at start to serve another origin.
    ```

    The serve options an Integration records must be JSON. A function, a class instance, a symbol or a cycle in them fails the build, naming the Integration and the option's key path, such as `Integration "react" declares serve options that are not JSON: options.router.onNavigate is a function`.

    The build guard now also covers Ecopages build entries. When app code, such as an upload Endpoint, imports an Ecopages package entry whose code reaches build tooling, such as the main entry of `@ecopages/image-processor`, the build fails, naming the entry and the chain to the build-only package. Import the value from a runtime export of the package, or use the package it wraps, such as `sharp`, directly. A package app code imports itself is still allowed.

    The content collection scanner reads frontmatter with a YAML parser and no longer loads `vfile`, so a Dynamic Page that scans a collection at request time loads no build tooling.

- [#1362](https://github.com/ecopages/ecopages/pull/1362) [`a462589`](https://github.com/ecopages/ecopages/commit/a462589c3d860218d98124731c262b1783f087b0) Thanks [@andeeplus](https://github.com/andeeplus)! - `dist/` alone is the deploy. `ecopages build` copies every package the server imports, core and the Integrations included, into `dist/server/node_modules/`, so a copy of `dist/` runs with `node dist/server/app.mjs` or `bun --no-install dist/server/app.mjs`, with no `node_modules`, source or install beside it. Packages with native addons are copied for the platform that built them; `dist/server/manifest.json` records it, and the server and `ecopages start` fail at once on another platform, naming the package. `build.standalone: { include }` copies packages no import names literally, such as one generated into `node_modules` at install, and `build.standalone: false` keeps the server loading packages from the app's `node_modules`. A package copied from a source folder rather than an install, such as a workspace package or a `link:` dependency, leaves its dotfiles and dot-folders behind, so its `.env` or `.git` never reaches `dist/`. Type declarations and source maps of the copied packages stay behind too, and a package brings the peers it declares only when its code loads modules by a computed name, such as with `createRequire`, and does not already import them, so a `typescript` peer kept for types copies no compiler.

    A plain `node dist/server/app.mjs` is a production run from its first module: the server entry sets `NODE_ENV` to `production` when the environment leaves it unset, before any module of the app runs, so a package that picks its build as it is imported, such as React, loads its production build. `ecopages start` on Bun runs `bun run --no-install`, so a package missing from `dist/` fails instead of being installed from the registry. The React Integration loads React from the server graph's folder.

    `@ecopages/file-system` adds `fileSystem.cloneFile()`, which copies a file as a clone where the file system supports it.

    Breaking, acceptable before 1.0: a deploy that copied `node_modules` beside `dist/` still runs, but no longer needs it; remove it, or set `build.standalone: false`. The server loads no `.env` file itself: `ecopages start` still loads them, and a direct run takes them from the runtime, as `node --env-file=.env dist/server/app.mjs`.

- [#1378](https://github.com/ecopages/ecopages/pull/1378) [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` runs the serve config the build recorded. It fails before launching when given `--config`, pointing at `ecopages build`, and ignores `ECOPAGES_CONFIG_FILE`. The app loads `dist/server/eco.serve.mjs` next to its server graph, so a variable left in a deploy environment can no longer point a start at another file, and a start no longer fails because the variable names a source config the deploy does not ship. `dev`, `build` and `preview` still take `--config` and `ECOPAGES_CONFIG_FILE`.

    Before:

    ```sh
    ECOPAGES_CONFIG_FILE=site.config.ts ecopages build
    ECOPAGES_CONFIG_FILE=site.config.ts ecopages start
    ```

    After:

    ```sh
    ECOPAGES_CONFIG_FILE=site.config.ts ecopages build
    ecopages start
    ```

### Patch Changes

- [#1337](https://github.com/ecopages/ecopages/pull/1337) [`4612274`](https://github.com/ecopages/ecopages/commit/461227414a493d821556dd62b207b1be0411850f) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages init` downloads an official template at the commit named by a canary version (`0.11.0-canary-<datetime>-<sha>`) instead of a `v<version>` tag, which a canary never has.

- [#1317](https://github.com/ecopages/ecopages/pull/1317) [`2e2d3bb`](https://github.com/ecopages/ecopages/commit/2e2d3bb2977ccc8321cd4ae70d767641b43d1621) Thanks [@andeeplus](https://github.com/andeeplus)! - Check the origin of unsafe requests on every route before validation, middleware or body reads, as Astro and SvelteKit do. A request is refused with HTTP 403 unless `Sec-Fetch-Site` is `same-origin` or `none`, or, without that header, `Origin` equals the request origin. A handler that serves clients without those headers (MCP, webhooks, token APIs) sets `crossSite: 'allow-non-browser'`, or `crossSite: false` to skip the check. The app sets `csrf: { trustedOrigins }` for exact extra origins and `csrf: false` to turn the check off, which is unsafe for routes that rely on browser credentials. It relies on the new `allowedHosts` check for a trustworthy `request.url`.

- [#1332](https://github.com/ecopages/ecopages/pull/1332) [`eb0e1a2`](https://github.com/ecopages/ecopages/commit/eb0e1a239e00392f79f830c4bd877fe460126e0c) Thanks [@andeeplus](https://github.com/andeeplus)! - A first `ecopages dev` start that fails now waits for a fix instead of exiting. While the dev server is down, after its first start or a restart, the CLI serves the error and the server's stderr on the dev port, to the hosts the dev server answers; the next change in the project starts the server again on the same port, and the error page reloads itself once it answers.

- [#1271](https://github.com/ecopages/ecopages/pull/1271) [`d521893`](https://github.com/ecopages/ecopages/commit/d521893d769d37a6baf301c063acf2583f297509) Thanks [@andeeplus](https://github.com/andeeplus)! - Add the `eco-commerce` template (`ecopages init <dir> --template eco-commerce`): a self-hosted storefront on Ecopages JSX, Radiant and Radiant UI that owns its catalog and database. It has dense listing pages with filters, sort and pagination, product options carried into the cart, a server-side cart with a drawer, and WebMCP tools for browser agents, and every page works without JavaScript. Data goes through a `CommerceBackend` interface whose default adapter runs Drizzle on libSQL, a local file or Turso.

- [#1272](https://github.com/ecopages/ecopages/pull/1272) [`52cd01f`](https://github.com/ecopages/ecopages/commit/52cd01fa259ab02045e8bd2fef8254e6fd6ac5da) Thanks [@andeeplus](https://github.com/andeeplus)! - Add the `ecoshop` template (`ecopages init <dir> --template ecoshop`), a Shopify storefront on Ecopages JSX, Radiant and Radiant UI. It reads the catalog and cart from the Storefront API, or from a bundled demo catalog when no Shopify credentials are set, and its cart works without JavaScript. A verified Shopify webhook revalidates catalog pages by cache tag. Agents get the storefront tools Shopify defines (`search_catalog`, `get_product`, `create_cart`, `update_cart`, `proceed_to_checkout`, `ask_business` and more) through WebMCP in the shopper's browser and through an MCP server at `/mcp`, plus `/llms.txt`, Markdown product views and schema.org Product JSON-LD. Connected to a Shopify store, it also forwards the store's UCP profile and endpoint.

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`f7fcbdb`](https://github.com/ecopages/ecopages/commit/f7fcbdb78c312afecbf69a35caff2c06a57f75b3) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages init` scaffolds theme scripts without `defer`, so the theme applies before first paint. The docs-starter template serves its Markdown twins, `llms.txt` and `skill.txt` from route files in place of the removed generate script, and every template carries the re-synced skill packs.

    Migrating a docs-starter project made with 0.10 to the route files: delete `src/public/llms.txt` and `src/public/docs-llm/`, which the removed `generate:llms` script wrote and `.gitignore` hid, and in `package.json` remove the `generate:llms` script and the `pnpm run generate:llms &&` step from the `dev`, `build` and `start` scripts, which otherwise stop at the missing script before Ecopages runs. The `scripts/generate-llm-docs.ts` file can go too. A public file at a path a route file serves stops `ecopages dev` and `ecopages build` with an error naming both files. The Markdown twins move from `/docs-llm/<section>/<slug>.md` to `/docs/<section>/<slug>.md`, on ecopages.app too, so links to the old paths, such as those in the skill packs `ecopages init` copied in 0.10, now return 404; copy the skill packs from a new template to update them.

- Updated dependencies [[`9650c6f`](https://github.com/ecopages/ecopages/commit/9650c6f305ec0ecfd81da0a0c94c9e976c0282ef), [`59d1b34`](https://github.com/ecopages/ecopages/commit/59d1b34b547c05084037cd630e4c71b3a8355198), [`814ff91`](https://github.com/ecopages/ecopages/commit/814ff91c028e6f63352525bfab81b31f294455d6), [`83e3c60`](https://github.com/ecopages/ecopages/commit/83e3c608dd23a2ee995e7c7f6f014004dfbddaa3), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`ed87519`](https://github.com/ecopages/ecopages/commit/ed87519a54333fa7f2b0b0ab570eb7a5df37e2e2), [`b0f4473`](https://github.com/ecopages/ecopages/commit/b0f4473d98cfb958f749efb25bbe9fd0c7c968a9), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`7dafb6c`](https://github.com/ecopages/ecopages/commit/7dafb6c77060de4895de5b034b134ecd244e92bd), [`3f6a255`](https://github.com/ecopages/ecopages/commit/3f6a2557405255c91266d135edfb7fb0b0e5b6ea), [`9ce1c90`](https://github.com/ecopages/ecopages/commit/9ce1c9046789f6a16abdbac7704d670c6ab42f27), [`4a3b84a`](https://github.com/ecopages/ecopages/commit/4a3b84aa5bfcfd0add4e79d4159677b777c531b3), [`2e2d3bb`](https://github.com/ecopages/ecopages/commit/2e2d3bb2977ccc8321cd4ae70d767641b43d1621), [`9499bb1`](https://github.com/ecopages/ecopages/commit/9499bb194fe20289148e0bbea4f79ab85c04b5d5), [`566f2ac`](https://github.com/ecopages/ecopages/commit/566f2ac0d7ad74ccd4c0c2075e3b32d6dbe3e831), [`2dcb357`](https://github.com/ecopages/ecopages/commit/2dcb357a391f3a8c4f55d9e9b2f684eaa1da227f), [`2a95d66`](https://github.com/ecopages/ecopages/commit/2a95d6638844fe46d7d4a689a33c742816f7456e), [`3615038`](https://github.com/ecopages/ecopages/commit/3615038d1ade8c22c638aa4ce7edeb6005c26695), [`9899529`](https://github.com/ecopages/ecopages/commit/9899529a9b17431b9df67bd3ee5b5ad1392285f5), [`ef06237`](https://github.com/ecopages/ecopages/commit/ef06237b8b69a1c2b3ec2d4a86e47a03ead4e36f), [`0ae770a`](https://github.com/ecopages/ecopages/commit/0ae770a14c89d95d756e53ad86851ab8ed8d06e4), [`5002fae`](https://github.com/ecopages/ecopages/commit/5002fae27d2584f3c77b0271b81f4997f751999b), [`e154ed2`](https://github.com/ecopages/ecopages/commit/e154ed2bc543c630c1e477ceb7ffc7942f391bfc), [`e984a32`](https://github.com/ecopages/ecopages/commit/e984a32e1479a0308e7dfa2d8a2471b7185ac429), [`2c69f79`](https://github.com/ecopages/ecopages/commit/2c69f799535e66d4b015824bcbb0b0e5fa14ce6e), [`80d9e0a`](https://github.com/ecopages/ecopages/commit/80d9e0a347945c1a44cc9a2e88bd2ba062886897), [`3e6ca3f`](https://github.com/ecopages/ecopages/commit/3e6ca3fbc9477f3f10641e1f9fb73e6b42e78b32), [`40c95fa`](https://github.com/ecopages/ecopages/commit/40c95fab7744f0c0a221d577fc80851eb94c230a), [`41a55c6`](https://github.com/ecopages/ecopages/commit/41a55c6ba20f91dd742c54d56d43c9770bc2f331), [`2582fa7`](https://github.com/ecopages/ecopages/commit/2582fa76ba87100a1e1832a0907adca6003f1fc4), [`4784c6e`](https://github.com/ecopages/ecopages/commit/4784c6ef11cbef8b9ced58d6dc891703c7c401e7), [`22f1df3`](https://github.com/ecopages/ecopages/commit/22f1df3dc22ad67c33a972322e8ed7ab764792bc), [`6d784ce`](https://github.com/ecopages/ecopages/commit/6d784ce8a1ca636ac5f1822350346557beeb91ed), [`fc91f47`](https://github.com/ecopages/ecopages/commit/fc91f478d53f2851858937651d41abb0b89859a0), [`1cef2ec`](https://github.com/ecopages/ecopages/commit/1cef2ec951ce6009735d47f9a549aa722e733691), [`2a2128a`](https://github.com/ecopages/ecopages/commit/2a2128a5aefbe2fb040efba9e6936e5f30293260), [`9dc8f48`](https://github.com/ecopages/ecopages/commit/9dc8f48f58d943a5de06b6e3574b2e11942a339e), [`01c861f`](https://github.com/ecopages/ecopages/commit/01c861f501b90e0e942a633d059ad9730aac1209), [`b2fe5d4`](https://github.com/ecopages/ecopages/commit/b2fe5d4ca1502adb278bd53325349549f3379662), [`a1cc4ad`](https://github.com/ecopages/ecopages/commit/a1cc4ad3a879a023a1de855a3a402cabc62a163f), [`753dc13`](https://github.com/ecopages/ecopages/commit/753dc130ccfdb3ae8fe837f97e7e6fb11f9e83cc), [`3e6ca3f`](https://github.com/ecopages/ecopages/commit/3e6ca3fbc9477f3f10641e1f9fb73e6b42e78b32), [`330eb4a`](https://github.com/ecopages/ecopages/commit/330eb4ab43095c76598796e190bb1407a2f44d03), [`c32a2ee`](https://github.com/ecopages/ecopages/commit/c32a2ee7cde6d77f596cf1509f4349c0a8e2c4fb), [`a97f2a3`](https://github.com/ecopages/ecopages/commit/a97f2a322bb7fcb6ef118c62829d60df2170c9a4), [`5ca2ced`](https://github.com/ecopages/ecopages/commit/5ca2cedbfe1b0494bb5fd90ff0012f6e4d01d493), [`b1b21f7`](https://github.com/ecopages/ecopages/commit/b1b21f772c680d38d45107b45248a32a5ca10677), [`d303338`](https://github.com/ecopages/ecopages/commit/d30333816105a818eb16a09e1b5fff50e9d59cce), [`f3edc5a`](https://github.com/ecopages/ecopages/commit/f3edc5ac45cdeeab1c52666b1274f31d0c12fe40), [`f35b13d`](https://github.com/ecopages/ecopages/commit/f35b13d45ff6c79fac977f1b349f33fe13cbb028), [`22118c5`](https://github.com/ecopages/ecopages/commit/22118c52da5542964f464aef4eb4e0fb830d1a11), [`7fecff2`](https://github.com/ecopages/ecopages/commit/7fecff2d9f7c047aa4f06e481ae71f4ff171d876), [`aec86af`](https://github.com/ecopages/ecopages/commit/aec86afaca1c4192a0d88d7aafdb62b2b62530e4), [`31d6f47`](https://github.com/ecopages/ecopages/commit/31d6f47053c202408ecad5b9bd3d20a60aac6190), [`08e574f`](https://github.com/ecopages/ecopages/commit/08e574f4b9ffc81161d5f350e5b9719f16acb91c), [`0f9e454`](https://github.com/ecopages/ecopages/commit/0f9e45422f3165a01edf41aca453c1a3001cf2d8), [`ab59aa1`](https://github.com/ecopages/ecopages/commit/ab59aa12d247994e77b0428c3f26ee2f648acbf2), [`54005e4`](https://github.com/ecopages/ecopages/commit/54005e4d1663513b655caebb28495627951dbbe8), [`02caa4a`](https://github.com/ecopages/ecopages/commit/02caa4a95aa0e3bd75316fef5b82608473e3785c), [`b0666ec`](https://github.com/ecopages/ecopages/commit/b0666ec4a8de482285f0215d216b7bf5da325879), [`98d6240`](https://github.com/ecopages/ecopages/commit/98d62402edacbcd2d06d16f0343d0f5eeda7902a), [`9b56de7`](https://github.com/ecopages/ecopages/commit/9b56de7cbf4c16aa5d07d3fe8086d750cdd995b6), [`aef80cf`](https://github.com/ecopages/ecopages/commit/aef80cf6b403c026dbb7f4b4bd271a0cb9211669), [`ab4ca9e`](https://github.com/ecopages/ecopages/commit/ab4ca9e3448742f8f4bc1ed24036be7e705eaaa0), [`a462589`](https://github.com/ecopages/ecopages/commit/a462589c3d860218d98124731c262b1783f087b0), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`aea7e28`](https://github.com/ecopages/ecopages/commit/aea7e280a68961b7429a4980680e08d1e60b4045), [`76cc3f1`](https://github.com/ecopages/ecopages/commit/76cc3f15b7e3afab9f59bb17d24d997be4f1bebf), [`777e67c`](https://github.com/ecopages/ecopages/commit/777e67cc8b13efa1541f65649fd7c5105e4ee815), [`59c038d`](https://github.com/ecopages/ecopages/commit/59c038dbc462210f062ed50da96692957a9df344), [`03e8335`](https://github.com/ecopages/ecopages/commit/03e83353d3908eb2c03b4daa0f7ec9c23bfab6d5)]:
    - @ecopages/core@0.11.0
    - @ecopages/file-system@0.11.0

## 0.10.3

### Patch Changes

- Updated dependencies [[`8ca08ea`](https://github.com/ecopages/ecopages/commit/8ca08ea8648fcc067ee818e10d735b1018bb390c)]:
    - @ecopages/core@0.10.3
    - @ecopages/file-system@0.10.3

## 0.10.2

### Patch Changes

- Updated dependencies [[`a4c2a5a`](https://github.com/ecopages/ecopages/commit/a4c2a5a8de2f9e82fdde5b62ade3717abaee2362)]:
    - @ecopages/core@0.10.2
    - @ecopages/file-system@0.10.2

## 0.10.1

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.10.1
    - @ecopages/file-system@0.10.1

## 0.10.0

### Patch Changes

- [#1236](https://github.com/ecopages/ecopages/pull/1236) [`fe86339`](https://github.com/ecopages/ecopages/commit/fe863398a50ab6ca999d00dde2b729fd2fb2ea45) Thanks [@andeeplus](https://github.com/andeeplus)! - The `docs-starter` template highlights code at build time with `@pierre/highlights` instead of Shiki. A new project no longer installs `rehype-pretty-code`, `@rehype-pretty/transformers` or `shiki`. Fenced code gets an icon copy button with a copied and error state, an optional line-number gutter (`showLineNumbers` after the language), and highlighting for fences inside MDX components. The highlighter is WebAssembly that runs in Node while the docs build, so it needs a Node with WebAssembly and `node_modules` installed wherever the built server runs.
- Updated dependencies [[`bfdcc19`](https://github.com/ecopages/ecopages/commit/bfdcc19a2bf016dacc07a9115a52acd6dd1db454), [`99047f0`](https://github.com/ecopages/ecopages/commit/99047f0421f426db290b717c4ffec4658948ccd8), [`374c6d7`](https://github.com/ecopages/ecopages/commit/374c6d7883e51c794bb1ea22fe69fb2634e48a96), [`be912d4`](https://github.com/ecopages/ecopages/commit/be912d46e41f3b4544e72e60ce67468988b40368), [`10ee483`](https://github.com/ecopages/ecopages/commit/10ee4831bf55fc3b2c91c805ded41a76b5c9de68)]:
    - @ecopages/core@0.10.0
    - @ecopages/file-system@0.10.0

## 0.9.0

### Patch Changes

- [#1214](https://github.com/ecopages/ecopages/pull/1214) [`fb32d97`](https://github.com/ecopages/ecopages/commit/fb32d97ff2be69bee94fa06ada9e42d8b5e6f553) Thanks [@andeeplus](https://github.com/andeeplus)! - Start `ecopages` commands faster. The CLI reads what it needs to plan the launch from a new `@ecopages/core/cli` entry instead of the `build` and `config` entries, so it no longer loads the bundler before it starts the app.
- Updated dependencies [[`fb32d97`](https://github.com/ecopages/ecopages/commit/fb32d97ff2be69bee94fa06ada9e42d8b5e6f553), [`71c7dc6`](https://github.com/ecopages/ecopages/commit/71c7dc6939f3c2e21d90f9e63727a4802f115026), [`57371af`](https://github.com/ecopages/ecopages/commit/57371af9e22874988af90faa066d9bf779586e9d), [`62b92c8`](https://github.com/ecopages/ecopages/commit/62b92c827af1a97c4c9fad2ad990fd2b07128430), [`a73a4a7`](https://github.com/ecopages/ecopages/commit/a73a4a7d53ee83fa35229bf83cb976ee4227ab69), [`be4c717`](https://github.com/ecopages/ecopages/commit/be4c7175d57740d4d9747d9756805c928af37e33), [`3163124`](https://github.com/ecopages/ecopages/commit/3163124422c410cce2815374cdf70e44137d9f53), [`3eae52c`](https://github.com/ecopages/ecopages/commit/3eae52ce2220641d3fc1766c0e7ea6ba46aee483), [`85641c0`](https://github.com/ecopages/ecopages/commit/85641c049ff104026fff6bbbe3b7148b1802f88b), [`38f33f8`](https://github.com/ecopages/ecopages/commit/38f33f8bfa1aef3a80a3dec765eb47e53dd90e9e), [`a5dbfb8`](https://github.com/ecopages/ecopages/commit/a5dbfb8f66cfc69421284d78999e36db74a4c82e), [`1f026d9`](https://github.com/ecopages/ecopages/commit/1f026d9b58d4186f558bceae4e799802a460fd51), [`3add6c6`](https://github.com/ecopages/ecopages/commit/3add6c62678d8234ee1ca00542e93ce7630a236c), [`d4cf50d`](https://github.com/ecopages/ecopages/commit/d4cf50dd72245369834793313aefea9ae1b3a9b4)]:
    - @ecopages/core@0.9.0
    - @ecopages/file-system@0.9.0

## 0.8.0

### Minor Changes

- [#1179](https://github.com/ecopages/ecopages/pull/1179) [`a4cc078`](https://github.com/ecopages/ecopages/commit/a4cc078230e2f90fcf96ee105492f59305c09881) Thanks [@andeeplus](https://github.com/andeeplus)! - Add the `electrobun` template (`ecopages init <dir> --template electrobun`), a desktop starter that needs Bun and pnpm, with Ecopages Filesystem Routes, a Radiant UI workspace, Better Auth sign-in, Effect workflows, and Drizzle on SQLite.

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.8.0
    - @ecopages/file-system@0.8.0

## 0.7.1

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.7.1
    - @ecopages/file-system@0.7.1

## 0.7.0

### Minor Changes

- [#1139](https://github.com/ecopages/ecopages/pull/1139) [`ea9ac0f`](https://github.com/ecopages/ecopages/commit/ea9ac0f3ebfe6f0a99d39e34989e5b3a4b6632cf) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages init` has a new official template, `jsx-css-modules`: the JSX app styled with plain CSS Modules on `@ecopages/lightningcss-processor`, without Tailwind. Pick it with `--template jsx-css-modules`.

- [#1137](https://github.com/ecopages/ecopages/pull/1137) [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c) Thanks [@andeeplus](https://github.com/andeeplus)! - Require Node.js `^24.22.0 || >=26.0.0`, declared in `engines.node`. Node 24 releases before 24.22 and Node 25 are no longer supported, because older Node 24 releases report file deletions unreliably in the Linux recursive watcher. The `ecopages` command now stops with a clear error on an unsupported Node.js. Upgrade Node.js before updating.

- [#1143](https://github.com/ecopages/ecopages/pull/1143) [`1591198`](https://github.com/ecopages/ecopages/commit/159119880728722a506416acf1e855eeec8378e4) Thanks [@andeeplus](https://github.com/andeeplus)! - The official templates now style with `@ecopages/lightningcss-processor` and its Tailwind v4 preset instead of PostCSS: `jsx`, `react`, `react-shadcn`, `html`, `lit-jsx`, `radiant`, `blog-jsx`, `blog-react`, `docs-starter`, `react-better-auth` and `llm-wiki`. The generated class set is the same. `jsx-lightningcss` is removed because `jsx` is now that template; use `--template jsx`. Two new templates keep PostCSS for apps that need PostCSS plugins or Tailwind v3: `jsx-postcss` and `react-postcss`.

### Patch Changes

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`604d6b6`](https://github.com/ecopages/ecopages/commit/604d6b6117e0225edf583c8575d9022fb0247350) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages preview --serve-only` is accepted by the published CLI again. The `--keep-going` and `--serve-only` entry flags are now declared once in `@ecopages/core` and read by both the CLI wrapper and the app entry parser, so a new flag cannot be rejected by one and accepted by the other.

- [#1043](https://github.com/ecopages/ecopages/pull/1043) [`f887c63`](https://github.com/ecopages/ecopages/commit/f887c6394398d7580190ace4218661ba6bbd7022) Thanks [@andeeplus](https://github.com/andeeplus)! - A file of plain components that the server entry imports, directly or through a re-export, keeps its exports. Only a file with a default export becomes a view reference.

    Under Bun, a view imported through a tsconfig alias becomes a view reference to the right file, as it does under Node and in the build.

- [#1071](https://github.com/ecopages/ecopages/pull/1071) [`a763a03`](https://github.com/ecopages/ecopages/commit/a763a036b9dc7831cc5eb26b60080f7781d417b2) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `@ecopages/file-system/path`, path operations that always return forward slashes, with converters from native paths and `file:` URLs. `fileSystem.realpath`, `glob`, `readdir`, `readlink`, `mkdtemp` and watcher events now return paths in that form on Windows.

    Ecopages now holds every path in that form, so on Windows paths no longer leak backslashes into URLs, cache keys and generated imports, and a separator difference no longer breaks a path comparison. On Windows, resolved config paths (`rootDir` and `absolutePaths.*`) and the paths build plugins receive in `onResolve`, `onLoad` and `transform` are now forward-slash paths such as `D:/app/src/page.tsx`. A server build with `preserveModules` also names a module on another drive than its root instead of failing.

- [#1150](https://github.com/ecopages/ecopages/pull/1150) [`be9e5b0`](https://github.com/ecopages/ecopages/commit/be9e5b0dc75f42306d401e9df732b316fea11496) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix the starter templates: counters serialize `count` with `attr:count`, canonical links use a shared site-origin helper that also feeds `baseUrl`, and the app root comes from `process.cwd()` so `ecopages start` keeps Tailwind request-time stylesheets non-empty.
- Updated dependencies [[`0711bb7`](https://github.com/ecopages/ecopages/commit/0711bb77bdc1c7af2df3ce363e1a5083f1c30565), [`abb8396`](https://github.com/ecopages/ecopages/commit/abb8396523f41fc62969e0f3f0cce0880f2dc88a), [`171663f`](https://github.com/ecopages/ecopages/commit/171663fca1b0e171478d0677b0ec71f7e3d53000), [`604d6b6`](https://github.com/ecopages/ecopages/commit/604d6b6117e0225edf583c8575d9022fb0247350), [`80fd65e`](https://github.com/ecopages/ecopages/commit/80fd65ee261384646ee59b7686df52cd74ba8992), [`4773d85`](https://github.com/ecopages/ecopages/commit/4773d8583d2ef74f795ddf2c7f045be339c90b2d), [`ecaf79f`](https://github.com/ecopages/ecopages/commit/ecaf79f2f0bf6dd9892e517d244c0afff8127ff6), [`9957081`](https://github.com/ecopages/ecopages/commit/9957081efba5a8fb98abedc2e31d2fc990b7809b), [`014087b`](https://github.com/ecopages/ecopages/commit/014087bb4149841fbdde98d0e0751aef2680040b), [`57c8af2`](https://github.com/ecopages/ecopages/commit/57c8af26ec775fa886c8bc3553a7741ce27d4d98), [`423a59b`](https://github.com/ecopages/ecopages/commit/423a59bbb66dc8c5aba5f33acdc62430d88df189), [`5afc28d`](https://github.com/ecopages/ecopages/commit/5afc28df3bb7f45f15950e53daf0f969229b0ab4), [`f26326d`](https://github.com/ecopages/ecopages/commit/f26326dbd1aaa44fbde18047ea321caf9921330e), [`66fde2f`](https://github.com/ecopages/ecopages/commit/66fde2fde0e6893e07cdc408f4e3e96f4a5fbd7a), [`43c3a42`](https://github.com/ecopages/ecopages/commit/43c3a42dad0f1d6899f4e87fc54f3cd6694a6cc7), [`f5ec852`](https://github.com/ecopages/ecopages/commit/f5ec852827eaaa8fca00c74b35192822ce1af145), [`90cb9ea`](https://github.com/ecopages/ecopages/commit/90cb9eaa22f847c5860748b0654f1b1b05530731), [`5e56009`](https://github.com/ecopages/ecopages/commit/5e56009967d6e84b57f03856da45b3feff1e85ad), [`b76f196`](https://github.com/ecopages/ecopages/commit/b76f196a37e8a04c656cd56b31e1c7a4c5aa970a), [`883a20c`](https://github.com/ecopages/ecopages/commit/883a20cd8320e5e23c35b46320f02d990e2ecc70), [`f3fdb55`](https://github.com/ecopages/ecopages/commit/f3fdb55f7b061b3624aa66778e7b2d2042faab65), [`f887c63`](https://github.com/ecopages/ecopages/commit/f887c6394398d7580190ace4218661ba6bbd7022), [`58f59ab`](https://github.com/ecopages/ecopages/commit/58f59ab2b4caa8388439aba2a433ca7a80f50d10), [`af37fe8`](https://github.com/ecopages/ecopages/commit/af37fe8bc0faf3d632ef328b13c8b376a22105b8), [`bdd5c06`](https://github.com/ecopages/ecopages/commit/bdd5c06d404a8d58e5776508a8d7c6b3511443f1), [`b76f196`](https://github.com/ecopages/ecopages/commit/b76f196a37e8a04c656cd56b31e1c7a4c5aa970a), [`efa15e8`](https://github.com/ecopages/ecopages/commit/efa15e8f5aab9479c7aa86dd3118b4b6ee43eb8b), [`f74dd62`](https://github.com/ecopages/ecopages/commit/f74dd62fb0a714ddf398b9683e4113b6466e3e9d), [`a0c9373`](https://github.com/ecopages/ecopages/commit/a0c9373acab41b6c75a245e4530e5fb21708b449), [`834edb8`](https://github.com/ecopages/ecopages/commit/834edb8ec025c10f08eada32ccbae6ffa80f6449), [`cf135b1`](https://github.com/ecopages/ecopages/commit/cf135b1a02e5bc61b4e297a84d7435fd3304396c), [`2608e0a`](https://github.com/ecopages/ecopages/commit/2608e0ad83cb684711579703983306da779cf6cb), [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`719419c`](https://github.com/ecopages/ecopages/commit/719419c1229af6ace2f8d747c25fa5be57d5c9c9), [`a763a03`](https://github.com/ecopages/ecopages/commit/a763a036b9dc7831cc5eb26b60080f7781d417b2), [`e0e8cb6`](https://github.com/ecopages/ecopages/commit/e0e8cb646a282055bad038c2fed98ede3f0d478c), [`121be12`](https://github.com/ecopages/ecopages/commit/121be12940d6c3e68c602178b6f4e4a9c1756ba9), [`f14c921`](https://github.com/ecopages/ecopages/commit/f14c9213b440f535e0261810440911921671bb35), [`0a0e9cd`](https://github.com/ecopages/ecopages/commit/0a0e9cdeff94077bf63d20678db3dd54c195b221), [`3573a51`](https://github.com/ecopages/ecopages/commit/3573a51150f36202228b6982bc0506f2b0168858), [`631d8de`](https://github.com/ecopages/ecopages/commit/631d8de32a3f46ea4d36a87c1015295895c53baf), [`b8d7d41`](https://github.com/ecopages/ecopages/commit/b8d7d418befab0cba03dffc34cb4f2b815bc0803), [`f6deeef`](https://github.com/ecopages/ecopages/commit/f6deeef6871846009748ad85e5ed95fc0f71890a), [`823234c`](https://github.com/ecopages/ecopages/commit/823234cf54364d857b6844a12ac74ad15c08d368), [`98115a8`](https://github.com/ecopages/ecopages/commit/98115a8c7cabd1c494f27c712a9a11de23a9cd7e), [`3ca010e`](https://github.com/ecopages/ecopages/commit/3ca010e0e853dbf620003c74d3f539d37389f4cd), [`3e17c88`](https://github.com/ecopages/ecopages/commit/3e17c88cea628005d1db0e69f5d3545db983962e), [`a918f0c`](https://github.com/ecopages/ecopages/commit/a918f0c46eebb59d80e3e8eea4c7d684edd64770), [`c9cd54a`](https://github.com/ecopages/ecopages/commit/c9cd54ab0554239ea55dea3395c263067fa2f5f5), [`a91d95f`](https://github.com/ecopages/ecopages/commit/a91d95f0a4d058a3da443f4044d3bd7542a7c242), [`4499261`](https://github.com/ecopages/ecopages/commit/449926197fa2bc41e7e4b180c5c4a491d89a7cea), [`a13ca81`](https://github.com/ecopages/ecopages/commit/a13ca81cfa488ab9fe65830ccc2329cbb6a0c8a9), [`57f6c2a`](https://github.com/ecopages/ecopages/commit/57f6c2a262ab0b1b01d41f9e557ea0581d09f4cf), [`c605ac6`](https://github.com/ecopages/ecopages/commit/c605ac69ac0c5159472c375289854800037462aa), [`bbb8bdd`](https://github.com/ecopages/ecopages/commit/bbb8bdd3a740df1fe4fd3af6331ecf482f6f5ab6), [`a8cb035`](https://github.com/ecopages/ecopages/commit/a8cb0355a62aa5d7e46bcaaef4d33055355ef1d6), [`c093be3`](https://github.com/ecopages/ecopages/commit/c093be3141227ffb65566e7092c264b5b54b00b6), [`a80bb61`](https://github.com/ecopages/ecopages/commit/a80bb61aabae07909a96fc67e42cb3c81ae18549), [`378442a`](https://github.com/ecopages/ecopages/commit/378442a0666b6a8a5a587f7791706a10ea4c0e35), [`c904fb2`](https://github.com/ecopages/ecopages/commit/c904fb207ffcd8cb14c6127264cb5fb7ebc48979), [`2f09819`](https://github.com/ecopages/ecopages/commit/2f098197dc4cdc5e20ba92c97130630c200280f3), [`a1306ca`](https://github.com/ecopages/ecopages/commit/a1306cab979d7974d04722877b6406af30cb1cc9), [`59b51d2`](https://github.com/ecopages/ecopages/commit/59b51d269019d8ee7db74686ace6fab11b0d373f), [`eea38b2`](https://github.com/ecopages/ecopages/commit/eea38b2b330dd937d96e16cb4078d8da3b64dc26), [`b5d5a82`](https://github.com/ecopages/ecopages/commit/b5d5a8225577ceda27bd78befac6421e7d89ac45), [`8cda72b`](https://github.com/ecopages/ecopages/commit/8cda72bb22410679b850924eccd7230d9b1fcfda), [`507dca2`](https://github.com/ecopages/ecopages/commit/507dca219ea88f97bb864b0bf4c50db2c9b0456a), [`c060354`](https://github.com/ecopages/ecopages/commit/c060354edb128cd9c76959f61f7259715a21e4ee), [`71b8166`](https://github.com/ecopages/ecopages/commit/71b81664c98516027522afe5285697b3eaccc966), [`a038b9b`](https://github.com/ecopages/ecopages/commit/a038b9b3845fc1b7644fe5c3b468cf7b162b68b9)]:
    - @ecopages/core@0.7.0
    - @ecopages/file-system@0.7.0

## 0.6.1

### Patch Changes

- Updated dependencies [[`e5c1162`](https://github.com/ecopages/ecopages/commit/e5c1162e3dd59d624d8ef72d9f4152e0b664c2e0), [`c3ba059`](https://github.com/ecopages/ecopages/commit/c3ba0598653139c9cde15bcb6164847017ba5009)]:
    - @ecopages/core@0.6.1
    - @ecopages/file-system@0.6.1

## 0.6.0

### Minor Changes

- [#922](https://github.com/ecopages/ecopages/pull/922) [`6c6a6bf`](https://github.com/ecopages/ecopages/commit/6c6a6bf1f58aa14d43f370b27f03a3be8b20f8f8) Thanks [@andeeplus](https://github.com/andeeplus)! - Production `ecopages start` loads its routes and server modules from `dist/` and `node_modules/`. The build writes the filesystem route list into `dist/server/routes.json`; start loads that list and does not scan source Pages or compare source fingerprints. Start does not copy the source public directory into `dist/`; the build already did. The deploy manifest no longer records the source config path or hash. Start, through `ecopages start` or `node dist/server/app.mjs`, checks that `dist/` is complete (one build id, every listed output exists, the route list present). Production server output leaves `import.meta` pointing at the emitted files.

    This is a breaking change: a deploy that relied on source Pages at startup, source config identity checks, or production `import.meta` pointing at source files will fail. Declare files a production module reads next to itself in `serverFiles`, or move them to `public/`.

- [#921](https://github.com/ecopages/ecopages/pull/921) [`e8e4344`](https://github.com/ecopages/ecopages/commit/e8e4344aaf001403b77aa9a4946ff9e9ea20c748) Thanks [@andeeplus](https://github.com/andeeplus)! - Import a view and pass it to `ctx.render`, `ctx.renderPartial`, `app.static`, and error pages. Development reloads an edited view and a component it imports without restarting the process. Production serves the built module and does not compile.

    This is a breaking change: `ctx.renderServerModule`, `ctx.importServerModule` on the render context, string and URL view paths, and `createViewModuleLoader` are removed. Import the view instead of passing its path.

### Patch Changes

- Updated dependencies [[`a059041`](https://github.com/ecopages/ecopages/commit/a0590417e2e9909eecd0db7873597965aded52c8), [`6c6a6bf`](https://github.com/ecopages/ecopages/commit/6c6a6bf1f58aa14d43f370b27f03a3be8b20f8f8), [`9652bc3`](https://github.com/ecopages/ecopages/commit/9652bc34afb2f092360bfd57c68350419ff29cd7), [`0d8d251`](https://github.com/ecopages/ecopages/commit/0d8d251dd38991277e454dcdddd6f9faf5b3ef98), [`e8e4344`](https://github.com/ecopages/ecopages/commit/e8e4344aaf001403b77aa9a4946ff9e9ea20c748), [`3b74da3`](https://github.com/ecopages/ecopages/commit/3b74da3e25f64004e1098e25b1ca5ad63ace5e7a), [`0a9c069`](https://github.com/ecopages/ecopages/commit/0a9c0692dee75708854b20d0bad19c7b671bc2b1), [`a79e6f9`](https://github.com/ecopages/ecopages/commit/a79e6f9ed70e135f489ba4d728af7b52f62ff738), [`b5f1c8b`](https://github.com/ecopages/ecopages/commit/b5f1c8bdd7d466783f0df9e2ca145fa89636aba9), [`cfd553a`](https://github.com/ecopages/ecopages/commit/cfd553a4faa19c494c8c39d28e86d3b841d5eb93), [`73e4a03`](https://github.com/ecopages/ecopages/commit/73e4a03df266f1272882a90f0a60fe15e85996f4), [`253b702`](https://github.com/ecopages/ecopages/commit/253b702a7622e69af6b6d5c19ea92a2de5358ba0), [`40c661d`](https://github.com/ecopages/ecopages/commit/40c661d3841d3117a261efc181fb9af4ba63707e), [`ea0d42d`](https://github.com/ecopages/ecopages/commit/ea0d42d4eb0368bfd2d93e5bb5e8a706d32eaa95), [`fbacb7c`](https://github.com/ecopages/ecopages/commit/fbacb7cd1a9d73c13776fa570d1fe53b84cd2d96), [`2d92e9f`](https://github.com/ecopages/ecopages/commit/2d92e9f9c81f5f993ea8b7f61342365f0aafa7d8), [`6b8b8ac`](https://github.com/ecopages/ecopages/commit/6b8b8acf46f0853930aeb25370bce38674ef623e)]:
    - @ecopages/core@0.6.0
    - @ecopages/file-system@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [[`febb034`](https://github.com/ecopages/ecopages/commit/febb0347326a0a985c8c1ede038cd325810723f6), [`c143a6e`](https://github.com/ecopages/ecopages/commit/c143a6e3a6c039954c9d094ededb27034c1bddc7), [`d551580`](https://github.com/ecopages/ecopages/commit/d55158002bf16b02057eb8b434d60a34a0dd1149), [`bf42314`](https://github.com/ecopages/ecopages/commit/bf42314d5369348a99cae49ebb0680505c0fe3d4), [`7a2649d`](https://github.com/ecopages/ecopages/commit/7a2649ddf4500f6c9b205ad68b3fb89cd79ba789), [`fbc00ac`](https://github.com/ecopages/ecopages/commit/fbc00ac4c2d4fdbd856f1fd3bb0d4f4d3ed90f77), [`09da5cf`](https://github.com/ecopages/ecopages/commit/09da5cf45c20d5cb155c13123f396e98fd4d9d1c), [`92c017e`](https://github.com/ecopages/ecopages/commit/92c017ea24cf86d56c315e0cc56f1b9fef228115)]:
    - @ecopages/core@0.5.0
    - @ecopages/file-system@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [[`711ae17`](https://github.com/ecopages/ecopages/commit/711ae174bab888f316d7de402174f95620558859), [`fd88c3a`](https://github.com/ecopages/ecopages/commit/fd88c3ab8a07a4c7248b6fbcd8d35a71cb176ac1), [`43e3d43`](https://github.com/ecopages/ecopages/commit/43e3d43d43e5fd585231c84f0f2c2690a2047ad4), [`4e4c1c4`](https://github.com/ecopages/ecopages/commit/4e4c1c4a6a55a0b4005e727274b8eb32665e7a5a), [`2db3a30`](https://github.com/ecopages/ecopages/commit/2db3a30bc9666b2896d30be3ec623602d2d488ea), [`9370261`](https://github.com/ecopages/ecopages/commit/9370261c7e68b321b6ccad5feec57e2b1a276857)]:
    - @ecopages/core@0.4.0
    - @ecopages/file-system@0.4.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`4026351`](https://github.com/ecopages/ecopages/commit/40263519401705b54e90efc8ce93c2bf70cdb9e5), [`a7e4217`](https://github.com/ecopages/ecopages/commit/a7e42178e12300d0bdb19fe1ac89b67c6c197a76), [`3db914f`](https://github.com/ecopages/ecopages/commit/3db914f33894366b48a011c78b326d59d1f668a9), [`c9e99d6`](https://github.com/ecopages/ecopages/commit/c9e99d6dd7caf30bc39549b3b037fbb247041c93), [`e8985f1`](https://github.com/ecopages/ecopages/commit/e8985f10b5434c191e8308368fb119390aa53c1c)]:
    - @ecopages/file-system@0.3.2
    - @ecopages/core@0.3.2

## 0.3.1

### Patch Changes

- [#785](https://github.com/ecopages/ecopages/pull/785) [`705fd29`](https://github.com/ecopages/ecopages/commit/705fd296a3e41a39d1970c163d263b4faeab80ec) Thanks [@andeeplus](https://github.com/andeeplus)! - The CLI now exits with a non-zero status when the process it runs is terminated by a signal, so a build killed for running out of memory no longer reports success. `ecopages types --help` lists only the options the command uses.

- [#819](https://github.com/ecopages/ecopages/pull/819) [`ad66534`](https://github.com/ecopages/ecopages/commit/ad665347bffcef339e8eb4a405f136b249e7c58e) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` now explains a static-only build. An app with no API or WebSocket handlers builds no server bundle, so `start` cannot run it; when `dist` (or the `--dist-dir` directory) holds built HTML, the command says so and points to `ecopages preview` or a static host instead of asking for another build. The static templates now start with `ecopages preview`, so `pnpm start` works in them.
- Updated dependencies [[`8ebf1bf`](https://github.com/ecopages/ecopages/commit/8ebf1bf200754867a666b8cfc4bcbb32d55c0381), [`6d58f32`](https://github.com/ecopages/ecopages/commit/6d58f32800199fb5e6dbc15cbdc2309bbdd5ea34), [`db6ec28`](https://github.com/ecopages/ecopages/commit/db6ec28fbb674ff716f70b2f441b13f4f3101772), [`d7a5bee`](https://github.com/ecopages/ecopages/commit/d7a5bee78fc670398b50b5da215c5d91cdccddbd), [`c2cd071`](https://github.com/ecopages/ecopages/commit/c2cd071b724888f5d0af6fe7c52bb33914f9e539), [`b0e4a80`](https://github.com/ecopages/ecopages/commit/b0e4a801a32257a39d9d12acc3221706b7cfcf84), [`46b4a4a`](https://github.com/ecopages/ecopages/commit/46b4a4abf11c7d7109acc35184b26a887058d31f), [`0857ed4`](https://github.com/ecopages/ecopages/commit/0857ed44eb12f0cba2e47c257a56491ba3448021), [`040c48d`](https://github.com/ecopages/ecopages/commit/040c48d2e24d50f943c098a29ff74a3512cfddf4), [`15c4275`](https://github.com/ecopages/ecopages/commit/15c4275e5c757e3e66b28ad77797293829362dd4), [`3d2c2ae`](https://github.com/ecopages/ecopages/commit/3d2c2ae819af1f97af68c38a14a576d157a8d65a), [`7d1280e`](https://github.com/ecopages/ecopages/commit/7d1280ef02b176e304ed70c6e70e0bb4db1e1d46), [`a2817ae`](https://github.com/ecopages/ecopages/commit/a2817aeea7d817a2c1ca26494f4e98e8ae97db36), [`093a31d`](https://github.com/ecopages/ecopages/commit/093a31d8ef94966682c0075b029b71806116a189), [`559d4ae`](https://github.com/ecopages/ecopages/commit/559d4aecde62fb90762394124755b8603807652b), [`ad66534`](https://github.com/ecopages/ecopages/commit/ad665347bffcef339e8eb4a405f136b249e7c58e), [`08485ba`](https://github.com/ecopages/ecopages/commit/08485ba56bbf8d4c245b4cae4dc1329a7d214e21), [`87c0399`](https://github.com/ecopages/ecopages/commit/87c039971a4474e197eed65425a9b5477644efbe), [`f2d71bc`](https://github.com/ecopages/ecopages/commit/f2d71bce7f02ba8103bb33700f336882dceb59e3)]:
    - @ecopages/core@0.3.1
    - @ecopages/file-system@0.3.1

## 0.3.0

### Minor Changes

- [#536](https://github.com/ecopages/ecopages/pull/536) [`5dd032d`](https://github.com/ecopages/ecopages/commit/5dd032d588338cca493b55b55b4612c362f5139a) Thanks [@andeeplus](https://github.com/andeeplus)! - Development file edits now share one debounce window. The watcher marks server modules, Page Browser Graphs, HTML cache entries, and route-module records dirty and notifies the browser once; unopened Pages rebuild on the next request.

- [#584](https://github.com/ecopages/ecopages/pull/584) [`78f326c`](https://github.com/ecopages/ecopages/commit/78f326cf944968772d9128b1769b30f10dc648d3) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` runs the bundle that `ecopages build` wrote, whatever `distDir` the app sets, and the production server caches only content-hashed assets as `immutable`.

    **Breaking:** `ecopages start` no longer assumes `dist`. It runs the only directory one level below the project root that holds `.server/manifest.json` (dot-prefixed directories count; symlinked and nested outputs such as `out/web` do not), fails with the candidates listed when several exist, and fails with "run `ecopages build`" when none does. Pass `--dist-dir <dir>` to choose one, which an app that builds several outputs, such as `dist-<scope>`, has to do. A server bundle without a manifest is no longer started, and `resolveProductionServerEntry`, `assertProductionConfigIdentity` and `resolveEmittedEcoConfigPath` from `@ecopages/core/config` now require the `distDir` instead of defaulting to `dist`. Rebuild with `ecopages build` after upgrading.

    **Breaking:** Static files are no longer marked `immutable` because their name looks hashed. Only outputs that the build recorded as content-hashed are, which now includes Rolldown chunks whose hash contains `-`; exported `.html` pages and every other file, such as `public` files, are revalidated with an `ETag`. `isContentHashedAssetFilename` is removed from `@ecopages/core/assets/hashed-browser-asset`; there is no filename-based replacement, because a name cannot tell a content hash from a word.

    **Breaking:** The runtime file server and the Node preview share one response policy. Both answer `If-None-Match` with `304`, gzip responses included, and both send a gzip variant only to a client whose `Accept-Encoding` allows it, with `Vary: Accept-Encoding`; the runtime server used to send it unconditionally. In `ecopages dev`, static non-HTML files are sent with `Cache-Control: no-cache`.

    **Breaking:** The page cache stays off in `ecopages dev` unless `cache.enabled: true` is set, as `CacheConfig.enabled` documents. It was on by default in watch mode. Set `cache.enabled: true` to keep the old behavior.

    Dev vendor bundles are built in memory on the first request of each dev process and are no longer written under `dist/assets/vendors` or reused from an earlier process, so a transitive dependency update or a Core upgrade is picked up by restarting `ecopages dev`. The caching guide now lists the `static` page-cache strategy as `public, max-age=0, must-revalidate`, which is what it always sent.

- [#780](https://github.com/ecopages/ecopages/pull/780) [`30f0640`](https://github.com/ecopages/ecopages/commit/30f0640d1cfe62171bef49a2fd7573ba8fa535c7) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `ecopages types`. It loads `eco.config.ts` (or `--config`), which makes processors write the types for virtual modules such as `ecopages:images` and `ecopages:content/*`, then exits; the app entry does not run. Run it before `tsc` on a fresh checkout or in CI, where those types do not exist yet: `"typecheck": "ecopages types && tsc --noEmit"`. The official templates now ship that script.

- [#780](https://github.com/ecopages/ecopages/pull/780) [`e160b39`](https://github.com/ecopages/ecopages/commit/e160b39c0187fd340aeeb5917a66072118a89225) Thanks [@andeeplus](https://github.com/andeeplus)! - Add the `html` starter template: an app built from plain HTML Pages with a `src/includes/html.html` shell, Tailwind, client navigation, and custom-element islands. Create it with `ecopages init <dir> --template html`.

- [#530](https://github.com/ecopages/ecopages/pull/530) [`13b96f1`](https://github.com/ecopages/ecopages/commit/13b96f1f081743b29e5edd9d1947e9d60d34c390) Thanks [@andeeplus](https://github.com/andeeplus)! - Edits to files imported by `eco.config.ts`, shared Page modules, and content under Processor watch paths appear in the next `ecopages build`; these inputs are no longer hidden by cached output from an earlier process.

    **Breaking:** `ecopages build --force`, `ecopages preview --force`, and `ecopages start --force` fail as unknown options. Remove `--force`; production builds no longer reuse persisted cache state.

- [#688](https://github.com/ecopages/ecopages/pull/688) [`e870f8c`](https://github.com/ecopages/ecopages/commit/e870f8c68c0ec6c7d04596220367b3a5bc961f2d) Thanks [@andeeplus](https://github.com/andeeplus)! - Plugins and Processors have one build phase. Core reads each `plugins(app)` once while finalizing the config and runs nothing else of a Processor there, so a Processor whose `setup()` fails no longer fails config loading, and collection generation, image syncing and PostCSS config loading no longer run during finalization.

    The content processor generates its collection modules in `setup()`, and a build that resolves a collection before then waits for the same generation. PostCSS loads its plugin list on the first stylesheet transform. `ecopages build` and `ecopages preview` now empty `dist/` and set Processors up before the router reads any Page, so a dynamic Page's `getStaticPaths()` can read what a Processor generates in `setup()`. The image processor restores and optimizes images in `setup()` and no longer has a Lit worker guard, because core already skips Processor setup in the Lit worker.

    **Breaking:**

    - `Processor.prepareBuildContributions()` and `IntegrationPlugin.prepareBuildContributions()` are gone. Move the work that reads or writes files into `setup()`, and the plugin list into `plugins(app)`. When a build can run before `setup()`, start the work from the plugin's own callback and share one promise between callers.
    - `plugins` is a method, `plugins(app: EcoPagesAppConfig): EcoBuildPlugin[]`, on `Processor` and `IntegrationPlugin`, no longer a getter or a field. Change `get plugins() { return [...] }` and `plugins = [...]` to `override plugins(app) { return [...] }`. It must not do I/O, and `Processor` no longer requires subclasses to declare it: the default returns no plugins.
    - `ecopages types` now sets the Processors up, because they write their virtual-module types in `setup()`. Image optimization and the first PostCSS pass run as part of it.
    - `PostCssProcessorPlugin.processSync()` is gone. It had no callers and ran no PostCSS plugin until a `transformStylesheet()` call had loaded them; use `transformStylesheet()`.
    - `sealAppBuildManifest()` is synchronous.

- [#540](https://github.com/ecopages/ecopages/pull/540) [`96bf42d`](https://github.com/ecopages/ecopages/commit/96bf42de39bf6fe0578a66895b8a7c9ac757280e) Thanks [@andeeplus](https://github.com/andeeplus)! - During development, a change to a recorded build input marks only dependent Pages, HTML documents, browser entrypoints, and server routes dirty for rebuild. Changes matched by `additionalWatchPaths` invalidate all cached HTML documents because Ecopages cannot know which Pages read those arbitrary files. Public assets continue to trigger a browser reload.

- [#572](https://github.com/ecopages/ecopages/pull/572) [`9bee11f`](https://github.com/ecopages/ecopages/commit/9bee11f8e1d60456d530d90235eafecdf0daef8b) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove `ecopages dev:hot` and `-r` / `--react-fast-refresh`. On Node neither changed `ecopages dev`. Bun now launches the entry file with the same arguments, plus `--watch` when Node gets it.

    **Breaking:**

    - `ecopages dev:hot` is an unknown command. Use `ecopages dev`.
    - `-r` and `--react-fast-refresh` are unknown flags. There is no alias.
    - An app run directly (`node app.ts --dev --react-fast-refresh`) now fails with an unknown-option error for `--react-fast-refresh`.

- [#600](https://github.com/ecopages/ecopages/pull/600) [`dcceabd`](https://github.com/ecopages/ecopages/commit/dcceabd4f831cb272ffe70a68a19208b4486ea09) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the hooks and options no plugin uses. `ecopages build` and `ecopages preview` render every Page from source on each run, and `ecopages build --help` now says what the build does.

    **Breaking:**

    - `didChange()` is gone from `Processor` and `IntegrationPlugin`. No shipped plugin overrode it; remove your override.
    - `runtimeCapability`, `RuntimeCapabilityDeclaration` and `RuntimeCapabilityTag` are gone from `Processor`, `IntegrationPlugin` and their configs, and config finalization no longer validates them. Remove the declaration.
    - `afterStaticExport` is gone from `IntegrationPlugin`. Remove the hook; `staticExport` replaces `beforeStaticExport`. With `sitemap.enabled`, `sitemap.xml` is still written after every page.
    - The `onLoad` callback of a build plugin no longer receives `addDependency`. Remove the call; core records the loaded path.
    - `EcoBuildLoader` is `js`, `jsx`, `ts`, `tsx` or `object`. A plugin that returned another kind, such as `css`, `json` or `text`, now gets the module type of its file extension; return `js` source or `object` exports instead.
    - `Processor.teardown()`, `IntegrationPlugin.options` and `ProcessorConfig.description` are gone. Remove the override, the `options` access and the `description` you pass. Integration `teardown()` stays and core still calls it.

- [#728](https://github.com/ecopages/ecopages/pull/728) [`76f220c`](https://github.com/ecopages/ecopages/commit/76f220c1412a02c5330213e8e019bfd6bbe9851d) Thanks [@andeeplus](https://github.com/andeeplus)! - Static builds now fail when a filesystem or explicit Page fails to render, after collecting route-specific failures and finishing the remaining export work. `ecopages build --keep-going` retains the previous log-and-continue behavior.

### Patch Changes

- [#621](https://github.com/ecopages/ecopages/pull/621) [`19d7609`](https://github.com/ecopages/ecopages/commit/19d7609d7fd5ad98185ebbab327e3559d8c38045) Thanks [@andeeplus](https://github.com/andeeplus)! - Stopping `ecopages dev` or any other server command with `SIGTERM` or `SIGINT` now stops the server it started. Before, the command exited and left the server running with its port in use.

- [#538](https://github.com/ecopages/ecopages/pull/538) [`56d5df1`](https://github.com/ecopages/ecopages/commit/56d5df1cae2a872aa9afc85bbf6ab84f6f8ce75f) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages dev` now restarts when a project file that `eco.config.ts` imports changes, not only when the config or dotenv files change. Plugin option edits take effect without a manual restart. Components and helpers the config imports lose hot reload.

- [#537](https://github.com/ecopages/ecopages/pull/537) [`bfb12e5`](https://github.com/ecopages/ecopages/commit/bfb12e56842b89818ae77a466371a59ef71a4b96) Thanks [@andeeplus](https://github.com/andeeplus)! - Preview and production builds now resolve content collection `/browser` modules from disk so relative MDX imports work, emit empty transform maps so Rolldown does not warn, hydrate React islands on non-React routes from the page client plan, stamp lazy-trigger attributes onto serialized foreign-child HTML, keep resolved lazy triggers across a second dependency pass, give concurrent grouped content-script builds unique temp files, and re-export named island module exports so hydration scripts can resolve the component.

- [#474](https://github.com/ecopages/ecopages/pull/474) [`490d6f8`](https://github.com/ecopages/ecopages/commit/490d6f8e90f307c1ae442e6f8ad9a47afa10ff4e) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages dev` no longer stops when a restarted dev server exits with an error. After an edit to `eco.config.ts` (or `--config`) or a dotenv file restarts the dev server, if the restarted server exits with an error, for example because of an invalid config, `ecopages dev` waits for the next change in the project or a linked workspace package and starts again, so an error in a file the config imports is recovered from too. A change saved while the restarted server was still loading is not missed. An error on the first start, and Ctrl+C, still end the command.

- [#573](https://github.com/ecopages/ecopages/pull/573) [`451db72`](https://github.com/ecopages/ecopages/commit/451db7229ea4347dda001d102e85a7fbf410bd53) Thanks [@andeeplus](https://github.com/andeeplus)! - `createApp()` always uses the Node HTTP host. A Bun process still logs `Bun server running at`, because that line names the runtime that launched the process.

    On Bun, `ssr: true` scripts in `dependencies.scripts` now load through the same server build as on Node, so their CSS, MDX and image imports resolve as they do on Node. A Lit SSR script the asset pipeline cannot build is reported as a failed SSR preload instead of being imported from source.

    Ecopages packages no longer add Bun's global types to a TypeScript compilation, and the `ecopages` CLI no longer lists `bun-types` as a peer dependency.

    **Breaking:**

    - `createApp({ adapter })` is removed. There is no Bun adapter and no `adapter: 'auto'`.
    - `createApp()` no longer takes a WebSocket data type argument.
    - On Bun, `serverOptions` no longer reach `Bun.serve`. Only `port` and `hostname` are read, so Bun-only keys such as `tls` and `idleTimeout` are ignored.
    - An app that uses the `Bun` global or `import.meta.env` and got their types through an Ecopages package must install `@types/bun` itself. `@ecopages/core/env` no longer extends `Bun.Env`; read `ECOPAGES_*` variables from `process.env`, which works on Node and Bun.
    - `CustomElementScriptPreloader` requires `importServerModule`, and its `preferSourceImports` and `resolvePreloadEntrypoint` options are removed. `createCustomElementSsrPreloadEntrypointResolver` is replaced by `createCustomElementSsrPipelineImporter`, which imports the pipeline output itself.
    - `resolveRequestPipelineRuntime` is removed from `@ecopages/core/diagnostics/request-pipeline-metrics`.

- Updated dependencies [[`01a2e7f`](https://github.com/ecopages/ecopages/commit/01a2e7f415d0e7002d4e46ed823ca569bbec85e4), [`44ec56c`](https://github.com/ecopages/ecopages/commit/44ec56c0da5dab7f6df2b02f8ef4b5ef06a4addb), [`ffb4dc3`](https://github.com/ecopages/ecopages/commit/ffb4dc39fb0d4d5121b2ad7a41c042d3feb3e717), [`a0e4687`](https://github.com/ecopages/ecopages/commit/a0e468747450384bb62f552b0e819aaf6e782a4d), [`0e04ec6`](https://github.com/ecopages/ecopages/commit/0e04ec6008ca04f8de1ea6cb48377141f454d372), [`294a354`](https://github.com/ecopages/ecopages/commit/294a3544a444fcc2408374c65c0725a1810edfed), [`a16f0e1`](https://github.com/ecopages/ecopages/commit/a16f0e1dcbc4e42dcb2ddaa2ac44a48f9ce2aa43), [`8e732e3`](https://github.com/ecopages/ecopages/commit/8e732e328ccba1b9595b9bd8cffce3bd88515a0a), [`3e5807e`](https://github.com/ecopages/ecopages/commit/3e5807e6c687cf3df90674b30c1a9bdbf3ce12a3), [`830d848`](https://github.com/ecopages/ecopages/commit/830d84888431c7b56f020edfe1509698229bb6b8), [`45ea9a1`](https://github.com/ecopages/ecopages/commit/45ea9a1e4b8dfaf37c85de8ded58c41dbeb0609b), [`2c4044d`](https://github.com/ecopages/ecopages/commit/2c4044d45467ba31f395ba404ec81c9d87147ed7), [`342eb0b`](https://github.com/ecopages/ecopages/commit/342eb0bc56df6d0c49af2dee2298dee848639e09), [`a5fd67d`](https://github.com/ecopages/ecopages/commit/a5fd67d38b5f47c81c9fefb5d6cf18845cd712ad), [`6e40453`](https://github.com/ecopages/ecopages/commit/6e4045372e195b65d2e1a96d6c36763f09fff171), [`47f2b35`](https://github.com/ecopages/ecopages/commit/47f2b350e031f92c3afa4e134a807e5ccf6630b0), [`4513b61`](https://github.com/ecopages/ecopages/commit/4513b6108ee74160c680108f8a50f1aa613d8359), [`2937034`](https://github.com/ecopages/ecopages/commit/2937034542eda4ac6cb6055f992b0ecaeb786228), [`caed6fe`](https://github.com/ecopages/ecopages/commit/caed6fea817ef0bebdd6ae9abb7b93f4ec7b94a7), [`d7c7b72`](https://github.com/ecopages/ecopages/commit/d7c7b721ff9e7961c302ac0019f31d643bb761fc), [`15a9b79`](https://github.com/ecopages/ecopages/commit/15a9b799c52d35e6c2c0ec843a1d78a24a1bcf79), [`840cca6`](https://github.com/ecopages/ecopages/commit/840cca68f800a872180289a6ac0717cb97a90e68), [`094a380`](https://github.com/ecopages/ecopages/commit/094a3805f1bf3ccb6d76e0de3831c7142ffe6b90), [`b6a980d`](https://github.com/ecopages/ecopages/commit/b6a980d41c5d9a2d672d6cee1600a0d55d74955e), [`4157f71`](https://github.com/ecopages/ecopages/commit/4157f71b9715aaef4c0e6b3cc210c9242dacd308), [`5ef3dfd`](https://github.com/ecopages/ecopages/commit/5ef3dfd5884b49fe36714822aa47b80b25770927), [`80d07b4`](https://github.com/ecopages/ecopages/commit/80d07b43eec74e5b46844055c77ec7457056e343), [`af9331a`](https://github.com/ecopages/ecopages/commit/af9331af8f4f8b8e398e72159bc6a117e98e6594), [`bad4aa8`](https://github.com/ecopages/ecopages/commit/bad4aa8afa086dfd4e3b3fce4ebc10f563c701d9), [`56d5df1`](https://github.com/ecopages/ecopages/commit/56d5df1cae2a872aa9afc85bbf6ab84f6f8ce75f), [`bfb12e5`](https://github.com/ecopages/ecopages/commit/bfb12e56842b89818ae77a466371a59ef71a4b96), [`ac71172`](https://github.com/ecopages/ecopages/commit/ac71172a6b023740604add471a3828bb7debf072), [`c7177f7`](https://github.com/ecopages/ecopages/commit/c7177f781903bf846450a427b078f0e3cc9a8e2a), [`a419298`](https://github.com/ecopages/ecopages/commit/a419298f811fa4402604aaa471587c43c03f6c94), [`9d8c968`](https://github.com/ecopages/ecopages/commit/9d8c968846cebbb993a4b7f203c44fa7e6e54e44), [`32e5ab9`](https://github.com/ecopages/ecopages/commit/32e5ab9d27a43e262ad00081f11b42da32f182ac), [`a225788`](https://github.com/ecopages/ecopages/commit/a22578874431df65e86f7683a57e24aadf0ea108), [`9c3ecf5`](https://github.com/ecopages/ecopages/commit/9c3ecf571740c4e15e2c247c899daee18fdfa0ff), [`5dd032d`](https://github.com/ecopages/ecopages/commit/5dd032d588338cca493b55b55b4612c362f5139a), [`0fc9efd`](https://github.com/ecopages/ecopages/commit/0fc9efd66ae07c8f176def2aee7290dfd10d756c), [`cf5d3c0`](https://github.com/ecopages/ecopages/commit/cf5d3c016aaa8a5f41f137136f71b3d963337c2c), [`afdf6bf`](https://github.com/ecopages/ecopages/commit/afdf6bf52264f399e5b3620215436bd8e7bc086c), [`7542162`](https://github.com/ecopages/ecopages/commit/75421624b5d342e977f6b568b02e902e7610d51c), [`2c88724`](https://github.com/ecopages/ecopages/commit/2c88724c8af009832ccc9340119cdff9959f9ce2), [`53bd531`](https://github.com/ecopages/ecopages/commit/53bd531bb017ba621b013512ad4dc0f995eb170b), [`78f326c`](https://github.com/ecopages/ecopages/commit/78f326cf944968772d9128b1769b30f10dc648d3), [`30f0640`](https://github.com/ecopages/ecopages/commit/30f0640d1cfe62171bef49a2fd7573ba8fa535c7), [`267917e`](https://github.com/ecopages/ecopages/commit/267917ecfed51d00df34821d0452b466abba5140), [`b5adb2c`](https://github.com/ecopages/ecopages/commit/b5adb2c3242df9c7a634daaa5e2ca12c0b889115), [`4f6b4e9`](https://github.com/ecopages/ecopages/commit/4f6b4e9a82432e3c842d3dbecf2a0a58213d5b0c), [`8160662`](https://github.com/ecopages/ecopages/commit/816066208a9ff738661a5591689001526965d3e6), [`fee1c6d`](https://github.com/ecopages/ecopages/commit/fee1c6d03e3816ff5b83d6348f3611393325d3a7), [`4ddc338`](https://github.com/ecopages/ecopages/commit/4ddc338513a03f076ba3705cfa83813ea74d4b9d), [`09d8c85`](https://github.com/ecopages/ecopages/commit/09d8c85c73877b010cf5626133cff8ec756dc703), [`b85997a`](https://github.com/ecopages/ecopages/commit/b85997a4457485c75cee3a2f3cc882249658198a), [`ab6456b`](https://github.com/ecopages/ecopages/commit/ab6456ba8ee47bf495ccc307bb3bc874e9fbc5e5), [`d830944`](https://github.com/ecopages/ecopages/commit/d830944931e1736ac90a2c7f20db0eb74c23e6f8), [`c6aefde`](https://github.com/ecopages/ecopages/commit/c6aefde210681db95b83a7f97c75aba86bdb7c1a), [`f764dfb`](https://github.com/ecopages/ecopages/commit/f764dfb11ec4c9bde3e82b050c6aa5d6f319a424), [`017c524`](https://github.com/ecopages/ecopages/commit/017c5244e010775ed6d760a9a4eace707a5783f0), [`1390084`](https://github.com/ecopages/ecopages/commit/139008462ec6a812dcc2a119bb95c3cb438f2bb4), [`a055062`](https://github.com/ecopages/ecopages/commit/a0550627a2ed1cf0a8020f9bc2fb1f33f780410f), [`e702d0e`](https://github.com/ecopages/ecopages/commit/e702d0ebd02396706355531fd275e6b4cf8b4dab), [`57933f0`](https://github.com/ecopages/ecopages/commit/57933f0b58f5b6a454584cc61df6c5cff4ebbfc0), [`b9095f9`](https://github.com/ecopages/ecopages/commit/b9095f9d0f163bf1071efb2e5647118d9ad9a1e0), [`a204edd`](https://github.com/ecopages/ecopages/commit/a204edd8f094fc327149ead25e685670e1114b8a), [`a73167d`](https://github.com/ecopages/ecopages/commit/a73167dcde8806b391cd9a59a33cab0a9856c038), [`d252a24`](https://github.com/ecopages/ecopages/commit/d252a24b2c7003d305bfeae09181e6f5ee0b6657), [`e749563`](https://github.com/ecopages/ecopages/commit/e749563892ca1b3c9a7cce6b968a35e0fe895fd0), [`1990d16`](https://github.com/ecopages/ecopages/commit/1990d16622d61feb39b3184699755f6eda579093), [`bd31dcb`](https://github.com/ecopages/ecopages/commit/bd31dcbba6b4402e0bad9eb067f2ba9b14c31c85), [`cee05ea`](https://github.com/ecopages/ecopages/commit/cee05eabb31dd0cf78317fd6eb19db7da4e07a87), [`87af373`](https://github.com/ecopages/ecopages/commit/87af373077358538e1bf9e46aba05870c247efeb), [`0a2c938`](https://github.com/ecopages/ecopages/commit/0a2c938528e09f0d4980646fedd40c1058a4d067), [`873e38b`](https://github.com/ecopages/ecopages/commit/873e38b4f2387f12dafe99bba080d0e1d7e5b5c4), [`71b5426`](https://github.com/ecopages/ecopages/commit/71b5426c5e818f68a1335efd632df3e239419682), [`4ff37bf`](https://github.com/ecopages/ecopages/commit/4ff37bf7f15afef272367656d5badbdda3307327), [`4abe50a`](https://github.com/ecopages/ecopages/commit/4abe50a1fb6511f15cfb980742ce6fc366c457c1), [`b84c5b9`](https://github.com/ecopages/ecopages/commit/b84c5b930f36067a4af6f3d0eb71230443aa502b), [`5aea490`](https://github.com/ecopages/ecopages/commit/5aea490205077855b55bb8fdaf2945ff8adc433c), [`f4fdb10`](https://github.com/ecopages/ecopages/commit/f4fdb102f269375d352be0c4e751b07238399863), [`1bea878`](https://github.com/ecopages/ecopages/commit/1bea878fc8edae81839704b3d8aa3f391b7b890b), [`f88f71a`](https://github.com/ecopages/ecopages/commit/f88f71a597dfb825ebea89e1bf9d8c02f98440da), [`13b96f1`](https://github.com/ecopages/ecopages/commit/13b96f1f081743b29e5edd9d1947e9d60d34c390), [`8abf88a`](https://github.com/ecopages/ecopages/commit/8abf88a25e3b8ca1a24f36864cc9ac7b1f980f33), [`cacb592`](https://github.com/ecopages/ecopages/commit/cacb59272bd03dc39f42b2d05b49070e5e01de28), [`e65a3b3`](https://github.com/ecopages/ecopages/commit/e65a3b34a6d33c453d924e0a0d2114f4f6d30e2d), [`77895ca`](https://github.com/ecopages/ecopages/commit/77895cafb53c09afd8cbf710d3f8301d563dac28), [`e35d1f0`](https://github.com/ecopages/ecopages/commit/e35d1f066fea947cc58412f6e3c1b3b1a8b2da1d), [`e870f8c`](https://github.com/ecopages/ecopages/commit/e870f8c68c0ec6c7d04596220367b3a5bc961f2d), [`0a925b0`](https://github.com/ecopages/ecopages/commit/0a925b0255c714218af27fa60aaefd0bc5f178a4), [`f4fdb10`](https://github.com/ecopages/ecopages/commit/f4fdb102f269375d352be0c4e751b07238399863), [`718bbfe`](https://github.com/ecopages/ecopages/commit/718bbfeafc24d7532328ff0fc36bdf838afe4d8f), [`f9c09f7`](https://github.com/ecopages/ecopages/commit/f9c09f7a00784dae251ccd7295e1e3570869d716), [`e2b207c`](https://github.com/ecopages/ecopages/commit/e2b207c55ac975757ef1873dc2b096890f9898fc), [`cf63e63`](https://github.com/ecopages/ecopages/commit/cf63e63f98ea8bbc2f98a1eed7f02b6ecee3798c), [`05592de`](https://github.com/ecopages/ecopages/commit/05592de5ea9db8a085c11d4467aecdfe1512cd3f), [`dfa6056`](https://github.com/ecopages/ecopages/commit/dfa6056f4ecdc4afca6122ffdc1477c69a214d78), [`c28450d`](https://github.com/ecopages/ecopages/commit/c28450d76af8de1bf0a000f00acb5cdf970d3d0d), [`96bf42d`](https://github.com/ecopages/ecopages/commit/96bf42de39bf6fe0578a66895b8a7c9ac757280e), [`476d694`](https://github.com/ecopages/ecopages/commit/476d69430cee598162434d1643422801995495b0), [`f1bebae`](https://github.com/ecopages/ecopages/commit/f1bebae9c14c2019c4341238f2196e1243ac2188), [`852398e`](https://github.com/ecopages/ecopages/commit/852398ebf178776da7f6de94345953fbab8151d4), [`d6ea425`](https://github.com/ecopages/ecopages/commit/d6ea42557521af8ca257cdd6ea884c7a9cf992d7), [`451db72`](https://github.com/ecopages/ecopages/commit/451db7229ea4347dda001d102e85a7fbf410bd53), [`c156bfd`](https://github.com/ecopages/ecopages/commit/c156bfd9ef34eb3050f52e7330cf7068c50431c5), [`9bee11f`](https://github.com/ecopages/ecopages/commit/9bee11f8e1d60456d530d90235eafecdf0daef8b), [`93ec91b`](https://github.com/ecopages/ecopages/commit/93ec91b5de06086b0973cb07a9c079e7fd4378d0), [`7b1a52c`](https://github.com/ecopages/ecopages/commit/7b1a52c3cc92b56d0d7e04e15b07301f5cd11ee4), [`d4c4e1d`](https://github.com/ecopages/ecopages/commit/d4c4e1d3c9cf956d50c5e95d261e44f6fcf43e26), [`2b79877`](https://github.com/ecopages/ecopages/commit/2b79877690284fad9641449a52b7b27cc463c9c4), [`552dd03`](https://github.com/ecopages/ecopages/commit/552dd03eedce689c0918a7eea06c38a2ee84c6df), [`dcceabd`](https://github.com/ecopages/ecopages/commit/dcceabd4f831cb272ffe70a68a19208b4486ea09), [`1ac0930`](https://github.com/ecopages/ecopages/commit/1ac0930a56aa9d3cc6e7883ad575c1c39d6185b7), [`0652cd8`](https://github.com/ecopages/ecopages/commit/0652cd811de0b0cc10d1e76f0ba4648471e08c5c), [`3bd811c`](https://github.com/ecopages/ecopages/commit/3bd811ceb711da4154821da7cd9c7a5bfcdd0841), [`4de39b5`](https://github.com/ecopages/ecopages/commit/4de39b5b5ea1a99a145df06ca1487dc808f90e52), [`e280787`](https://github.com/ecopages/ecopages/commit/e2807879e5040fc7fdc544b1f3aa197148a0a6e4), [`433b970`](https://github.com/ecopages/ecopages/commit/433b970e566951dc2cf68343a0424ab6ff408911), [`1870c69`](https://github.com/ecopages/ecopages/commit/1870c6902ffcfb09b5421639662f97e7710dbcea), [`155f913`](https://github.com/ecopages/ecopages/commit/155f91384d7e797ee95b3b7ce93ceb4e0ddac93b), [`5af0c5f`](https://github.com/ecopages/ecopages/commit/5af0c5f7d6a6d7091143760fb9d7c301301b6be2), [`60589f7`](https://github.com/ecopages/ecopages/commit/60589f7f2e2f2f5e960db22ec2a58e8019311428), [`ad3abc0`](https://github.com/ecopages/ecopages/commit/ad3abc050683727fd4ca90465709fbb57560d6c8), [`79d642a`](https://github.com/ecopages/ecopages/commit/79d642a423d1759b2343710909d2bdca204cada2), [`77954a0`](https://github.com/ecopages/ecopages/commit/77954a0d5281d37cffd3ed1112581abd4da7d8d0), [`306454a`](https://github.com/ecopages/ecopages/commit/306454a704babb0bcafc6c83f8fd66d2b5f6b4fb), [`0b01998`](https://github.com/ecopages/ecopages/commit/0b019986aec3fa7f63c15958d07de378c3f4e978), [`d9dd2eb`](https://github.com/ecopages/ecopages/commit/d9dd2eb2f6aeb3fa886eaf5ea509143d7e45780a), [`5998a2b`](https://github.com/ecopages/ecopages/commit/5998a2bb2e0c2686d946a30204be1902cc83228b), [`0e0a63f`](https://github.com/ecopages/ecopages/commit/0e0a63f011f3faf7ec6fe56f91418aaa452302b9), [`f60ed39`](https://github.com/ecopages/ecopages/commit/f60ed39e1d875427226d8f64a739c0e211704c18), [`6e0961e`](https://github.com/ecopages/ecopages/commit/6e0961e626bcd247621679fe0ad2363b57a2cdc0), [`76f220c`](https://github.com/ecopages/ecopages/commit/76f220c1412a02c5330213e8e019bfd6bbe9851d), [`94af66f`](https://github.com/ecopages/ecopages/commit/94af66f0293c9b50e53907ecb0e57d995201dd92), [`836cbea`](https://github.com/ecopages/ecopages/commit/836cbea28790fd284604acb395dbc1e8fd49fc5e), [`eaee971`](https://github.com/ecopages/ecopages/commit/eaee9713018daf454b98ad6219f29e78f0cb8644), [`e7e48fa`](https://github.com/ecopages/ecopages/commit/e7e48fa2f53a5680dfb18393ff8e6d25265e9e83), [`ee6f61c`](https://github.com/ecopages/ecopages/commit/ee6f61c88c53c34ed0c9543e9121a61af2251a21), [`268ef9d`](https://github.com/ecopages/ecopages/commit/268ef9d0add25f8fe3fcfe2113ce59823b803c4a), [`384b343`](https://github.com/ecopages/ecopages/commit/384b343e96f03049b4a1b305a0fa62e2fda56829), [`9e495f2`](https://github.com/ecopages/ecopages/commit/9e495f2c0bdf136464da8d45468496cd7492e7bf), [`343796d`](https://github.com/ecopages/ecopages/commit/343796d2e7c633bf41f952fc1264b576a2e8257f), [`829b699`](https://github.com/ecopages/ecopages/commit/829b69950d5b8820fdb79f9bb691d3537995e91d), [`829b699`](https://github.com/ecopages/ecopages/commit/829b69950d5b8820fdb79f9bb691d3537995e91d), [`dfb5e6b`](https://github.com/ecopages/ecopages/commit/dfb5e6b5c5a065cd7c6161ff7eb4641a3ef59b1d)]:
    - @ecopages/core@0.3.0
    - @ecopages/file-system@0.3.0

## 0.2.0

### Minor Changes

- [`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee) Thanks [@andeeplus](https://github.com/andeeplus)! - The CLI launches on Bun when you invoke it with Bun, and on Node otherwise. Runtime selection follows `--runtime`, the package manager, and Bun availability. Use `--entry-file` rather than a positional entry path. `ecopages build` and `preview` run the source entry; `start` runs built output. `--config`, `--base-url`, and `--hostname` flow through the launch plan. Official templates are fetched from git tag `v${version}`.

### Patch Changes

- Updated dependencies [[`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee)]:
    - @ecopages/core@0.2.0

All notable changes to `ecopages` are documented here.

> Changelog tracking begins at version `0.2.0`. Prerelease history lives in git tags and GitHub Releases.
