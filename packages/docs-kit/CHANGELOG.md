# @ecopages/docs-kit

## 0.19.0

### Minor Changes

- [#1766](https://github.com/ecopages/ecopages/pull/1766) [`6679894`](https://github.com/ecopages/ecopages/commit/6679894a30873ac680ddb1ba5c06cd2a7f71c95c) Thanks [@andeeplus](https://github.com/andeeplus)! - Require `@ecopages/radiant`, `@ecopages/jsx` and `@ecopages/signals` 0.18. Radiant 0.18 writes `this.$` bindings to the DOM in the host's update cycle instead of on every write, so a burst of writes costs one DOM write. Code that reads the DOM right after writing a bound value must first `await host.updateComplete`. Code that writes a node a binding owns, such as its text or an aria attribute, must pass the value through the binding instead, or the binding overwrites it.

### Patch Changes

- Updated dependencies [[`2b6c54f`](https://github.com/ecopages/ecopages/commit/2b6c54fa17b5c43b626ebe424b9ba93a29cff2dc), [`b364f22`](https://github.com/ecopages/ecopages/commit/b364f22aa3b78bc190cbae5cae6a6ee5ed2c3245), [`6d0fe3a`](https://github.com/ecopages/ecopages/commit/6d0fe3a1b45a4fc8c137300c46a53cab7563f315), [`6d0fe3a`](https://github.com/ecopages/ecopages/commit/6d0fe3a1b45a4fc8c137300c46a53cab7563f315), [`412b8d6`](https://github.com/ecopages/ecopages/commit/412b8d6742c3257002df094231c6ff1ed5c5c63c), [`b63fb77`](https://github.com/ecopages/ecopages/commit/b63fb776913b6962281664d66a167401c34db489), [`bab0fee`](https://github.com/ecopages/ecopages/commit/bab0feeba8932cb5f237f1d587b19c345f411627), [`2b6c54f`](https://github.com/ecopages/ecopages/commit/2b6c54fa17b5c43b626ebe424b9ba93a29cff2dc), [`e59df83`](https://github.com/ecopages/ecopages/commit/e59df833a828ade0ab212a0ea595baea0048aa2a), [`64e4f2f`](https://github.com/ecopages/ecopages/commit/64e4f2fa775fd08c71205e93ac9021709ed16796), [`381c1d6`](https://github.com/ecopages/ecopages/commit/381c1d635a97e6fc2976b74979226fdfeaa6f7fb), [`70fd503`](https://github.com/ecopages/ecopages/commit/70fd50373b999e02652b2750281595c77c55fa13), [`7e4c874`](https://github.com/ecopages/ecopages/commit/7e4c874b347b3c498f5af3b2d9f03ef9cbdd0c02), [`6679894`](https://github.com/ecopages/ecopages/commit/6679894a30873ac680ddb1ba5c06cd2a7f71c95c), [`3716dc4`](https://github.com/ecopages/ecopages/commit/3716dc4b6839daca839cbc4018249705a8d5c492), [`74a2a61`](https://github.com/ecopages/ecopages/commit/74a2a616e1506d4513dc9a921d65d25d9f0da280), [`7cdd661`](https://github.com/ecopages/ecopages/commit/7cdd661f5e154e326315fb6e86e520e84ff6457d)]:
    - @ecopages/core@0.19.0
    - @ecopages/ecopages-jsx@0.19.0
    - @ecopages/browser-router@0.19.0
    - @ecopages/mdx@0.19.0
    - @ecopages/content-processor@0.19.0
    - @ecopages/file-system@0.19.0

## 0.18.1

### Patch Changes

- Updated dependencies []:
    - @ecopages/browser-router@0.18.1
    - @ecopages/core@0.18.1
    - @ecopages/file-system@0.18.1
    - @ecopages/ecopages-jsx@0.18.1
    - @ecopages/mdx@0.18.1
    - @ecopages/content-processor@0.18.1

## 0.18.0

### Minor Changes

- [#1706](https://github.com/ecopages/ecopages/pull/1706) [`98f93e8`](https://github.com/ecopages/ecopages/commit/98f93e89228aaf402b2d4ea41bb00ddfcc6f5852) Thanks [@andeeplus](https://github.com/andeeplus)! - Support one sub-level of nested sidebar pages derived from folder structure: `content/docs/<section>/<group>/index.mdx` serves at `<root>/<section>/<group>/` (with its Markdown twin at `<root>/<section>/<group>.md`) as the parent sidebar item, and sibling `content/docs/<section>/<group>/<page>.mdx` entries render indented beneath it in `DocsLayout`, include the parent in `buildDocsCrumbs()`, and follow their parent in `flattenDocsNav()`, `findAdjacentNavItems()`, `llms.txt`, and generated section indexes. `DocsNavItem` gains an optional `children` array and `@ecopages/docs-kit/config` exports `isDocsGroupIndex()`. Nesting deeper than one sub-level, a child page without a sibling `index.mdx`, or a flat page colliding with `<section>/<group>/index.mdx` now fails the build with an error naming the entry. If a site previously had files nested more than one sub-level deep, a 3-segment file without a sibling `index.mdx`, or links to `/<group>/index/`, flatten deeper folders, add the parent `index.mdx`, and drop the trailing `/index` segment from links.

- [#1627](https://github.com/ecopages/ecopages/pull/1627) [`8ec100d`](https://github.com/ecopages/ecopages/commit/8ec100ddd67fdf188f0dfbd296fa648a2540a564) Thanks [@andeeplus](https://github.com/andeeplus)! - Require `@ecopages/jsx` and `@ecopages/radiant` 0.17, and `@ecopages/radiant-ui` 0.11 in `@ecopages/docs-kit`. Upgrade every `@ecopages/jsx`, `radiant`, `signals`, `radiant-ui` and `radiant-themes` of your app together, because an app that mixes versions gets two copies of `@ecopages/jsx`.

### Patch Changes

- [#1639](https://github.com/ecopages/ecopages/pull/1639) [`6cf4940`](https://github.com/ecopages/ecopages/commit/6cf4940edb8db078c8ea9f464c3d4e40ab47c693) Thanks [@andeeplus](https://github.com/andeeplus)! - `markdownTwinFile()`, `searchIndexFile()` and `collectionSearchIndexFile()` run the `remarkPlugins` you gave `withDocs()`, so you no longer pass the same list to each route file. A list given to one of them still replaces it.

- [#1632](https://github.com/ecopages/ecopages/pull/1632) [`5591a8e`](https://github.com/ecopages/ecopages/commit/5591a8e0d2993d13081f309c37b324652fd5aedb) Thanks [@andeeplus](https://github.com/andeeplus)! - Names every JavaScript object inherits are read as plain text: `&constructor;` in an HTML title stays as written, and docs-kit accepts a code tab labelled `User.constructor` and a collection named `constructor`.
- Updated dependencies [[`b7ecd82`](https://github.com/ecopages/ecopages/commit/b7ecd82cc1550248fd96f6487d798143b19944a9), [`a4966c4`](https://github.com/ecopages/ecopages/commit/a4966c46477fea7b97ca61fd728dab856dfb7c61), [`7fd8df9`](https://github.com/ecopages/ecopages/commit/7fd8df973c5a334f8e8f498043a72dd49abbcfee), [`cf5f7bb`](https://github.com/ecopages/ecopages/commit/cf5f7bb5b7b158f4ed2cc8bb8587a6f7da47225c), [`bc06f97`](https://github.com/ecopages/ecopages/commit/bc06f97e46dce90712ccbfb4ecc8b0a181dc74d7), [`f55afde`](https://github.com/ecopages/ecopages/commit/f55afde90a4b7235cf7f0c1db0247adfabe1d949), [`ae20029`](https://github.com/ecopages/ecopages/commit/ae2002974e00c3891e1f1510147f749aca06f5e1), [`e4e61bc`](https://github.com/ecopages/ecopages/commit/e4e61bc8ca2abd373549fcf959a97d27cf92d530), [`ae20029`](https://github.com/ecopages/ecopages/commit/ae2002974e00c3891e1f1510147f749aca06f5e1), [`fac9563`](https://github.com/ecopages/ecopages/commit/fac9563dd66f8f1ddeedf9ba692daf420af71b3c), [`9d1d8f9`](https://github.com/ecopages/ecopages/commit/9d1d8f908d167b9d15e35266f40eae380c97cf28), [`d73a733`](https://github.com/ecopages/ecopages/commit/d73a733bee990fff1029dfeaa85a486ff8b56046), [`400eb34`](https://github.com/ecopages/ecopages/commit/400eb34f4f4ad9f59ae1d2d44a77a006b49184de), [`1c7af0f`](https://github.com/ecopages/ecopages/commit/1c7af0f957eda1fad6dd6ffad15514278f49e493), [`0a0bd18`](https://github.com/ecopages/ecopages/commit/0a0bd1810fa6dcec5af1c47eaf63f295beb98592), [`bf027b2`](https://github.com/ecopages/ecopages/commit/bf027b20d2f22cfbd8249cad2dd11b6a58d60acc), [`5173ac4`](https://github.com/ecopages/ecopages/commit/5173ac4c2e4a1e9bc2280db25d7a6996db38f7d9), [`8f20ec4`](https://github.com/ecopages/ecopages/commit/8f20ec4287f240a305e06fb2b920587fb69797eb), [`01a2bb6`](https://github.com/ecopages/ecopages/commit/01a2bb619226d1f35e424af567592c918467d729), [`90dab0e`](https://github.com/ecopages/ecopages/commit/90dab0e38ccd8e9fef5eb833376161453d60f6eb), [`bd5e290`](https://github.com/ecopages/ecopages/commit/bd5e29007198e087863b5ef83fa0dde4872879cf), [`e3665e8`](https://github.com/ecopages/ecopages/commit/e3665e8c54f47c0041145483e0072c2dfd9d03f9), [`271cb19`](https://github.com/ecopages/ecopages/commit/271cb1963539faf0fb39e42dcf8a3a7eeea02985), [`9df0065`](https://github.com/ecopages/ecopages/commit/9df0065999a56cff3a43c351b780c19f6be38d36), [`ef34709`](https://github.com/ecopages/ecopages/commit/ef3470944b28705ff205febe30456e5d4ce16257), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`cde62f5`](https://github.com/ecopages/ecopages/commit/cde62f559cc35b1709f6b3ad5666f9db17682b89), [`91d4ab3`](https://github.com/ecopages/ecopages/commit/91d4ab317e32af041884d6f5974a39a99c654a44), [`5154741`](https://github.com/ecopages/ecopages/commit/5154741877b187d642054cee0041f4e4822a6d90), [`02cabb3`](https://github.com/ecopages/ecopages/commit/02cabb34878c9e12ecd50403942d9866d0c0b2d2), [`5591a8e`](https://github.com/ecopages/ecopages/commit/5591a8e0d2993d13081f309c37b324652fd5aedb), [`e764aff`](https://github.com/ecopages/ecopages/commit/e764aff246f89b9424782f35d9b41f0894f3b259), [`91bae98`](https://github.com/ecopages/ecopages/commit/91bae984383028a47488f555295e885d5536013e), [`6981602`](https://github.com/ecopages/ecopages/commit/6981602fa40b18c7e19d43843b7e3bfd307d36ca), [`0dcaf82`](https://github.com/ecopages/ecopages/commit/0dcaf826a3efb6f32523a3f37b4f8fca98271d17), [`f6b61cd`](https://github.com/ecopages/ecopages/commit/f6b61cd057e1d7d0cd18a6a4b9c418bd368ef3fc), [`179280d`](https://github.com/ecopages/ecopages/commit/179280d8ad3bd69e48de2dfdfb16f61697b5bc09), [`b2e38a7`](https://github.com/ecopages/ecopages/commit/b2e38a7a7220f59b362337cc09c87b9bbc52b227), [`047fd7c`](https://github.com/ecopages/ecopages/commit/047fd7c826209bacba6d74fc0b071938906bea69), [`6347a2e`](https://github.com/ecopages/ecopages/commit/6347a2e3987897050163a4153978ebe958451805), [`f6ecb96`](https://github.com/ecopages/ecopages/commit/f6ecb96c130068dbf4d6d58b954c97f1cbcd576b), [`3dcd9e1`](https://github.com/ecopages/ecopages/commit/3dcd9e13aec939a6c41ad556160c603886d490dc), [`bb739fb`](https://github.com/ecopages/ecopages/commit/bb739fb350dad7f85d0ef378222faa185a484b6a), [`94e71f9`](https://github.com/ecopages/ecopages/commit/94e71f97499ee25e59fa2f70ca79b7d722316ebd), [`489d085`](https://github.com/ecopages/ecopages/commit/489d085d3e987c0d6912f5d5c309223a396d665a), [`c2e3ea6`](https://github.com/ecopages/ecopages/commit/c2e3ea6f6d6fda5bead8d588af1eadfd85aa3562), [`2ba428d`](https://github.com/ecopages/ecopages/commit/2ba428d2279fc33382b5f968f1b19e8f0532c4d6), [`448c73b`](https://github.com/ecopages/ecopages/commit/448c73b6ce47f9aa428b360cd2823313b80c54ff), [`03811a8`](https://github.com/ecopages/ecopages/commit/03811a82b7a94023be9f76ff1fbef790623a5c7b), [`3fe7e0e`](https://github.com/ecopages/ecopages/commit/3fe7e0e2b5d0bcc31d096a94de4742944008ec57), [`e763c8a`](https://github.com/ecopages/ecopages/commit/e763c8acdbb8812b3de9122e8f95f948ba088077), [`68c67f4`](https://github.com/ecopages/ecopages/commit/68c67f46139d032691a61b1823fd6e16ce62dadf), [`9007d90`](https://github.com/ecopages/ecopages/commit/9007d90d11af19c73c0ff555daaca54d075220ed), [`99942db`](https://github.com/ecopages/ecopages/commit/99942db5cd64578bcfc069936f90e70fd40ff040), [`71807bc`](https://github.com/ecopages/ecopages/commit/71807bc00f8e1d2e17415ed7da3daadd622e61f5), [`e425ae7`](https://github.com/ecopages/ecopages/commit/e425ae7c23857c641b910ccfadd1db28b23207bf), [`8ec100d`](https://github.com/ecopages/ecopages/commit/8ec100ddd67fdf188f0dfbd296fa648a2540a564), [`1c22c14`](https://github.com/ecopages/ecopages/commit/1c22c143d75f97c3f0aeee2efd2928d51f446bf8), [`523f7bf`](https://github.com/ecopages/ecopages/commit/523f7bf4f9f88ff86e632e83176c54eddd972a0c), [`ade935e`](https://github.com/ecopages/ecopages/commit/ade935ea3382555463076f1fc669c0e15416346b), [`d4071ae`](https://github.com/ecopages/ecopages/commit/d4071ae7761c572dde4b1374a1451f9c960f7d08), [`e49c5a0`](https://github.com/ecopages/ecopages/commit/e49c5a084e4cb9a26841392c5792148f8dcb6236), [`93e4181`](https://github.com/ecopages/ecopages/commit/93e4181d8d6c7dd6b30c4961ced89a49f56edaa3), [`42ea6ce`](https://github.com/ecopages/ecopages/commit/42ea6cefc215407ac701bb8489b1e5ea70eab4ef), [`016aaa4`](https://github.com/ecopages/ecopages/commit/016aaa40c9249cc62600dc9971e4a9391549ff01), [`be9e2b8`](https://github.com/ecopages/ecopages/commit/be9e2b8e4c94ae3f216196f7757db82cf3f21079), [`6347a2e`](https://github.com/ecopages/ecopages/commit/6347a2e3987897050163a4153978ebe958451805), [`ec964ff`](https://github.com/ecopages/ecopages/commit/ec964ff3816c1af6a18de2d48d2ddd07a59cf6ec), [`a75873f`](https://github.com/ecopages/ecopages/commit/a75873fb393fe9824fb3a0724a1632db1b173107), [`e223705`](https://github.com/ecopages/ecopages/commit/e2237055266ecf80cc2542c796373a0965bcdf01), [`8d51b62`](https://github.com/ecopages/ecopages/commit/8d51b626502116bcafcd12847ba2396f4f23284b), [`ba1ea3e`](https://github.com/ecopages/ecopages/commit/ba1ea3e48625e7a3301b7c73477583093140ecfc), [`acf7f6f`](https://github.com/ecopages/ecopages/commit/acf7f6f7d957267d9e0c1395ffa42beec7be05b8), [`7584104`](https://github.com/ecopages/ecopages/commit/758410475642f563230f5555df006432c1099f4b), [`9007d90`](https://github.com/ecopages/ecopages/commit/9007d90d11af19c73c0ff555daaca54d075220ed), [`2dac476`](https://github.com/ecopages/ecopages/commit/2dac476e2fa31c0b900eb43f5385d5100fcf1cf8), [`81a7631`](https://github.com/ecopages/ecopages/commit/81a76314a5d7b6029fd5fcc66759f1dab4466eae), [`dffb625`](https://github.com/ecopages/ecopages/commit/dffb62566dcbb0bfe253a8f5d149ca441a91b7c7), [`d7dfecd`](https://github.com/ecopages/ecopages/commit/d7dfecd753524c9bbf30c9f7dcb9684e2069dc90), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`68ba728`](https://github.com/ecopages/ecopages/commit/68ba7284ba529452e75ca0c6cf606f4b68583e67), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`68ba728`](https://github.com/ecopages/ecopages/commit/68ba7284ba529452e75ca0c6cf606f4b68583e67), [`02f388b`](https://github.com/ecopages/ecopages/commit/02f388b8f6ff0166fded32cbaa3e0c268d5621f0), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`f5fb152`](https://github.com/ecopages/ecopages/commit/f5fb1524523b6e07109bd95d13d4e0ff1d58d632)]:
    - @ecopages/core@0.18.0
    - @ecopages/browser-router@0.18.0
    - @ecopages/content-processor@0.18.0
    - @ecopages/ecopages-jsx@0.18.0
    - @ecopages/mdx@0.18.0
    - @ecopages/file-system@0.18.0

## 0.17.1

### Patch Changes

- Updated dependencies [[`8f20ec4`](https://github.com/ecopages/ecopages/commit/8f20ec4287f240a305e06fb2b920587fb69797eb)]:
    - @ecopages/core@0.17.1
    - @ecopages/browser-router@0.17.1
    - @ecopages/ecopages-jsx@0.17.1
    - @ecopages/mdx@0.17.1
    - @ecopages/content-processor@0.17.1
    - @ecopages/file-system@0.17.1

## 0.17.0

### Minor Changes

- [#1583](https://github.com/ecopages/ecopages/pull/1583) [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781) Thanks [@andeeplus](https://github.com/andeeplus)! - Require `@ecopages/radiant-ui` 0.10, whose sidebar drawer on small screens keeps focus inside, closes on Escape and turns the page behind it off. It needs `@ecopages/jsx` and `@ecopages/radiant` 0.16.3 or later, which the peer ranges now ask for. Update `@ecopages/radiant-ui` to `^0.10.0`, and `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` to `^0.16.3`. If your docs layout has a custom `header` with a `RuiSidebarTrigger` of its own, add `data-modal-keep` to the one that closes the drawer; `DocsSidebarTriggers` has it.

- [#1593](https://github.com/ecopages/ecopages/pull/1593) [`d9d6832`](https://github.com/ecopages/ecopages/commit/d9d683288377722fd7579a6ab4ceb1a26f66b101) Thanks [@andeeplus](https://github.com/andeeplus)! - Put each Markdown table in `<div class="docs-table-scroll" tabindex="0" role="group">`, named after the heading above it. The table fills the article, and the element around it scrolls sideways when the table is wider than the page and can be reached with the keyboard.

    Every docs site gets this markup, so check your `table` styles. If they make the table itself scroll, as the `prose.css` of the docs starter did, change two rules:

    - On `table`, remove `block` and `overflow-x-auto` (`display: block`, `overflow-x: auto`). Until you do, the table still scrolls by itself, its rows do not fill a wide page, and the new tab stop does nothing.
    - Move the margin, the border, the rounded corners and the ring from `table` to `.docs-table-scroll`.

    The kit wraps Markdown tables only. A `<table>` written as JSX no longer scrolls once `overflow-x-auto` is gone: put it in `<div class="docs-table-scroll" tabindex="0" role="group" aria-label="...">` yourself. If a rehype plugin or a component of your site already wraps tables, remove it, or each table gets two wrappers.

### Patch Changes

- [#1593](https://github.com/ecopages/ecopages/pull/1593) [`8fb6f71`](https://github.com/ecopages/ecopages/commit/8fb6f71bce0b787a6273e9f39ee0397abe6363bb) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the stray marker the docs sidebar showed, away from any link, on the landing page of a section, and give the text of the error pages and the muted text of diagrams more contrast.

- [#1583](https://github.com/ecopages/ecopages/pull/1583) [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781) Thanks [@andeeplus](https://github.com/andeeplus)! - Update dependencies, with security fixes in `ws` (`@ecopages/core`) and `sharp` (`@ecopages/image-processor`).
- Updated dependencies [[`cccf6bd`](https://github.com/ecopages/ecopages/commit/cccf6bdf6b92b008c275faae35314f950114cc92), [`242bbcb`](https://github.com/ecopages/ecopages/commit/242bbcb9bb896d353c101141dcbdfebd708f0759), [`39dbeff`](https://github.com/ecopages/ecopages/commit/39dbeff2f4744d98f57cf7f483456b1219f59b40), [`b8f2f39`](https://github.com/ecopages/ecopages/commit/b8f2f39424c1a9c002626b4a4e377f02f79ef08c), [`53e597f`](https://github.com/ecopages/ecopages/commit/53e597f5fddb48f76ce4a24c82840e389f8753aa), [`72acfe9`](https://github.com/ecopages/ecopages/commit/72acfe9511b0909d0ca9b79bce6b388ee7c5df67), [`9314bb3`](https://github.com/ecopages/ecopages/commit/9314bb39824863bb11e44da25fa3b8caf24116e1), [`3bdaa69`](https://github.com/ecopages/ecopages/commit/3bdaa6903e916dafa6b61b286295eb5a0876f397), [`cb6fd5c`](https://github.com/ecopages/ecopages/commit/cb6fd5c7f31fabdbd04aa0e4be61164e0651ee0f), [`c754fec`](https://github.com/ecopages/ecopages/commit/c754fec07d80e7320b35e73e379ab7a9b1a99421), [`6fe9b5c`](https://github.com/ecopages/ecopages/commit/6fe9b5c0bd348f80a86833e7177dfa7d1703cb1a), [`483683c`](https://github.com/ecopages/ecopages/commit/483683c378f7c74c210f4b5b6f8f71c95d7b5916), [`c4a7e19`](https://github.com/ecopages/ecopages/commit/c4a7e19399289b02b35c03f89207a94c0d284826), [`faffd35`](https://github.com/ecopages/ecopages/commit/faffd35acb4a24609ebc04ebfdcdf624cfab245f), [`753a950`](https://github.com/ecopages/ecopages/commit/753a950e14effc64358734a97c954ba3e07b0891), [`7128cdf`](https://github.com/ecopages/ecopages/commit/7128cdf153ac7a50eb96f7fda18b268a3fb35357), [`f159089`](https://github.com/ecopages/ecopages/commit/f159089bed147bb5d4b1ecadd7b3b40c0acf26aa), [`57068a0`](https://github.com/ecopages/ecopages/commit/57068a0ec1e35d344c7c573e0d951e858b12a321), [`4c8df5a`](https://github.com/ecopages/ecopages/commit/4c8df5a20d40b74037d4bfcdef9868a26c9f7d9f), [`1d1e504`](https://github.com/ecopages/ecopages/commit/1d1e504f005a9e995dfd0bb1173a3ab15309f451), [`3217630`](https://github.com/ecopages/ecopages/commit/3217630c5464b955690bb1cd11a8b07735d0f183), [`18e2084`](https://github.com/ecopages/ecopages/commit/18e208488861368225cbc53a91056b2a4d33b937), [`f9eabdd`](https://github.com/ecopages/ecopages/commit/f9eabdd3e1bd964d224309f1a515cfcb060a4c4f), [`26878dc`](https://github.com/ecopages/ecopages/commit/26878dc1bfb61c05f97153fb0ee520dba4266822), [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781), [`11c0bc8`](https://github.com/ecopages/ecopages/commit/11c0bc82567eb1748dacde708f1b86fe363157c6)]:
    - @ecopages/core@0.17.0
    - @ecopages/browser-router@0.17.0
    - @ecopages/file-system@0.17.0
    - @ecopages/mdx@0.17.0
    - @ecopages/content-processor@0.17.0
    - @ecopages/ecopages-jsx@0.17.0

## 0.16.2

### Patch Changes

- Updated dependencies [[`434db87`](https://github.com/ecopages/ecopages/commit/434db87be64dc6e3e762ea79898457667dbb7b1d)]:
    - @ecopages/core@0.16.2
    - @ecopages/browser-router@0.16.2
    - @ecopages/ecopages-jsx@0.16.2
    - @ecopages/mdx@0.16.2
    - @ecopages/content-processor@0.16.2
    - @ecopages/file-system@0.16.2

## 0.16.1

### Patch Changes

- Updated dependencies [[`3f38d67`](https://github.com/ecopages/ecopages/commit/3f38d672408a207617d4fd875f101bfacdacbad6)]:
    - @ecopages/core@0.16.1
    - @ecopages/content-processor@0.16.1
    - @ecopages/mdx@0.16.1
    - @ecopages/browser-router@0.16.1
    - @ecopages/ecopages-jsx@0.16.1
    - @ecopages/file-system@0.16.1

## 0.16.0

### Patch Changes

- Updated dependencies [[`69a6d14`](https://github.com/ecopages/ecopages/commit/69a6d1440ebddc137f504a8ddef28e83b8b76b94), [`dd019ee`](https://github.com/ecopages/ecopages/commit/dd019ee35595a63c8c4680e0655d048174163f0a), [`5d57318`](https://github.com/ecopages/ecopages/commit/5d57318fc02d2189da9282b2e54ff2836ee4c933), [`1a8f72e`](https://github.com/ecopages/ecopages/commit/1a8f72ebdac3fb0370938dd46d89a64a83a10e8f), [`ecffedd`](https://github.com/ecopages/ecopages/commit/ecffedd2873b555e6e1a50454bed2c1d282a93aa), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`2ab86fc`](https://github.com/ecopages/ecopages/commit/2ab86fc67549208d113b1add1a6f62db281ae5bd), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`d576ad0`](https://github.com/ecopages/ecopages/commit/d576ad0784bbfd12f1aff930f10d9058f2a95a2b), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`4cd1320`](https://github.com/ecopages/ecopages/commit/4cd1320dc5e995fc57c45157159b313195b1f900), [`aa33dd2`](https://github.com/ecopages/ecopages/commit/aa33dd2f70770e5d553672fe4078aeef3d38da70), [`0db8e5c`](https://github.com/ecopages/ecopages/commit/0db8e5c5c1e14a6add463f51b1f1626d3e0cc07e), [`dd07d46`](https://github.com/ecopages/ecopages/commit/dd07d4679f122b759f830f516717defbac40d8ea)]:
    - @ecopages/core@0.16.0
    - @ecopages/ecopages-jsx@0.16.0
    - @ecopages/browser-router@0.16.0
    - @ecopages/content-processor@0.16.0
    - @ecopages/mdx@0.16.0
    - @ecopages/file-system@0.16.0

## 0.15.1

### Patch Changes

- Updated dependencies [[`11dea2e`](https://github.com/ecopages/ecopages/commit/11dea2e32828f8efa582c78133bfb4e096befbc1)]:
    - @ecopages/core@0.15.1
    - @ecopages/file-system@0.15.1
    - @ecopages/browser-router@0.15.1
    - @ecopages/ecopages-jsx@0.15.1
    - @ecopages/mdx@0.15.1
    - @ecopages/content-processor@0.15.1

## 0.15.0

### Minor Changes

- [#1508](https://github.com/ecopages/ecopages/pull/1508) [`4d5ca28`](https://github.com/ecopages/ecopages/commit/4d5ca28d437ecfe302298356088a565a0ba5b496) Thanks [@andeeplus](https://github.com/andeeplus)! - Breaking, acceptable before 1.0: `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` 0.16 are required, and `@ecopages/radiant-ui` 0.9 with docs-kit. Upgrade them, `@ecopages/radiant-themes` (0.9) and the Ecopages packages in one install (with npm, delete `node_modules` and `package-lock.json` first), and check Radiant's 0.16 release notes: an `on:*` handler now listens on its own element.

- [#1508](https://github.com/ecopages/ecopages/pull/1508) [`8b961a2`](https://github.com/ecopages/ecopages/commit/8b961a2acadeaf81a73f9f2277d6deba6af6fb38) Thanks [@andeeplus](https://github.com/andeeplus)! - Breaking, acceptable before 1.0: `copyTextToClipboard` takes only the text, so drop its second argument; without the Clipboard API it now gives focus back to whatever had it just before the copy, including an element in an open shadow root. Copy for LLM keeps keyboard focus while it copies: its button is `aria-disabled` instead of `disabled` meanwhile.

### Patch Changes

- Updated dependencies [[`4d5ca28`](https://github.com/ecopages/ecopages/commit/4d5ca28d437ecfe302298356088a565a0ba5b496)]:
    - @ecopages/ecopages-jsx@0.15.0
    - @ecopages/core@0.15.0
    - @ecopages/browser-router@0.15.0
    - @ecopages/mdx@0.15.0
    - @ecopages/content-processor@0.15.0
    - @ecopages/file-system@0.15.0

## 0.14.1

### Patch Changes

- [#1505](https://github.com/ecopages/ecopages/pull/1505) [`7ee05c9`](https://github.com/ecopages/ecopages/commit/7ee05c91d5938502fc8ea5c8408d96eac45dec74) Thanks [@andeeplus](https://github.com/andeeplus)! - The base layout's `<main>` and the site footer are now as wide as the header (`--docs-container`, 90rem by default) instead of 80rem, and the footer takes the header's 2rem side padding from 48rem up.
- Updated dependencies [[`e84cde4`](https://github.com/ecopages/ecopages/commit/e84cde43d269c3cdd57185e29591ef83098377ee)]:
    - @ecopages/core@0.14.1
    - @ecopages/browser-router@0.14.1
    - @ecopages/ecopages-jsx@0.14.1
    - @ecopages/mdx@0.14.1
    - @ecopages/content-processor@0.14.1
    - @ecopages/file-system@0.14.1

## 0.14.0

### Minor Changes

- [#1501](https://github.com/ecopages/ecopages/pull/1501) [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01) Thanks [@andeeplus](https://github.com/andeeplus)! - A docs-kit site can write a Markdown twin of its home page at `/index.md`, for agents: set `features.homeTwin: true` and add the route file `src/pages/index.md.file.ts` with `export default homeTwinFile(docs, entries)`. `ecopages dev` and `ecopages start` then answer a request for `/` that prefers `text/markdown` with it, and the home page's head advertises it as the Markdown alternate. It is off by default, so an existing site needs no change; the docs-starter and llm-wiki templates turn it on.

    `site.organization` also takes `telephone`, `address` (a `PostalAddress`) and `contactPoint`, rendered in the `Organization` JSON-LD. The docs layout and the header are 90rem wide by default; set `--docs-container` to change it. The docs-starter ships `/about`, `/contact` and `/privacy` pages to edit.

### Patch Changes

- Updated dependencies [[`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01)]:
    - @ecopages/core@0.14.0
    - @ecopages/ecopages-jsx@0.14.0
    - @ecopages/browser-router@0.14.0
    - @ecopages/mdx@0.14.0
    - @ecopages/content-processor@0.14.0
    - @ecopages/file-system@0.14.0

## 0.13.1

### Patch Changes

- [#1478](https://github.com/ecopages/ecopages/pull/1478) [`5ab7364`](https://github.com/ecopages/ecopages/commit/5ab7364a50191b42ca372ced7c9a1eb278d46d33) Thanks [@andeeplus](https://github.com/andeeplus)! - `withDocs()` reads the site's `basePath` with core's rule, so a snapshot of the `versions` feature normalizes and rejects a `basePath` exactly as core does. `@ecopages/core/integration` exports `normalizeBasePath()` for a config wrapper that runs before `createApp()`.

- [#1478](https://github.com/ecopages/ecopages/pull/1478) [`b5c3b2a`](https://github.com/ecopages/ecopages/commit/b5c3b2a170f24af019fed749ae06bfd852bb06f7) Thanks [@andeeplus](https://github.com/andeeplus)! - A root-relative `site.nav` href, `site.organization.url` and `site.trust` link to a Page is spelled as the Page is addressed, as MDX links are: `nav: [{ label: 'Themes', href: '/themes' }]` links `/themes/`, so a header link needs no trailing slash of its own.

- [#1483](https://github.com/ecopages/ecopages/pull/1483) [`c9235a8`](https://github.com/ecopages/ecopages/commit/c9235a84c10b2cfbac0d808f14bdcc9ed6fd5cba) Thanks [@andeeplus](https://github.com/andeeplus)! - - A static export fails, naming both, when a Page or an `app.static()` route would replace a file of `public/`, the `robots.txt` the config writes or the sitemap file, instead of silently keeping the Page's file.
    - A file you ship in `public/` replaces the default `robots.txt` (no `robotsTxt` set) and the built-in 404 and 500 pages, in the build and in dev, preview and start. A `robots.txt` Page or `app.static('/robots.txt')` route does too, instead of failing naming a `robotsTxt` setting you never made. When you also configured that output (`robotsTxt`, an enabled sitemap, or your own error page), the build fails naming both sources.
    - docs-kit percent-encodes each segment of a page's slug into the URLs it writes, so a docs file named `c# intro.mdx` or `100%.mdx` links to its page instead of to a fragment or a broken escape. The Params its routes list stay decoded.

- [#1478](https://github.com/ecopages/ecopages/pull/1478) [`1422b5d`](https://github.com/ecopages/ecopages/commit/1422b5d966b649267d91330971eeac7588119768) Thanks [@andeeplus](https://github.com/andeeplus)! - `build.pageFormat`, added in 0.13.0, is removed: every Page is written as `<page>/index.html` and addressed as `/<page>/`. A config that still sets it fails with an error naming it. `toPagePath()` no longer reads a build define or process state, so it also works in a browser test that has none. Everything 0.13.0 added for the option goes with it:

    - the `PageFormat` type, exported from `@ecopages/core`;
    - `formatPagePath()`, exported from `@ecopages/core/integration`; use `toPagePath()`;
    - `build` on the public `EcoPagesAppConfig`, which held only `pageFormat`;
    - the `pageFormat` option of `remarkBasePathLinks()` and `contentLinkUrl()` from `@ecopages/mdx/core/base-path-links`, and of the MDX loader plugin options of `@ecopages/mdx`, `@ecopages/react` and `@ecopages/ecopages-jsx` (`createMdxLoaderPlugin()`); a Page link is always spelled with a trailing slash.

- Updated dependencies [[`5ab7364`](https://github.com/ecopages/ecopages/commit/5ab7364a50191b42ca372ced7c9a1eb278d46d33), [`c9235a8`](https://github.com/ecopages/ecopages/commit/c9235a84c10b2cfbac0d808f14bdcc9ed6fd5cba), [`34d5468`](https://github.com/ecopages/ecopages/commit/34d54689b5e2e62c566a42b67d0652403c42fc71), [`1bb5481`](https://github.com/ecopages/ecopages/commit/1bb548155c3accf68de9591f76f958f96b7bdfd9), [`1422b5d`](https://github.com/ecopages/ecopages/commit/1422b5d966b649267d91330971eeac7588119768)]:
    - @ecopages/core@0.13.1
    - @ecopages/mdx@0.13.1
    - @ecopages/ecopages-jsx@0.13.1
    - @ecopages/browser-router@0.13.1
    - @ecopages/content-processor@0.13.1
    - @ecopages/file-system@0.13.1

## 0.13.0

### Minor Changes

- [#1460](https://github.com/ecopages/ecopages/pull/1460) [`8583087`](https://github.com/ecopages/ecopages/commit/85830879363ecf0bcf313be75ee484de1dddc231) Thanks [@andeeplus](https://github.com/andeeplus)! - Spell every docs page URL in the app's `build.pageFormat`. `docs.urls.page()` now returns `/docs/guides/intro/` by default, and the sidebar, breadcrumbs, previous and next links, search records, the `llms.txt` links of a site without Markdown twins and the 404 page's link to the first page use it, so each links to the URL the build writes without a redirect. Markdown twins stay at `/docs/guides/intro.md`. To keep URLs without a trailing slash, set `build: { pageFormat: 'file' }` in `eco.config.ts`.

- [#1461](https://github.com/ecopages/ecopages/pull/1461) [`a1cdb77`](https://github.com/ecopages/ecopages/commit/a1cdb77628012404731c3ea135fca47c219a03ce) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `features.versions` to `defineDocs()`, off unless set: it keeps snapshots of earlier releases online beside the current docs. A build run with `ECOPAGES_DOCS_VERSION` set to a version id, or to `package` for the site's `package.json` version cut to its minor (or its major with `versions: { per: 'major' }`), is a snapshot served under `<basePath>/<id>`. A snapshot carries `noindex`, points its canonical links to the same page on the current docs and writes no sitemap, while its search index, `llms.txt` and Markdown twins link within it. Every page shows a version picker in the header, and an older snapshot shows a banner linking the current docs; both read `versions.json`, which the release workflow writes, in the browser, so a snapshot lists the releases made after it. `parseVersionsManifest()` validates that file, and the docs describe the release workflow. The canonical links, the links to the current docs and the picker's links are spelled in the app's `build.pageFormat`.

- [#1468](https://github.com/ecopages/ecopages/pull/1468) [`2a2b756`](https://github.com/ecopages/ecopages/commit/2a2b75699d0cd6492d0a479cd0dca7082481f49d) Thanks [@andeeplus](https://github.com/andeeplus)! - Spell root-relative Page links in MDX content in the app's `build.pageFormat`, as well as under its `basePath`. A Markdown link, link definition or literal JSX `<a href>` whose last path segment has no file extension, such as `[Routing](/docs/core/routing#paths)`, is written `/docs/core/routing/#paths` by default and `/docs/core/routing#paths` with `pageFormat: 'file'`, so it links the URL the build writes instead of one the server redirects. Images, links with a file extension (`/llms.txt`), absolute URLs, relative paths, fragments, JSX expressions and Component props are written as before. docs-kit Markdown twins and the Markdown its search index reads follow the same rule. `remarkBasePathLinks` from `@ecopages/mdx/core/base-path-links` applies the rule and takes an optional `pageFormat` beside `basePath`, `'directory'` when omitted; `contentLinkUrl()` there gives the URL it writes.

### Patch Changes

- Updated dependencies [[`4924107`](https://github.com/ecopages/ecopages/commit/4924107282d34ddb3c292762bc6834470898eb35), [`8583087`](https://github.com/ecopages/ecopages/commit/85830879363ecf0bcf313be75ee484de1dddc231), [`27a441b`](https://github.com/ecopages/ecopages/commit/27a441bb459062d76509674c24c39b24717f0884), [`2a2b756`](https://github.com/ecopages/ecopages/commit/2a2b75699d0cd6492d0a479cd0dca7082481f49d)]:
    - @ecopages/core@0.13.0
    - @ecopages/mdx@0.13.0
    - @ecopages/ecopages-jsx@0.13.0
    - @ecopages/browser-router@0.13.0
    - @ecopages/content-processor@0.13.0
    - @ecopages/file-system@0.13.0

## 0.12.3

### Patch Changes

- [#1466](https://github.com/ecopages/ecopages/pull/1466) [`a948499`](https://github.com/ecopages/ecopages/commit/a948499478b8392a14891557b3ecf41910b2a3fe) Thanks [@andeeplus](https://github.com/andeeplus)! - The search palette's overlay covers the whole viewport again. The site header's `backdrop-filter` made it the containing block of the palette's `position: fixed` dialog, which clipped the overlay to the header's height; the blur and translucent background now live on a `::before` pseudo-element of `.docs-site-header`.
- Updated dependencies []:
    - @ecopages/browser-router@0.12.3
    - @ecopages/core@0.12.3
    - @ecopages/file-system@0.12.3
    - @ecopages/ecopages-jsx@0.12.3
    - @ecopages/mdx@0.12.3
    - @ecopages/content-processor@0.12.3

## 0.12.2

### Patch Changes

- [#1462](https://github.com/ecopages/ecopages/pull/1462) [`6284b31`](https://github.com/ecopages/ecopages/commit/6284b312c2d21c722b6caa26f4f49b4e9976af6f) Thanks [@andeeplus](https://github.com/andeeplus)! - A docs section without `content/docs/<section>/index.mdx` no longer answers 404 at `<root>/<section>`: `docsPage()` serves a generated landing page there, listing the section's pages with their badges and descriptions, with a Markdown twin, a line in `llms.txt`, a search record and a sitemap entry. An authored `index.mdx` still replaces it.
- Updated dependencies [[`ac3628f`](https://github.com/ecopages/ecopages/commit/ac3628f4166a53d75e465a86d00851b9a52821bb)]:
    - @ecopages/core@0.12.2
    - @ecopages/browser-router@0.12.2
    - @ecopages/ecopages-jsx@0.12.2
    - @ecopages/mdx@0.12.2
    - @ecopages/content-processor@0.12.2
    - @ecopages/file-system@0.12.2

## 0.12.1

### Patch Changes

- [#1454](https://github.com/ecopages/ecopages/pull/1454) [`df29ab8`](https://github.com/ecopages/ecopages/commit/df29ab8df9f9487db242d809152fa2f47eb026d2) Thanks [@andeeplus](https://github.com/andeeplus)! - Export `slugifyHeadingText()` from `@ecopages/docs-kit/mdx`: the rule that turns a heading's text into the `id` the kit gives it at build, so a site can predict a fragment, such as in a test of its links, instead of copying the rule.

- [#1456](https://github.com/ecopages/ecopages/pull/1456) [`bd6b413`](https://github.com/ecopages/ecopages/commit/bd6b413987c54d1e62f9d076758c27dc4e776db5) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix root-relative links in MDX content ignoring `basePath`. A Markdown link or image such as `[llms.txt](/llms.txt)`, and the literal `href` of an `<a>` or `src` of an `<img>`, now gets the prefix when the page compiles, under every Integration that compiles MDX; a URL that already starts with the prefix, an absolute URL, a relative path and a fragment stay as written. A Docs kit Markdown twin links the same way as its page.
- Updated dependencies [[`e5c095a`](https://github.com/ecopages/ecopages/commit/e5c095a7bf49526806c256b7892ada92e20ba6df), [`7223b97`](https://github.com/ecopages/ecopages/commit/7223b979351b3138e116171b7922e51ed1cf696e), [`bd6b413`](https://github.com/ecopages/ecopages/commit/bd6b413987c54d1e62f9d076758c27dc4e776db5)]:
    - @ecopages/core@0.12.1
    - @ecopages/mdx@0.12.1
    - @ecopages/ecopages-jsx@0.12.1
    - @ecopages/browser-router@0.12.1
    - @ecopages/content-processor@0.12.1
    - @ecopages/file-system@0.12.1

## 0.12.0

### Minor Changes

- [#1448](https://github.com/ecopages/ecopages/pull/1448) [`ab3f1d4`](https://github.com/ecopages/ecopages/commit/ab3f1d4b43fb0623e43e14e7c0ef9bc801099687) Thanks [@andeeplus](https://github.com/andeeplus)! - Make docs sites agent-ready by default.

    - **Not-found twin.** The new `notFoundTwin` feature, on by default, writes `/404.md` from `notFoundTwinFile(docs, entries)`: a short Markdown page that links the first docs page in sidebar order (a section landing page when there is one), `/llms.txt` when that feature is on, the sitemap when the app writes one, and home. `ecopages dev` and `ecopages start` send it, at status 404, to a request for a missing page that prefers `text/markdown`. Because the feature is on by default, an existing site must add the route file `src/pages/404.md.file.ts`, `export default notFoundTwinFile(docs, entries)`, or set `features.notFoundTwin: false`: until then `ecopages build` and `ecopages dev` fail, naming the missing file. The HTML not-found page now links the sitemap too, when the app writes one; both read core's `appConfig.sitemapPath`, so they follow `sitemap.fileName` and the HTML page links it under `ecopages start` as well.
    - **Agent metadata.** Every page carries `<meta name="is-agentic-site-type" content="content">`; set `site.agenticSiteType` to `'business'`, `'app'` or `'store'`, or `false` to drop it. The opt-in `site.organization` adds `Organization` JSON-LD, and `site.trust` (`about`, `contact`, `privacy`, `terms`) adds a footer of trust links to both layouts and `rel="privacy-policy"` and `rel="terms-of-service"` links to the head.
    - **Agent skills.** `features.agentSkills: { skills }` serves each skill folder's Markdown under `/.well-known/agent-skills/<name>/` and writes the Agent Skills Discovery index `/.well-known/agent-skills/index.json`, with `agentSkillsIndexFile()` and `agentSkillFiles()`. As the Agent Skills specification requires, each folder is named after its skill's `name`; the build fails otherwise.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`5190dfd`](https://github.com/ecopages/ecopages/commit/5190dfd116f6709988ef2ffec6cf5cd3dc19dc91) Thanks [@andeeplus](https://github.com/andeeplus)! - The base layout's `<main>` (`.docs-base-layout__main`) no longer has padding, so a page outside the docs, such as a homepage, sets its own spacing. A page that relied on it adds its own, such as `padding: 2rem 1rem`, and `3rem 2rem` from 48rem up. Docs pages are unchanged.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`1a0bb6a`](https://github.com/ecopages/ecopages/commit/1a0bb6a5d62cbe001f99c95f1f103b06c704ad67) Thanks [@andeeplus](https://github.com/andeeplus)! - Show the file a fenced block names: ` ```ts title="eco.config.ts" ` renders the name in a bar above the code, as a `figcaption` with `data-rehype-pretty-code-title` that `shiki.css` styles. The Markdown twin keeps the title on its fence.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`cbe3295`](https://github.com/ecopages/ecopages/commit/cbe32951f3da08d4aafe460b2e6e69c108be76b0) Thanks [@andeeplus](https://github.com/andeeplus)! - Add the `colorScheme` option of `defineDocs()`: `storageKey`, `classes` and `attribute` choose how the colour scheme is saved and marked on `<html>`, and `queryKey` lets a link such as `?theme=dark` pick the scheme for the page it opens without saving it. The boot script and the theme toggle read the same options. `DOCS_COLOR_SCHEME_BOOT_SCRIPT` and `DOCS_COLOR_SCHEME_OPTIONS` are replaced by `docsColorSchemeBootScript(docs)`: declare `{ content: docsColorSchemeBootScript(docs) }` in the Html's scripts.

- [#1419](https://github.com/ecopages/ecopages/pull/1419) [`ed4799a`](https://github.com/ecopages/ecopages/commit/ed4799a3570e29a6bcc8ec2265d1556ee5b02b78) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `@ecopages/docs-kit`, the shared parts of an Ecopages documentation site.

    - **Config.** `defineDocs()` describes the site once, in a module that loads no build tooling: the `site` identity (title, description, logo, favicons, header and social links), the `sections` in sidebar order and the `features`. The collection defaults to `docs` in `content/docs` with the kit's frontmatter, which a `collection.schema` extends. The Markdown twin, `llms.txt`, search and heading anchors are on unless set to `false`; Mermaid is off unless `true`.
    - **App.** `withDocs(docs, config)` from `@ecopages/docs-kit/app` registers the Ecopages JSX Integration with the kit's MDX preset and the content processor, turns on the sitemap, takes `defaultMetadata` from `site`, and fails the build, naming the file, when a feature's route file is missing. `@ecopages/ecopages-jsx` and `@ecopages/jsx` are peer dependencies.
    - **Pages.** `docsPage(docs, content, server)` is the whole docs route and `docsErrorPage()` the 404 and 500 Pages.
    - **Html and layouts.** `DocsHtml`, `DocsHead` and `DocsSeo` write the head: favicons, canonical and Markdown alternate links, Open Graph, Twitter and breadcrumb JSON-LD. `docsBaseLayout()` and `docsLayout()` render the header, sidebar, breadcrumb, previous and next links and table of contents, with slots for the header, logo, search, banner, sidebar footer, page actions and the end of the article. `CodeTabs`, `CopyForLlm` and the colour-scheme toggle ship with them, and `DocsLayout` can take a second collection's sidebar. `docs.nav(entries)` and `buildDocsNav()` build a sidebar.
    - **Elements and CSS.** `@ecopages/docs-kit/elements` registers the custom elements the kit renders and `@ecopages/docs-kit/client` starts the client router, the copy buttons, heading anchors and search in the browser. `@ecopages/docs-kit/css/index.css` imports every kit stylesheet.
    - **Generated Files.** From `@ecopages/docs-kit/files`: `llmsTxtFile()` writes `/llms.txt` with a preamble from a Markdown file the site owns, `markdownTwinFile()` serves each page as Markdown at `/docs/<section>/<slug>.md`, and `searchIndexFile()` and `collectionSearchIndexFile()` write one search index per content collection, which `docsLayout()` loads with its `searchIndex` option. `extractDoc()` reads an MDX page into Markdown and sections.
    - **Search.** `<docs-search>` searches an index in the browser, with no server, on a `RuiCommandPalette` from `@ecopages/radiant-ui`, and opens a result through the client router. The index is MiniSearch's, behind a Search provider contract, so a server can answer from the same file.
    - **MDX preset and fonts.** `docsMdx(docs)` from `@ecopages/docs-kit/mdx` adds heading ids, Pierre highlighting and Mermaid, and `copyFontAssets()` copies Fontsource files into `public/`.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`aed7675`](https://github.com/ecopages/ecopages/commit/aed7675a5cd5cb01234bb00da177ae9919209136) Thanks [@andeeplus](https://github.com/andeeplus)! - A header link in `site.nav` takes `target` and `rel` (`rel` defaults to `noopener noreferrer` for `_blank`), an `icon` shown instead of its label, which becomes its accessible name, and `hideBelow` (`sm`, `md` or `lg`) to leave the header on narrower screens.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`64ab915`](https://github.com/ecopages/ecopages/commit/64ab915d4816039daa2c7e4341b9aeafe1820292) Thanks [@andeeplus](https://github.com/andeeplus)! - Add page badges. A page sets `badge: <key>` in its frontmatter to show a badge beside its sidebar link (beside its section title for a section landing page), above its article, in its search results and in its `llms.txt` link text. The kit has `experimental`, a warning with a flask icon, and `deprecated`, a danger; the new `badges` option of `defineDocs()` adds badges (`{ label, icon?, tone? }`, where `tone` is `neutral`, `info`, `success`, `warning` or `danger`), replaces a kit badge whole, icon included, or removes one with `false`, and a page naming a key no badge has fails the build. `docs.badges` holds `ResolvedDocsBadge`s, `docs.badge(key)` looks one up, marked `kit` for the kit's own, `DocsNavItem` carries the badge key, `SearchRecord` the label, and `DocsBadge` renders one. The search index version changes, so rebuild the site. Badge tones render as radiant-ui's badge variants, so `@ecopages/docs-kit` now needs `@ecopages/radiant-ui` 0.8.7 or later.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`06f1b82`](https://github.com/ecopages/ecopages/commit/06f1b82034c4de0c0ee93c9dbec93108fcb820bf) Thanks [@andeeplus](https://github.com/andeeplus)! - `docsPage()` takes a `dependencies` option, one set for every page or a function of the entry, merged after the entry's own, for the islands and Browser Scripts a page's MDX needs. `layout.component` renders a Layout of the site's own instead of the kit's docs layout, in `docsPage()` and in `docsErrorPage()`, where it can be the site's homepage Layout.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`fa15f8f`](https://github.com/ecopages/ecopages/commit/fa15f8f2f40e98b7b88b5ac762a679d8b7f6de21) Thanks [@andeeplus](https://github.com/andeeplus)! - `defineDocs({ root })` sets the Site Path the docs pages and their Markdown twins are served under: `/docs` by default, another prefix such as `/wiki`, or `/` for the site root. It is normalized, so `'wiki/'` and `'./wiki'` mean `/wiki` and `''` means `/`, and a `..` segment, a query or hash, or a URL with a scheme fails when the config loads. The route files move with it (`src/pages/<root>/[...slug]/index.tsx` and `<root>/[...slug].md.file.ts`); `llms.txt`, the search index and `/404.md` stay at the site root. `docs.root` gives the normalized value, and the `DOCS_ROOT` constant is removed.

    `defineDocs({ labels })` replaces the kit's fixed wording, such as the Docs breadcrumb, the search palette's label and placeholder and the sidebar's names, for a site whose content is not called docs; `DEFAULT_DOCS_LABELS` holds the defaults. `docsLayoutCrumbs()` now takes `docs` first, `DocsSidebarTriggers` takes `docs`, and `buildDocsCrumbs()` takes a `label` option. The not-found page's link to the first page now reads "Documentation index", as in `/404.md`.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`9979a92`](https://github.com/ecopages/ecopages/commit/9979a926eff0bbcdc5d670d891e535ccd7c12371) Thanks [@andeeplus](https://github.com/andeeplus)! - Add section landing pages: `content/docs/<section>/index.mdx` is served at `/docs/<section>` by the docs route, with its Markdown twin at `/docs/<section>.md`, search records under its section, and the first link of its section in `llms.txt`. The sidebar's section title links to it, the section crumb points to it, and the previous and next links reach it before the section's pages. `DocsNavSection` has an optional `landing` item, which `buildDocsNav()` fills from its new `isLanding` option; `isDocsLanding()` and `docsEntryPath()` are exported from `@ecopages/docs-kit/config`. A page with one slug segment still fails the build, and the message now names the landing page as an option.

- [#1449](https://github.com/ecopages/ecopages/pull/1449) [`2b1a4b7`](https://github.com/ecopages/ecopages/commit/2b1a4b73485b2f1e5e4ec283399ed8fab8652af2) Thanks [@andeeplus](https://github.com/andeeplus)! - Add the `toc` option to `docsLayout()` and `DocsLayout`: `headings` selects the headings the table of contents lists (`h2,h3` by default) and `exclude` leaves out those matching it or inside an element that does, `[data-toc-exclude]` by default, so a live demo's headings stay out of the list. `docsTocHeadingSelector()` builds the selector.

### Patch Changes

- Updated dependencies [[`7e99314`](https://github.com/ecopages/ecopages/commit/7e99314726ceef0f5f8441b88f9013e6cae670a4), [`e530bb8`](https://github.com/ecopages/ecopages/commit/e530bb87e2b9c0e341c71c0b34451b14971ee80e), [`9151f61`](https://github.com/ecopages/ecopages/commit/9151f61da8acefd709055da0d3588f0d310ef33c), [`ad54287`](https://github.com/ecopages/ecopages/commit/ad5428735f5629744252922762c2cedcd501e981), [`42a958c`](https://github.com/ecopages/ecopages/commit/42a958c4bcf3612d1b4e71a745ec12cabee48624), [`de9dc07`](https://github.com/ecopages/ecopages/commit/de9dc07360ca9503184c69515477ed049d4efb07), [`b781ccd`](https://github.com/ecopages/ecopages/commit/b781ccd2f678272cb9dd1e7c7a5b1250416cc9a6), [`80a3792`](https://github.com/ecopages/ecopages/commit/80a37921691f70cfee4f1600b66e662f47d3c5be), [`801a6ee`](https://github.com/ecopages/ecopages/commit/801a6eeec61c2030cfc61467b9c6ed06b023bf81), [`1389029`](https://github.com/ecopages/ecopages/commit/13890292fe364bb2f3529fdaa5fa3752ffa9d40f), [`7069844`](https://github.com/ecopages/ecopages/commit/7069844ece2696cc851d6bc72724251e11154ab9), [`7589e6b`](https://github.com/ecopages/ecopages/commit/7589e6b3ca746bc35cb41935f2245f2b3a84f491), [`4ec0ffd`](https://github.com/ecopages/ecopages/commit/4ec0ffd1e3c75e87cd117cba9bb786f3aebfa841), [`bedd43e`](https://github.com/ecopages/ecopages/commit/bedd43eb5efcd54a26abf6c138a6f0f296286e63), [`4b329c6`](https://github.com/ecopages/ecopages/commit/4b329c664f19ba724d73f50bb45b69cbf851413a), [`23c9069`](https://github.com/ecopages/ecopages/commit/23c9069545ddd0d0974d93928b50df63b661d759), [`4735982`](https://github.com/ecopages/ecopages/commit/4735982a288c241712431b6138ccbcb2710df423), [`849d559`](https://github.com/ecopages/ecopages/commit/849d5590ffe471a59a1e6089143b81df4a9d1345), [`de9dc07`](https://github.com/ecopages/ecopages/commit/de9dc07360ca9503184c69515477ed049d4efb07), [`c66b786`](https://github.com/ecopages/ecopages/commit/c66b7861634ddbc581491afddf61c0df9a8c7730), [`1e4fae0`](https://github.com/ecopages/ecopages/commit/1e4fae0280cb5a991276226d4264ebeb1126afbf)]:
    - @ecopages/core@0.12.0
    - @ecopages/browser-router@0.12.0
    - @ecopages/content-processor@0.12.0
    - @ecopages/ecopages-jsx@0.12.0
    - @ecopages/mdx@0.12.0
    - @ecopages/file-system@0.12.0
