# Changelog

## 0.19.0

### Minor Changes

- [#1766](https://github.com/ecopages/ecopages/pull/1766) [`6679894`](https://github.com/ecopages/ecopages/commit/6679894a30873ac680ddb1ba5c06cd2a7f71c95c) Thanks [@andeeplus](https://github.com/andeeplus)! - Require `@ecopages/radiant`, `@ecopages/jsx` and `@ecopages/signals` 0.18. Radiant 0.18 writes `this.$` bindings to the DOM in the host's update cycle instead of on every write, so a burst of writes costs one DOM write. Code that reads the DOM right after writing a bound value must first `await host.updateComplete`. Code that writes a node a binding owns, such as its text or an aria attribute, must pass the value through the binding instead, or the binding overwrites it.

### Patch Changes

- [#1738](https://github.com/ecopages/ecopages/pull/1738) [`6d0fe3a`](https://github.com/ecopages/ecopages/commit/6d0fe3a1b45a4fc8c137300c46a53cab7563f315) Thanks [@andeeplus](https://github.com/andeeplus)! - Follow the time limit and client disconnect of a render through core's `followRenderSignal()`, with no change in behaviour to expect.

- [#1743](https://github.com/ecopages/ecopages/pull/1743) [`2b6c54f`](https://github.com/ecopages/ecopages/commit/2b6c54fa17b5c43b626ebe424b9ba93a29cff2dc) Thanks [@andeeplus](https://github.com/andeeplus)! - Match `@ecopages/core`, which removes `canAttachAttributes` and checks for a single root element itself.
- Updated dependencies [[`2b6c54f`](https://github.com/ecopages/ecopages/commit/2b6c54fa17b5c43b626ebe424b9ba93a29cff2dc), [`b364f22`](https://github.com/ecopages/ecopages/commit/b364f22aa3b78bc190cbae5cae6a6ee5ed2c3245), [`6d0fe3a`](https://github.com/ecopages/ecopages/commit/6d0fe3a1b45a4fc8c137300c46a53cab7563f315), [`412b8d6`](https://github.com/ecopages/ecopages/commit/412b8d6742c3257002df094231c6ff1ed5c5c63c), [`b63fb77`](https://github.com/ecopages/ecopages/commit/b63fb776913b6962281664d66a167401c34db489), [`bab0fee`](https://github.com/ecopages/ecopages/commit/bab0feeba8932cb5f237f1d587b19c345f411627), [`e59df83`](https://github.com/ecopages/ecopages/commit/e59df833a828ade0ab212a0ea595baea0048aa2a), [`64e4f2f`](https://github.com/ecopages/ecopages/commit/64e4f2fa775fd08c71205e93ac9021709ed16796), [`381c1d6`](https://github.com/ecopages/ecopages/commit/381c1d635a97e6fc2976b74979226fdfeaa6f7fb), [`70fd503`](https://github.com/ecopages/ecopages/commit/70fd50373b999e02652b2750281595c77c55fa13), [`7e4c874`](https://github.com/ecopages/ecopages/commit/7e4c874b347b3c498f5af3b2d9f03ef9cbdd0c02), [`3716dc4`](https://github.com/ecopages/ecopages/commit/3716dc4b6839daca839cbc4018249705a8d5c492), [`74a2a61`](https://github.com/ecopages/ecopages/commit/74a2a616e1506d4513dc9a921d65d25d9f0da280), [`7cdd661`](https://github.com/ecopages/ecopages/commit/7cdd661f5e154e326315fb6e86e520e84ff6457d)]:
    - @ecopages/core@0.19.0
    - @ecopages/mdx@0.19.0
    - @ecopages/file-system@0.19.0

## 0.18.1

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.18.1
    - @ecopages/file-system@0.18.1
    - @ecopages/mdx@0.18.1

## 0.18.0

### Minor Changes

- [#1627](https://github.com/ecopages/ecopages/pull/1627) [`8ec100d`](https://github.com/ecopages/ecopages/commit/8ec100ddd67fdf188f0dfbd296fa648a2540a564) Thanks [@andeeplus](https://github.com/andeeplus)! - Require `@ecopages/jsx` and `@ecopages/radiant` 0.17, and `@ecopages/radiant-ui` 0.11 in `@ecopages/docs-kit`. Upgrade every `@ecopages/jsx`, `radiant`, `signals`, `radiant-ui` and `radiant-themes` of your app together, because an app that mixes versions gets two copies of `@ecopages/jsx`.

### Patch Changes

- [#1577](https://github.com/ecopages/ecopages/pull/1577) [`e764aff`](https://github.com/ecopages/ecopages/commit/e764aff246f89b9424782f35d9b41f0894f3b259) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `@ecopages/core/integration/browser-graph`, for an Integration that hydrates. `removeServerOnlyCode` removes server-only imports, the server-only options of `eco.page()` and the code only they used from a module before you compile it for the browser, and returns a source map. `createForeignBoundaryPlugin` replaces the Components of other Integrations that a browser module imports with a component of yours that keeps their server HTML.

    React uses both. Its browser modules now have source maps that lead back to the source as you wrote it. The build error for a foreign Component whose module changed while the build ran names the Integration as `react`.

    **Breaking:** `HmrStrategy` no longer has `ownsDevTransformEntrypoint`, which core never called. Answer `ownsModule(sourcePath, variant)` of your `DevTransformBundleContributor` instead.

- [#1647](https://github.com/ecopages/ecopages/pull/1647) [`047fd7c`](https://github.com/ecopages/ecopages/commit/047fd7c826209bacba6d74fc0b071938906bea69) Thanks [@andeeplus](https://github.com/andeeplus)! - A `lazy` script works on React and Solid Components, Layouts and Pages, whose content became `[object Object]` or failed the build, and on every Lit template. It keeps working on a `.lit.tsx` Component whose JSX returns a string of markup that starts with an element.

    - A lazy script with `on:visible` never loaded when its trigger was on the host of a React or Solid Island. The trigger is now on the element of the Component.
    - The trigger of a Page is on the Page, no longer also on its outer Layout.
    - A Component with a lazy script that renders only text keeps its text, and the server warns once with its file: its lazy scripts do not load without an element. The same holds for a Lit Component that returns a Component of another Integration by itself, outside a template.
    - A Component with a lazy script and a `<Suspense>` as its root fails on a Page with `stream: true`, with an error that names its file: put an element around it.
    - A React Html template with a lazy script that renders `<html>` through another component fails, with an error that names its file. Return `<html>` from the template itself.
    - The trigger is never on a `<style>`, `<script>`, `<link>`, `<meta>` or `<template>`, but on the first element after it. An empty `<template>` with an attribute, such as an `id`, still fails as the first element, since frameworks leave one where content is still to come.
    - After a client navigation between React Pages, the lazy scripts of the React Components on the new Page do not load, except of those the code of a server component renders. `ecopages dev` now names them in the browser console.
    - Integrations have a new optional renderer hook, `wrapContent(content, { tag, attributes })`, which returns what a Component rendered inside that element. It returns `content` itself when no wrapper works for it, as for text, and the server then warns that the lazy scripts need an element.

- [#1627](https://github.com/ecopages/ecopages/pull/1627) [`be9e2b8`](https://github.com/ecopages/ecopages/commit/be9e2b8e4c94ae3f216196f7757db82cf3f21079) Thanks [@andeeplus](https://github.com/andeeplus)! - The ids that Radiant's `createRenderId()` gives in a Page, its Layout and the Html template are the same each time a URL renders, so a rebuild without changes writes the same HTML. Before, only a Page with `stream: true` had this.
- Updated dependencies [[`b7ecd82`](https://github.com/ecopages/ecopages/commit/b7ecd82cc1550248fd96f6487d798143b19944a9), [`a4966c4`](https://github.com/ecopages/ecopages/commit/a4966c46477fea7b97ca61fd728dab856dfb7c61), [`7fd8df9`](https://github.com/ecopages/ecopages/commit/7fd8df973c5a334f8e8f498043a72dd49abbcfee), [`cf5f7bb`](https://github.com/ecopages/ecopages/commit/cf5f7bb5b7b158f4ed2cc8bb8587a6f7da47225c), [`bc06f97`](https://github.com/ecopages/ecopages/commit/bc06f97e46dce90712ccbfb4ecc8b0a181dc74d7), [`f55afde`](https://github.com/ecopages/ecopages/commit/f55afde90a4b7235cf7f0c1db0247adfabe1d949), [`fac9563`](https://github.com/ecopages/ecopages/commit/fac9563dd66f8f1ddeedf9ba692daf420af71b3c), [`9d1d8f9`](https://github.com/ecopages/ecopages/commit/9d1d8f908d167b9d15e35266f40eae380c97cf28), [`d73a733`](https://github.com/ecopages/ecopages/commit/d73a733bee990fff1029dfeaa85a486ff8b56046), [`400eb34`](https://github.com/ecopages/ecopages/commit/400eb34f4f4ad9f59ae1d2d44a77a006b49184de), [`1c7af0f`](https://github.com/ecopages/ecopages/commit/1c7af0f957eda1fad6dd6ffad15514278f49e493), [`0a0bd18`](https://github.com/ecopages/ecopages/commit/0a0bd1810fa6dcec5af1c47eaf63f295beb98592), [`bf027b2`](https://github.com/ecopages/ecopages/commit/bf027b20d2f22cfbd8249cad2dd11b6a58d60acc), [`5173ac4`](https://github.com/ecopages/ecopages/commit/5173ac4c2e4a1e9bc2280db25d7a6996db38f7d9), [`8f20ec4`](https://github.com/ecopages/ecopages/commit/8f20ec4287f240a305e06fb2b920587fb69797eb), [`01a2bb6`](https://github.com/ecopages/ecopages/commit/01a2bb619226d1f35e424af567592c918467d729), [`90dab0e`](https://github.com/ecopages/ecopages/commit/90dab0e38ccd8e9fef5eb833376161453d60f6eb), [`bd5e290`](https://github.com/ecopages/ecopages/commit/bd5e29007198e087863b5ef83fa0dde4872879cf), [`e3665e8`](https://github.com/ecopages/ecopages/commit/e3665e8c54f47c0041145483e0072c2dfd9d03f9), [`271cb19`](https://github.com/ecopages/ecopages/commit/271cb1963539faf0fb39e42dcf8a3a7eeea02985), [`9df0065`](https://github.com/ecopages/ecopages/commit/9df0065999a56cff3a43c351b780c19f6be38d36), [`ef34709`](https://github.com/ecopages/ecopages/commit/ef3470944b28705ff205febe30456e5d4ce16257), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`cde62f5`](https://github.com/ecopages/ecopages/commit/cde62f559cc35b1709f6b3ad5666f9db17682b89), [`91d4ab3`](https://github.com/ecopages/ecopages/commit/91d4ab317e32af041884d6f5974a39a99c654a44), [`5154741`](https://github.com/ecopages/ecopages/commit/5154741877b187d642054cee0041f4e4822a6d90), [`02cabb3`](https://github.com/ecopages/ecopages/commit/02cabb34878c9e12ecd50403942d9866d0c0b2d2), [`5591a8e`](https://github.com/ecopages/ecopages/commit/5591a8e0d2993d13081f309c37b324652fd5aedb), [`e764aff`](https://github.com/ecopages/ecopages/commit/e764aff246f89b9424782f35d9b41f0894f3b259), [`91bae98`](https://github.com/ecopages/ecopages/commit/91bae984383028a47488f555295e885d5536013e), [`6981602`](https://github.com/ecopages/ecopages/commit/6981602fa40b18c7e19d43843b7e3bfd307d36ca), [`0dcaf82`](https://github.com/ecopages/ecopages/commit/0dcaf826a3efb6f32523a3f37b4f8fca98271d17), [`f6b61cd`](https://github.com/ecopages/ecopages/commit/f6b61cd057e1d7d0cd18a6a4b9c418bd368ef3fc), [`179280d`](https://github.com/ecopages/ecopages/commit/179280d8ad3bd69e48de2dfdfb16f61697b5bc09), [`b2e38a7`](https://github.com/ecopages/ecopages/commit/b2e38a7a7220f59b362337cc09c87b9bbc52b227), [`047fd7c`](https://github.com/ecopages/ecopages/commit/047fd7c826209bacba6d74fc0b071938906bea69), [`6347a2e`](https://github.com/ecopages/ecopages/commit/6347a2e3987897050163a4153978ebe958451805), [`f6ecb96`](https://github.com/ecopages/ecopages/commit/f6ecb96c130068dbf4d6d58b954c97f1cbcd576b), [`3dcd9e1`](https://github.com/ecopages/ecopages/commit/3dcd9e13aec939a6c41ad556160c603886d490dc), [`bb739fb`](https://github.com/ecopages/ecopages/commit/bb739fb350dad7f85d0ef378222faa185a484b6a), [`94e71f9`](https://github.com/ecopages/ecopages/commit/94e71f97499ee25e59fa2f70ca79b7d722316ebd), [`489d085`](https://github.com/ecopages/ecopages/commit/489d085d3e987c0d6912f5d5c309223a396d665a), [`c2e3ea6`](https://github.com/ecopages/ecopages/commit/c2e3ea6f6d6fda5bead8d588af1eadfd85aa3562), [`2ba428d`](https://github.com/ecopages/ecopages/commit/2ba428d2279fc33382b5f968f1b19e8f0532c4d6), [`448c73b`](https://github.com/ecopages/ecopages/commit/448c73b6ce47f9aa428b360cd2823313b80c54ff), [`03811a8`](https://github.com/ecopages/ecopages/commit/03811a82b7a94023be9f76ff1fbef790623a5c7b), [`3fe7e0e`](https://github.com/ecopages/ecopages/commit/3fe7e0e2b5d0bcc31d096a94de4742944008ec57), [`e763c8a`](https://github.com/ecopages/ecopages/commit/e763c8acdbb8812b3de9122e8f95f948ba088077), [`68c67f4`](https://github.com/ecopages/ecopages/commit/68c67f46139d032691a61b1823fd6e16ce62dadf), [`99942db`](https://github.com/ecopages/ecopages/commit/99942db5cd64578bcfc069936f90e70fd40ff040), [`71807bc`](https://github.com/ecopages/ecopages/commit/71807bc00f8e1d2e17415ed7da3daadd622e61f5), [`e425ae7`](https://github.com/ecopages/ecopages/commit/e425ae7c23857c641b910ccfadd1db28b23207bf), [`1c22c14`](https://github.com/ecopages/ecopages/commit/1c22c143d75f97c3f0aeee2efd2928d51f446bf8), [`523f7bf`](https://github.com/ecopages/ecopages/commit/523f7bf4f9f88ff86e632e83176c54eddd972a0c), [`ade935e`](https://github.com/ecopages/ecopages/commit/ade935ea3382555463076f1fc669c0e15416346b), [`d4071ae`](https://github.com/ecopages/ecopages/commit/d4071ae7761c572dde4b1374a1451f9c960f7d08), [`e49c5a0`](https://github.com/ecopages/ecopages/commit/e49c5a084e4cb9a26841392c5792148f8dcb6236), [`93e4181`](https://github.com/ecopages/ecopages/commit/93e4181d8d6c7dd6b30c4961ced89a49f56edaa3), [`42ea6ce`](https://github.com/ecopages/ecopages/commit/42ea6cefc215407ac701bb8489b1e5ea70eab4ef), [`016aaa4`](https://github.com/ecopages/ecopages/commit/016aaa40c9249cc62600dc9971e4a9391549ff01), [`6347a2e`](https://github.com/ecopages/ecopages/commit/6347a2e3987897050163a4153978ebe958451805), [`ec964ff`](https://github.com/ecopages/ecopages/commit/ec964ff3816c1af6a18de2d48d2ddd07a59cf6ec), [`a75873f`](https://github.com/ecopages/ecopages/commit/a75873fb393fe9824fb3a0724a1632db1b173107), [`e223705`](https://github.com/ecopages/ecopages/commit/e2237055266ecf80cc2542c796373a0965bcdf01), [`8d51b62`](https://github.com/ecopages/ecopages/commit/8d51b626502116bcafcd12847ba2396f4f23284b), [`ba1ea3e`](https://github.com/ecopages/ecopages/commit/ba1ea3e48625e7a3301b7c73477583093140ecfc), [`acf7f6f`](https://github.com/ecopages/ecopages/commit/acf7f6f7d957267d9e0c1395ffa42beec7be05b8), [`7584104`](https://github.com/ecopages/ecopages/commit/758410475642f563230f5555df006432c1099f4b), [`9007d90`](https://github.com/ecopages/ecopages/commit/9007d90d11af19c73c0ff555daaca54d075220ed), [`2dac476`](https://github.com/ecopages/ecopages/commit/2dac476e2fa31c0b900eb43f5385d5100fcf1cf8), [`81a7631`](https://github.com/ecopages/ecopages/commit/81a76314a5d7b6029fd5fcc66759f1dab4466eae), [`dffb625`](https://github.com/ecopages/ecopages/commit/dffb62566dcbb0bfe253a8f5d149ca441a91b7c7), [`d7dfecd`](https://github.com/ecopages/ecopages/commit/d7dfecd753524c9bbf30c9f7dcb9684e2069dc90), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`68ba728`](https://github.com/ecopages/ecopages/commit/68ba7284ba529452e75ca0c6cf606f4b68583e67), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`68ba728`](https://github.com/ecopages/ecopages/commit/68ba7284ba529452e75ca0c6cf606f4b68583e67), [`02f388b`](https://github.com/ecopages/ecopages/commit/02f388b8f6ff0166fded32cbaa3e0c268d5621f0), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`2482981`](https://github.com/ecopages/ecopages/commit/248298163c2e5bdcaf93e8c1d2eccd819f57d1fb), [`f5fb152`](https://github.com/ecopages/ecopages/commit/f5fb1524523b6e07109bd95d13d4e0ff1d58d632)]:
    - @ecopages/core@0.18.0
    - @ecopages/mdx@0.18.0
    - @ecopages/file-system@0.18.0

## 0.17.1

### Patch Changes

- Updated dependencies [[`8f20ec4`](https://github.com/ecopages/ecopages/commit/8f20ec4287f240a305e06fb2b920587fb69797eb)]:
    - @ecopages/core@0.17.1
    - @ecopages/mdx@0.17.1
    - @ecopages/file-system@0.17.1

## 0.17.0

### Patch Changes

- Updated dependencies [[`cccf6bd`](https://github.com/ecopages/ecopages/commit/cccf6bdf6b92b008c275faae35314f950114cc92), [`242bbcb`](https://github.com/ecopages/ecopages/commit/242bbcb9bb896d353c101141dcbdfebd708f0759), [`39dbeff`](https://github.com/ecopages/ecopages/commit/39dbeff2f4744d98f57cf7f483456b1219f59b40), [`b8f2f39`](https://github.com/ecopages/ecopages/commit/b8f2f39424c1a9c002626b4a4e377f02f79ef08c), [`53e597f`](https://github.com/ecopages/ecopages/commit/53e597f5fddb48f76ce4a24c82840e389f8753aa), [`72acfe9`](https://github.com/ecopages/ecopages/commit/72acfe9511b0909d0ca9b79bce6b388ee7c5df67), [`9314bb3`](https://github.com/ecopages/ecopages/commit/9314bb39824863bb11e44da25fa3b8caf24116e1), [`3bdaa69`](https://github.com/ecopages/ecopages/commit/3bdaa6903e916dafa6b61b286295eb5a0876f397), [`cb6fd5c`](https://github.com/ecopages/ecopages/commit/cb6fd5c7f31fabdbd04aa0e4be61164e0651ee0f), [`c754fec`](https://github.com/ecopages/ecopages/commit/c754fec07d80e7320b35e73e379ab7a9b1a99421), [`6fe9b5c`](https://github.com/ecopages/ecopages/commit/6fe9b5c0bd348f80a86833e7177dfa7d1703cb1a), [`483683c`](https://github.com/ecopages/ecopages/commit/483683c378f7c74c210f4b5b6f8f71c95d7b5916), [`c4a7e19`](https://github.com/ecopages/ecopages/commit/c4a7e19399289b02b35c03f89207a94c0d284826), [`faffd35`](https://github.com/ecopages/ecopages/commit/faffd35acb4a24609ebc04ebfdcdf624cfab245f), [`753a950`](https://github.com/ecopages/ecopages/commit/753a950e14effc64358734a97c954ba3e07b0891), [`7128cdf`](https://github.com/ecopages/ecopages/commit/7128cdf153ac7a50eb96f7fda18b268a3fb35357), [`f159089`](https://github.com/ecopages/ecopages/commit/f159089bed147bb5d4b1ecadd7b3b40c0acf26aa), [`57068a0`](https://github.com/ecopages/ecopages/commit/57068a0ec1e35d344c7c573e0d951e858b12a321), [`4c8df5a`](https://github.com/ecopages/ecopages/commit/4c8df5a20d40b74037d4bfcdef9868a26c9f7d9f), [`1d1e504`](https://github.com/ecopages/ecopages/commit/1d1e504f005a9e995dfd0bb1173a3ab15309f451), [`3217630`](https://github.com/ecopages/ecopages/commit/3217630c5464b955690bb1cd11a8b07735d0f183), [`18e2084`](https://github.com/ecopages/ecopages/commit/18e208488861368225cbc53a91056b2a4d33b937), [`f9eabdd`](https://github.com/ecopages/ecopages/commit/f9eabdd3e1bd964d224309f1a515cfcb060a4c4f), [`26878dc`](https://github.com/ecopages/ecopages/commit/26878dc1bfb61c05f97153fb0ee520dba4266822), [`4c7460e`](https://github.com/ecopages/ecopages/commit/4c7460e39a86326090b854fdf6faf3170cdb3781), [`11c0bc8`](https://github.com/ecopages/ecopages/commit/11c0bc82567eb1748dacde708f1b86fe363157c6)]:
    - @ecopages/core@0.17.0
    - @ecopages/file-system@0.17.0
    - @ecopages/mdx@0.17.0

## 0.16.2

### Patch Changes

- Updated dependencies [[`434db87`](https://github.com/ecopages/ecopages/commit/434db87be64dc6e3e762ea79898457667dbb7b1d)]:
    - @ecopages/core@0.16.2
    - @ecopages/mdx@0.16.2
    - @ecopages/file-system@0.16.2

## 0.16.1

### Patch Changes

- Updated dependencies [[`3f38d67`](https://github.com/ecopages/ecopages/commit/3f38d672408a207617d4fd875f101bfacdacbad6)]:
    - @ecopages/core@0.16.1
    - @ecopages/mdx@0.16.1
    - @ecopages/file-system@0.16.1

## 0.16.0

### Minor Changes

- [#1545](https://github.com/ecopages/ecopages/pull/1545) [`1a8f72e`](https://github.com/ecopages/ecopages/commit/1a8f72ebdac3fb0370938dd46d89a64a83a10e8f) Thanks [@andeeplus](https://github.com/andeeplus)! - Components can be async, and `<Loading>` from `@ecopages/jsx` marks content that can arrive late, with a `fallback` and an optional `error` view. A Page with `stream: true` sends each fallback first and its content when it is ready; every other render waits for the content.

    A render now has a limit of 10 seconds, also in `ecopages build`. After it, an async component outside a `<Loading>` fails the render, and a `<Loading>` that is not ready counts as failed.

    An async component or `<Loading>` passed as children to a component of another Integration throws an error that names that component.

- [#1523](https://github.com/ecopages/ecopages/pull/1523) [`dd07d46`](https://github.com/ecopages/ecopages/commit/dd07d4679f122b759f830f516717defbac40d8ea) Thanks [@andeeplus](https://github.com/andeeplus)! - Ecopages writes one types entry, `.eco/types.d.ts`, from `eco.config.ts`. It types CSS, MDX, image, content and env imports, and it works on TypeScript 7, which no longer loads generated `@types` packages.

    To update an app:

    1. Add `"include": [".eco/types.d.ts", "**/*"]` to `tsconfig.json`, and remove `.eco` from `exclude`.
    2. Delete `modules.d.ts`. Move declarations of your own to another file, such as `src/env.d.ts`.
    3. Delete `node_modules/@types/ecopages-content-processor` and `node_modules/@types/ecopages-image-processor`.
    4. Run `ecopages types` before `tsc`.

    Other changes:

    - A content `entryType` outside `src/` now types its entries, which were `any`. One inside `src/` no longer needs the `@/` alias.
    - An MDX import has the component type of the Integration that owns its extension, `.md` included. `@ecopages/mdx/declarations` and `@ecopages/react/declarations` are removed.
    - `ImageSpecifications` and the other image types are no longer global. Import them from `@ecopages/image-processor`.
    - A Processor or an Integration declares types by returning them from `appTypes()`. `writeGeneratedTypesPackage` and `serializeStylesheetModuleDeclarations` are removed from `@ecopages/core/processor`; core types the stylesheet extensions a Processor's capabilities declare.

### Patch Changes

- [#1531](https://github.com/ecopages/ecopages/pull/1531) [`2ab86fc`](https://github.com/ecopages/ecopages/commit/2ab86fc67549208d113b1add1a6f62db281ae5bd) Thanks [@andeeplus](https://github.com/andeeplus)! - Require `@ecopages/jsx` and `@ecopages/radiant` 0.16.1. A Layout that puts its children directly inside a Radiant element with its own view now builds. `ecopages build` failed with `did not render its children`.
- Updated dependencies [[`69a6d14`](https://github.com/ecopages/ecopages/commit/69a6d1440ebddc137f504a8ddef28e83b8b76b94), [`dd019ee`](https://github.com/ecopages/ecopages/commit/dd019ee35595a63c8c4680e0655d048174163f0a), [`5d57318`](https://github.com/ecopages/ecopages/commit/5d57318fc02d2189da9282b2e54ff2836ee4c933), [`ecffedd`](https://github.com/ecopages/ecopages/commit/ecffedd2873b555e6e1a50454bed2c1d282a93aa), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`bbd9e1b`](https://github.com/ecopages/ecopages/commit/bbd9e1b04129446b08cbd5454573c159cfdb2ae6), [`4cd1320`](https://github.com/ecopages/ecopages/commit/4cd1320dc5e995fc57c45157159b313195b1f900), [`aa33dd2`](https://github.com/ecopages/ecopages/commit/aa33dd2f70770e5d553672fe4078aeef3d38da70), [`0db8e5c`](https://github.com/ecopages/ecopages/commit/0db8e5c5c1e14a6add463f51b1f1626d3e0cc07e), [`dd07d46`](https://github.com/ecopages/ecopages/commit/dd07d4679f122b759f830f516717defbac40d8ea)]:
    - @ecopages/core@0.16.0
    - @ecopages/mdx@0.16.0
    - @ecopages/file-system@0.16.0

## 0.15.1

### Patch Changes

- Updated dependencies [[`11dea2e`](https://github.com/ecopages/ecopages/commit/11dea2e32828f8efa582c78133bfb4e096befbc1)]:
    - @ecopages/core@0.15.1
    - @ecopages/file-system@0.15.1
    - @ecopages/mdx@0.15.1

## 0.15.0

### Minor Changes

- [#1508](https://github.com/ecopages/ecopages/pull/1508) [`4d5ca28`](https://github.com/ecopages/ecopages/commit/4d5ca28d437ecfe302298356088a565a0ba5b496) Thanks [@andeeplus](https://github.com/andeeplus)! - Breaking, acceptable before 1.0: `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` 0.16 are required, and `@ecopages/radiant-ui` 0.9 with docs-kit. Upgrade them, `@ecopages/radiant-themes` (0.9) and the Ecopages packages in one install (with npm, delete `node_modules` and `package-lock.json` first), and check Radiant's 0.16 release notes: an `on:*` handler now listens on its own element.

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.15.0
    - @ecopages/mdx@0.15.0
    - @ecopages/file-system@0.15.0

## 0.14.1

### Patch Changes

- Updated dependencies [[`e84cde4`](https://github.com/ecopages/ecopages/commit/e84cde43d269c3cdd57185e29591ef83098377ee)]:
    - @ecopages/core@0.14.1
    - @ecopages/mdx@0.14.1
    - @ecopages/file-system@0.14.1

## 0.14.0

### Patch Changes

- [#1501](https://github.com/ecopages/ecopages/pull/1501) [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01) Thanks [@andeeplus](https://github.com/andeeplus)! - Load the Radiant hydrator only on pages that contain a server-rendered Radiant element.
- Updated dependencies [[`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01), [`ec67446`](https://github.com/ecopages/ecopages/commit/ec6744685a3315bb7a47deaca31498ce7ded4b01)]:
    - @ecopages/core@0.14.0
    - @ecopages/mdx@0.14.0
    - @ecopages/file-system@0.14.0

## 0.13.1

### Patch Changes

- [#1478](https://github.com/ecopages/ecopages/pull/1478) [`1422b5d`](https://github.com/ecopages/ecopages/commit/1422b5d966b649267d91330971eeac7588119768) Thanks [@andeeplus](https://github.com/andeeplus)! - `build.pageFormat`, added in 0.13.0, is removed: every Page is written as `<page>/index.html` and addressed as `/<page>/`. A config that still sets it fails with an error naming it. `toPagePath()` no longer reads a build define or process state, so it also works in a browser test that has none. Everything 0.13.0 added for the option goes with it:

    - the `PageFormat` type, exported from `@ecopages/core`;
    - `formatPagePath()`, exported from `@ecopages/core/integration`; use `toPagePath()`;
    - `build` on the public `EcoPagesAppConfig`, which held only `pageFormat`;
    - the `pageFormat` option of `remarkBasePathLinks()` and `contentLinkUrl()` from `@ecopages/mdx/core/base-path-links`, and of the MDX loader plugin options of `@ecopages/mdx`, `@ecopages/react` and `@ecopages/ecopages-jsx` (`createMdxLoaderPlugin()`); a Page link is always spelled with a trailing slash.

- Updated dependencies [[`5ab7364`](https://github.com/ecopages/ecopages/commit/5ab7364a50191b42ca372ced7c9a1eb278d46d33), [`c9235a8`](https://github.com/ecopages/ecopages/commit/c9235a84c10b2cfbac0d808f14bdcc9ed6fd5cba), [`34d5468`](https://github.com/ecopages/ecopages/commit/34d54689b5e2e62c566a42b67d0652403c42fc71), [`1bb5481`](https://github.com/ecopages/ecopages/commit/1bb548155c3accf68de9591f76f958f96b7bdfd9), [`1422b5d`](https://github.com/ecopages/ecopages/commit/1422b5d966b649267d91330971eeac7588119768)]:
    - @ecopages/core@0.13.1
    - @ecopages/mdx@0.13.1
    - @ecopages/file-system@0.13.1

## 0.13.0

### Minor Changes

- [#1468](https://github.com/ecopages/ecopages/pull/1468) [`2a2b756`](https://github.com/ecopages/ecopages/commit/2a2b75699d0cd6492d0a479cd0dca7082481f49d) Thanks [@andeeplus](https://github.com/andeeplus)! - Spell root-relative Page links in MDX content in the app's `build.pageFormat`, as well as under its `basePath`. A Markdown link, link definition or literal JSX `<a href>` whose last path segment has no file extension, such as `[Routing](/docs/core/routing#paths)`, is written `/docs/core/routing/#paths` by default and `/docs/core/routing#paths` with `pageFormat: 'file'`, so it links the URL the build writes instead of one the server redirects. Images, links with a file extension (`/llms.txt`), absolute URLs, relative paths, fragments, JSX expressions and Component props are written as before. docs-kit Markdown twins and the Markdown its search index reads follow the same rule. `remarkBasePathLinks` from `@ecopages/mdx/core/base-path-links` applies the rule and takes an optional `pageFormat` beside `basePath`, `'directory'` when omitted; `contentLinkUrl()` there gives the URL it writes.

### Patch Changes

- Updated dependencies [[`4924107`](https://github.com/ecopages/ecopages/commit/4924107282d34ddb3c292762bc6834470898eb35), [`8583087`](https://github.com/ecopages/ecopages/commit/85830879363ecf0bcf313be75ee484de1dddc231), [`27a441b`](https://github.com/ecopages/ecopages/commit/27a441bb459062d76509674c24c39b24717f0884), [`2a2b756`](https://github.com/ecopages/ecopages/commit/2a2b75699d0cd6492d0a479cd0dca7082481f49d)]:
    - @ecopages/core@0.13.0
    - @ecopages/mdx@0.13.0
    - @ecopages/file-system@0.13.0

## 0.12.3

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.12.3
    - @ecopages/file-system@0.12.3
    - @ecopages/mdx@0.12.3

## 0.12.2

### Patch Changes

- Updated dependencies [[`ac3628f`](https://github.com/ecopages/ecopages/commit/ac3628f4166a53d75e465a86d00851b9a52821bb)]:
    - @ecopages/core@0.12.2
    - @ecopages/mdx@0.12.2
    - @ecopages/file-system@0.12.2

## 0.12.1

### Patch Changes

- [#1456](https://github.com/ecopages/ecopages/pull/1456) [`bd6b413`](https://github.com/ecopages/ecopages/commit/bd6b413987c54d1e62f9d076758c27dc4e776db5) Thanks [@andeeplus](https://github.com/andeeplus)! - Fix root-relative links in MDX content ignoring `basePath`. A Markdown link or image such as `[llms.txt](/llms.txt)`, and the literal `href` of an `<a>` or `src` of an `<img>`, now gets the prefix when the page compiles, under every Integration that compiles MDX; a URL that already starts with the prefix, an absolute URL, a relative path and a fragment stay as written. A Docs kit Markdown twin links the same way as its page.
- Updated dependencies [[`e5c095a`](https://github.com/ecopages/ecopages/commit/e5c095a7bf49526806c256b7892ada92e20ba6df), [`7223b97`](https://github.com/ecopages/ecopages/commit/7223b979351b3138e116171b7922e51ed1cf696e), [`bd6b413`](https://github.com/ecopages/ecopages/commit/bd6b413987c54d1e62f9d076758c27dc4e776db5)]:
    - @ecopages/core@0.12.1
    - @ecopages/mdx@0.12.1
    - @ecopages/file-system@0.12.1

## 0.12.0

### Patch Changes

- [#1433](https://github.com/ecopages/ecopages/pull/1433) [`23c9069`](https://github.com/ecopages/ecopages/commit/23c9069545ddd0d0974d93928b50df63b661d759) Thanks [@andeeplus](https://github.com/andeeplus)! - Compile MDX with HTML attribute names, so a class or an SVG attribute such as `stroke-width` that Markdown or a rehype plugin adds reaches the rendered page instead of being dropped or written as `strokeWidth`.

- [#1424](https://github.com/ecopages/ecopages/pull/1424) [`849d559`](https://github.com/ecopages/ecopages/commit/849d5590ffe471a59a1e6089143b81df4a9d1345) Thanks [@andeeplus](https://github.com/andeeplus)! - Require `@ecopages/jsx` 0.15.2 or later as a peer dependency.
- Updated dependencies [[`7e99314`](https://github.com/ecopages/ecopages/commit/7e99314726ceef0f5f8441b88f9013e6cae670a4), [`e530bb8`](https://github.com/ecopages/ecopages/commit/e530bb87e2b9c0e341c71c0b34451b14971ee80e), [`9151f61`](https://github.com/ecopages/ecopages/commit/9151f61da8acefd709055da0d3588f0d310ef33c), [`ad54287`](https://github.com/ecopages/ecopages/commit/ad5428735f5629744252922762c2cedcd501e981), [`42a958c`](https://github.com/ecopages/ecopages/commit/42a958c4bcf3612d1b4e71a745ec12cabee48624), [`80a3792`](https://github.com/ecopages/ecopages/commit/80a37921691f70cfee4f1600b66e662f47d3c5be), [`801a6ee`](https://github.com/ecopages/ecopages/commit/801a6eeec61c2030cfc61467b9c6ed06b023bf81), [`1389029`](https://github.com/ecopages/ecopages/commit/13890292fe364bb2f3529fdaa5fa3752ffa9d40f), [`7069844`](https://github.com/ecopages/ecopages/commit/7069844ece2696cc851d6bc72724251e11154ab9), [`7589e6b`](https://github.com/ecopages/ecopages/commit/7589e6b3ca746bc35cb41935f2245f2b3a84f491), [`4ec0ffd`](https://github.com/ecopages/ecopages/commit/4ec0ffd1e3c75e87cd117cba9bb786f3aebfa841), [`bedd43e`](https://github.com/ecopages/ecopages/commit/bedd43eb5efcd54a26abf6c138a6f0f296286e63), [`4b329c6`](https://github.com/ecopages/ecopages/commit/4b329c664f19ba724d73f50bb45b69cbf851413a), [`4735982`](https://github.com/ecopages/ecopages/commit/4735982a288c241712431b6138ccbcb2710df423), [`de9dc07`](https://github.com/ecopages/ecopages/commit/de9dc07360ca9503184c69515477ed049d4efb07), [`c66b786`](https://github.com/ecopages/ecopages/commit/c66b7861634ddbc581491afddf61c0df9a8c7730), [`1e4fae0`](https://github.com/ecopages/ecopages/commit/1e4fae0280cb5a991276226d4264ebeb1126afbf)]:
    - @ecopages/core@0.12.0
    - @ecopages/mdx@0.12.0
    - @ecopages/file-system@0.12.0

## 0.11.3

### Patch Changes

- [#1433](https://github.com/ecopages/ecopages/pull/1433) [`23c9069`](https://github.com/ecopages/ecopages/commit/23c9069545ddd0d0974d93928b50df63b661d759) Thanks [@andeeplus](https://github.com/andeeplus)! - Compile MDX with HTML attribute names, so a class or an SVG attribute such as `stroke-width` that Markdown or a rehype plugin adds reaches the rendered page instead of being dropped or written as `strokeWidth`.
- Updated dependencies []:
    - @ecopages/core@0.11.3
    - @ecopages/file-system@0.11.3
    - @ecopages/mdx@0.11.3

## 0.11.2

### Patch Changes

- Updated dependencies [[`7259574`](https://github.com/ecopages/ecopages/commit/72595744afe1cb5e4b0192278444d52185cdbddd)]:
    - @ecopages/core@0.11.2
    - @ecopages/mdx@0.11.2
    - @ecopages/file-system@0.11.2

## 0.11.1

### Patch Changes

- Updated dependencies [[`48bbc3f`](https://github.com/ecopages/ecopages/commit/48bbc3fad96e9d47d0986befe1e83e6ee7a5b405), [`c63bdc0`](https://github.com/ecopages/ecopages/commit/c63bdc0d619cba7d8aeeb5967c0b0eff97b6c6b1)]:
    - @ecopages/core@0.11.1
    - @ecopages/mdx@0.11.1
    - @ecopages/file-system@0.11.1

## 0.11.0

### Minor Changes

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`ef06237`](https://github.com/ecopages/ecopages/commit/ef06237b8b69a1c2b3ec2d4a86e47a03ead4e36f) Thanks [@andeeplus](https://github.com/andeeplus)! - Build the dev vendor graph before the response that needs it, so a cold first visit no longer reloads. `ecopages dev` crawls the browser module closure of every `.script.` file at startup, and of every module a render registers, such as a hydrated Page module or an island, before that render's HTML is sent, using the compile the dev server serves, so whatever the compile adds, such as a JSX runtime, a dynamic import or a module Worker, is included, as are package stylesheets such as CSS Modules and package data files. Startup loads no Page module. The crawled packages join the browser entries Integrations declare through `getVendorEntries` and the persisted entries cache, which is versioned, drops an entry that fails while the others build, and keeps every entry through a failure of the whole graph, which can be transient. A page seen before costs no build. A first visit compiles each module once, a compile or vendor build that an edit, an install or an Integration setup made stale while it ran is redone rather than served, a dev module whose source no longer exists answers `404`, and React registers all the islands of a page in one call so their packages join one build. An edit that adds a bare import, or a change to installed packages, still rebuilds the graph. A rebuild that changes or drops a file of the previous build moves the graph to a new version and reloads every connected page, including pages that loaded none of the changed files; a rebuild that only adds files reloads nothing. Every dev page carries the vendor graph version it was rendered at in `<meta name="eco-browser-build">`: a page whose version is no longer current reloads when its HMR socket connects, and the browser and React routers make a full navigation to a page of another version, or to one with a version from one without, instead of swapping it in; `isSameBrowserBuild` is exported from `@ecopages/core/client` for a custom navigation runtime to make the same check. A rebuild that lands after a router accepted a page but before that page's modules load never mixes two vendor builds: the dev server refuses each request that names the earlier version with `409`, and the reload that the version change triggers replaces the page. `devPrewarmPaths` renders the listed Pages in the background after startup, which builds the packages their browser modules import, so their first visit is fast. The Ecopages JSX and MDX integrations now declare the JSX runtimes their compiled modules import.

- [#1377](https://github.com/ecopages/ecopages/pull/1377) [`4784c6e`](https://github.com/ecopages/ecopages/commit/4784c6ef11cbef8b9ced58d6dc891703c7c401e7) Thanks [@andeeplus](https://github.com/andeeplus)! - Split every Integration into a serve entry and a build entry, so a production server can render without loading bundlers, compilers or development code. `@ecopages/react`, `@ecopages/ecopages-jsx`, `@ecopages/mdx`, `@ecopages/lit` and `@ecopages/kitajs` each export `./serve`, whose `createServeIntegration(options)` holds the renderer, the extensions and the global assets. Their main entries, which `eco.config.ts` registers, name that module and its options and add build plugins, HMR and static export. Registering an Integration in the config is unchanged.

    For custom Integrations:

    - `@ecopages/core/integration` now holds only what a renderer needs, plus `defineServeIntegration()`. `IntegrationPlugin`, `defineIntegration`, `mergeIntegrationOptions`, `requireBuildRuntime`, `AssetProcessingService`, `HmrStrategy`, `HmrStrategyType`, the dev transform contributor types and the build plugin and static export types move to `@ecopages/core/integration/build`.
    - An Integration ships a `./serve` entry whose `createServeIntegration(options)` returns `defineServeIntegration({ name, extensions, renderer, bundlesPageDependencies, acceptsParams, integrationDependencies })`, with `renderer` a function that creates the renderer. The options must be JSON-serializable.
    - `defineIntegration()` takes `{ module, createServeIntegration, jsxImportSource }`, where `module` names the serve entry, instead of `{ name, extensions, renderer }`. An `IntegrationPlugin` subclass passes `{ serve: { module, options }, serveIntegration }` to its constructor, and drops its `renderer` field, its `acceptsParams` field and any `createRenderer()` override.
    - The Kita.js, Lit, MDX and Ecopages JSX Integrations no longer accept a `jsxImportSource` option.

    Before, one entry held the renderer and the build Integration:

    ```ts
    // src/my.plugin.ts
    import { defineIntegration } from '@ecopages/core/integration';

    export const myPlugin = defineIntegration({ name: 'my', extensions: ['.my.tsx'], renderer: MyRenderer });
    ```

    After, `./serve` holds the renderer, and the main entry names it:

    ```ts
    // src/serve.ts, exported as "./serve"
    import { defineServeIntegration, type ServeIntegration } from '@ecopages/core/integration';

    export function createServeIntegration(options: { extensions?: string[] } = {}): ServeIntegration {
    	return defineServeIntegration({
    		name: 'my',
    		extensions: options.extensions ?? ['.my.tsx'],
    		renderer: (base) => new MyRenderer(base),
    		bundlesPageDependencies: false,
    		acceptsParams: true,
    		integrationDependencies: [],
    	});
    }

    // src/my.plugin.ts, the main entry
    import { defineIntegration } from '@ecopages/core/integration/build';
    import { createServeIntegration } from './serve.ts';

    export const myPlugin = defineIntegration({ module: '@acme/my-integration/serve', createServeIntegration });
    ```

    See the upgrade guide for the Kita.js Integration as a worked example.

- [#1323](https://github.com/ecopages/ecopages/pull/1323) [`b0ebabf`](https://github.com/ecopages/ecopages/commit/b0ebabfc4bfda7431074480c20bebb25e2302d89) Thanks [@andeeplus](https://github.com/andeeplus)! - `@ecopages/ecopages-jsx` now requires `@ecopages/jsx` and `@ecopages/radiant` `^0.15.0` as peer dependencies, `@ecopages/dev-toolbar` depends on them at `^0.15.0`, and `@ecopages/image-processor` accepts `@ecopages/jsx` `^0.15.0` as its optional peer, up from 0.11. Upgrade `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` to 0.15, and `@ecopages/radiant-ui` and `@ecopages/radiant-themes` to 0.8, with this release. Radiant 0.14 reads an `@agentTool` config as plain values: a function for `inputSchema` or `outputSchema`, a getter or promise for `parse`, and a getter on any other field no longer work, so write the JSON Schema at build time and validate on the server.

    Radiant UI 0.8 and Radiant Themes 0.8 change forms and themes. A Number Field is a native `<input type="number">`: write its `name` on the field and its `value` on the input (or on the default view), and drop `defaultValue`, `locale` and the other removed props. A control owns its name and disabled state, so `RuiField` no longer takes them, and a checkbox group takes the `name` for its checkboxes. Themes follow the system's `color-scheme` unless `.dark` or `.light` sets it, so a light-only site sets `color-scheme: light`, and a theme switch that only removed `.dark` must add `.light`. See the `@ecopages/radiant` 0.15 and `@ecopages/radiant-ui` 0.8 changelogs for the rest.

- [#1319](https://github.com/ecopages/ecopages/pull/1319) [`5ca2ced`](https://github.com/ecopages/ecopages/commit/5ca2cedbfe1b0494bb5fd90ff0012f6e4d01d493) Thanks [@andeeplus](https://github.com/andeeplus)! - Core no longer generates JavaScript text for a Browser Script to bundle. A script is a file or a package, so every entry of the app-wide browser build is a real source path and its dependency key is that path; an inline `content` script is written as authored and never processed, cached or recorded in the Processed Asset Ledger.

    Breaking for Integration authors: the `content` script processor and the `InlineContentScriptAsset` bundling path are gone, with `AssetFactory.createContentScript` and `createInlineContentScript` (use `createInlineScript`). `IHmrManager.rewriteModuleImports` is removed; to link a package from a script, use `IHmrManager.resolveModuleUrl(specifier, importerPath)`, which returns the URL an import of the package gets in development, `packagePageDependencies` merges only consecutive stylesheets, and `@ecopages/ecopages-jsx` no longer groups page scripts into a generated bundle through `prepareAssetDependencies`. A `prepareAssetDependencies` hook that relied on a generated script now receives the script files themselves.

### Patch Changes

- [#1345](https://github.com/ecopages/ecopages/pull/1345) [`3f6a255`](https://github.com/ecopages/ecopages/commit/3f6a2557405255c91266d135edfb7fb0b0e5b6ea) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` loads views, assets and islands of a linked workspace package by the source key the build recorded, so a sealed start works with the package's folder gone, and a key never resolves to a folder found by searching `node_modules`. `ecopages build` and `ecopages dev` record the folder of every package they compile, and fail when one `<name>@<version>` is installed in two folders, naming both. A path a component declares that climbs out of the app root or its package, or an absolute path, is keyed as the build keyed it, so a sealed start reads no file for it. `ProcessedAsset.sourceFilepath` and `bundledSourceFilepaths` are renamed `sourceKey` and `bundledSourceKeys`; `FileScriptAsset.filepath` and `FileStylesheetAsset.filepath` are optional, since a file asset may name its source by `sourceKey` alone; `@ecopages/core/integration` exports the `FileAssetSource` type and `locateFileAssetSource`; `collectComponentConfigFilePaths` takes the app runtime's `SourceKeys` as `keys` in place of `rootDir`, and `@ecopages/core/build` exports `SourceKeys` in place of `resolveSourceKey`. A package stylesheet a Component imports is named by the file its import resolved to in the build, so it names the version that build compiled, an npm alias resolves, and nothing searches `node_modules` for it; `fromPackage` no longer keys it. An `ssr: true` script is assigned, imported and invalidated by its source key: `CustomElementScriptPreloader` takes `resolveScriptKey` in place of `resolveDependencyPath`, and `invalidateCustomElementScriptPreload` takes the script's key. An HTML Page's stylesheets and module scripts, and its identity, carry their source keys, so `ecopages start` serves a built HTML Page with no source deployed. Builds made before this change fail `ecopages start` and ask you to run `ecopages build` again.
- Updated dependencies [[`9650c6f`](https://github.com/ecopages/ecopages/commit/9650c6f305ec0ecfd81da0a0c94c9e976c0282ef), [`59d1b34`](https://github.com/ecopages/ecopages/commit/59d1b34b547c05084037cd630e4c71b3a8355198), [`814ff91`](https://github.com/ecopages/ecopages/commit/814ff91c028e6f63352525bfab81b31f294455d6), [`83e3c60`](https://github.com/ecopages/ecopages/commit/83e3c608dd23a2ee995e7c7f6f014004dfbddaa3), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`ed87519`](https://github.com/ecopages/ecopages/commit/ed87519a54333fa7f2b0b0ab570eb7a5df37e2e2), [`b0f4473`](https://github.com/ecopages/ecopages/commit/b0f4473d98cfb958f749efb25bbe9fd0c7c968a9), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`7dafb6c`](https://github.com/ecopages/ecopages/commit/7dafb6c77060de4895de5b034b134ecd244e92bd), [`3f6a255`](https://github.com/ecopages/ecopages/commit/3f6a2557405255c91266d135edfb7fb0b0e5b6ea), [`9ce1c90`](https://github.com/ecopages/ecopages/commit/9ce1c9046789f6a16abdbac7704d670c6ab42f27), [`4a3b84a`](https://github.com/ecopages/ecopages/commit/4a3b84aa5bfcfd0add4e79d4159677b777c531b3), [`2e2d3bb`](https://github.com/ecopages/ecopages/commit/2e2d3bb2977ccc8321cd4ae70d767641b43d1621), [`9499bb1`](https://github.com/ecopages/ecopages/commit/9499bb194fe20289148e0bbea4f79ab85c04b5d5), [`566f2ac`](https://github.com/ecopages/ecopages/commit/566f2ac0d7ad74ccd4c0c2075e3b32d6dbe3e831), [`2dcb357`](https://github.com/ecopages/ecopages/commit/2dcb357a391f3a8c4f55d9e9b2f684eaa1da227f), [`2a95d66`](https://github.com/ecopages/ecopages/commit/2a95d6638844fe46d7d4a689a33c742816f7456e), [`3615038`](https://github.com/ecopages/ecopages/commit/3615038d1ade8c22c638aa4ce7edeb6005c26695), [`9899529`](https://github.com/ecopages/ecopages/commit/9899529a9b17431b9df67bd3ee5b5ad1392285f5), [`ef06237`](https://github.com/ecopages/ecopages/commit/ef06237b8b69a1c2b3ec2d4a86e47a03ead4e36f), [`0ae770a`](https://github.com/ecopages/ecopages/commit/0ae770a14c89d95d756e53ad86851ab8ed8d06e4), [`5002fae`](https://github.com/ecopages/ecopages/commit/5002fae27d2584f3c77b0271b81f4997f751999b), [`e154ed2`](https://github.com/ecopages/ecopages/commit/e154ed2bc543c630c1e477ceb7ffc7942f391bfc), [`e984a32`](https://github.com/ecopages/ecopages/commit/e984a32e1479a0308e7dfa2d8a2471b7185ac429), [`2c69f79`](https://github.com/ecopages/ecopages/commit/2c69f799535e66d4b015824bcbb0b0e5fa14ce6e), [`80d9e0a`](https://github.com/ecopages/ecopages/commit/80d9e0a347945c1a44cc9a2e88bd2ba062886897), [`3e6ca3f`](https://github.com/ecopages/ecopages/commit/3e6ca3fbc9477f3f10641e1f9fb73e6b42e78b32), [`40c95fa`](https://github.com/ecopages/ecopages/commit/40c95fab7744f0c0a221d577fc80851eb94c230a), [`41a55c6`](https://github.com/ecopages/ecopages/commit/41a55c6ba20f91dd742c54d56d43c9770bc2f331), [`2582fa7`](https://github.com/ecopages/ecopages/commit/2582fa76ba87100a1e1832a0907adca6003f1fc4), [`4784c6e`](https://github.com/ecopages/ecopages/commit/4784c6ef11cbef8b9ced58d6dc891703c7c401e7), [`22f1df3`](https://github.com/ecopages/ecopages/commit/22f1df3dc22ad67c33a972322e8ed7ab764792bc), [`6d784ce`](https://github.com/ecopages/ecopages/commit/6d784ce8a1ca636ac5f1822350346557beeb91ed), [`fc91f47`](https://github.com/ecopages/ecopages/commit/fc91f478d53f2851858937651d41abb0b89859a0), [`1cef2ec`](https://github.com/ecopages/ecopages/commit/1cef2ec951ce6009735d47f9a549aa722e733691), [`2a2128a`](https://github.com/ecopages/ecopages/commit/2a2128a5aefbe2fb040efba9e6936e5f30293260), [`9dc8f48`](https://github.com/ecopages/ecopages/commit/9dc8f48f58d943a5de06b6e3574b2e11942a339e), [`01c861f`](https://github.com/ecopages/ecopages/commit/01c861f501b90e0e942a633d059ad9730aac1209), [`b2fe5d4`](https://github.com/ecopages/ecopages/commit/b2fe5d4ca1502adb278bd53325349549f3379662), [`a1cc4ad`](https://github.com/ecopages/ecopages/commit/a1cc4ad3a879a023a1de855a3a402cabc62a163f), [`753dc13`](https://github.com/ecopages/ecopages/commit/753dc130ccfdb3ae8fe837f97e7e6fb11f9e83cc), [`3e6ca3f`](https://github.com/ecopages/ecopages/commit/3e6ca3fbc9477f3f10641e1f9fb73e6b42e78b32), [`330eb4a`](https://github.com/ecopages/ecopages/commit/330eb4ab43095c76598796e190bb1407a2f44d03), [`c32a2ee`](https://github.com/ecopages/ecopages/commit/c32a2ee7cde6d77f596cf1509f4349c0a8e2c4fb), [`a97f2a3`](https://github.com/ecopages/ecopages/commit/a97f2a322bb7fcb6ef118c62829d60df2170c9a4), [`5ca2ced`](https://github.com/ecopages/ecopages/commit/5ca2cedbfe1b0494bb5fd90ff0012f6e4d01d493), [`b1b21f7`](https://github.com/ecopages/ecopages/commit/b1b21f772c680d38d45107b45248a32a5ca10677), [`d303338`](https://github.com/ecopages/ecopages/commit/d30333816105a818eb16a09e1b5fff50e9d59cce), [`f3edc5a`](https://github.com/ecopages/ecopages/commit/f3edc5ac45cdeeab1c52666b1274f31d0c12fe40), [`f35b13d`](https://github.com/ecopages/ecopages/commit/f35b13d45ff6c79fac977f1b349f33fe13cbb028), [`22118c5`](https://github.com/ecopages/ecopages/commit/22118c52da5542964f464aef4eb4e0fb830d1a11), [`7fecff2`](https://github.com/ecopages/ecopages/commit/7fecff2d9f7c047aa4f06e481ae71f4ff171d876), [`aec86af`](https://github.com/ecopages/ecopages/commit/aec86afaca1c4192a0d88d7aafdb62b2b62530e4), [`31d6f47`](https://github.com/ecopages/ecopages/commit/31d6f47053c202408ecad5b9bd3d20a60aac6190), [`08e574f`](https://github.com/ecopages/ecopages/commit/08e574f4b9ffc81161d5f350e5b9719f16acb91c), [`0f9e454`](https://github.com/ecopages/ecopages/commit/0f9e45422f3165a01edf41aca453c1a3001cf2d8), [`ab59aa1`](https://github.com/ecopages/ecopages/commit/ab59aa12d247994e77b0428c3f26ee2f648acbf2), [`54005e4`](https://github.com/ecopages/ecopages/commit/54005e4d1663513b655caebb28495627951dbbe8), [`02caa4a`](https://github.com/ecopages/ecopages/commit/02caa4a95aa0e3bd75316fef5b82608473e3785c), [`b0666ec`](https://github.com/ecopages/ecopages/commit/b0666ec4a8de482285f0215d216b7bf5da325879), [`98d6240`](https://github.com/ecopages/ecopages/commit/98d62402edacbcd2d06d16f0343d0f5eeda7902a), [`9b56de7`](https://github.com/ecopages/ecopages/commit/9b56de7cbf4c16aa5d07d3fe8086d750cdd995b6), [`aef80cf`](https://github.com/ecopages/ecopages/commit/aef80cf6b403c026dbb7f4b4bd271a0cb9211669), [`ab4ca9e`](https://github.com/ecopages/ecopages/commit/ab4ca9e3448742f8f4bc1ed24036be7e705eaaa0), [`a462589`](https://github.com/ecopages/ecopages/commit/a462589c3d860218d98124731c262b1783f087b0), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`aa086d0`](https://github.com/ecopages/ecopages/commit/aa086d073c9ff8ae94306d9fe3f520b2a3a42aa7), [`aea7e28`](https://github.com/ecopages/ecopages/commit/aea7e280a68961b7429a4980680e08d1e60b4045), [`76cc3f1`](https://github.com/ecopages/ecopages/commit/76cc3f15b7e3afab9f59bb17d24d997be4f1bebf), [`777e67c`](https://github.com/ecopages/ecopages/commit/777e67cc8b13efa1541f65649fd7c5105e4ee815), [`59c038d`](https://github.com/ecopages/ecopages/commit/59c038dbc462210f062ed50da96692957a9df344), [`03e8335`](https://github.com/ecopages/ecopages/commit/03e83353d3908eb2c03b4daa0f7ec9c23bfab6d5)]:
    - @ecopages/core@0.11.0
    - @ecopages/mdx@0.11.0
    - @ecopages/file-system@0.11.0

## 0.10.3

### Patch Changes

- Updated dependencies [[`8ca08ea`](https://github.com/ecopages/ecopages/commit/8ca08ea8648fcc067ee818e10d735b1018bb390c)]:
    - @ecopages/core@0.10.3
    - @ecopages/mdx@0.10.3
    - @ecopages/file-system@0.10.3

## 0.10.2

### Patch Changes

- Updated dependencies [[`a4c2a5a`](https://github.com/ecopages/ecopages/commit/a4c2a5a8de2f9e82fdde5b62ade3717abaee2362)]:
    - @ecopages/core@0.10.2
    - @ecopages/mdx@0.10.2
    - @ecopages/file-system@0.10.2

## 0.10.1

### Patch Changes

- [#1261](https://github.com/ecopages/ecopages/pull/1261) [`ea6fb42`](https://github.com/ecopages/ecopages/commit/ea6fb42b90120d4dadafbef4ec7bd2a63b1206eb) Thanks [@andeeplus](https://github.com/andeeplus)! - Radiant hosts on server-rendered pages now hydrate in place instead of re-rendering on first connect: the Radiant hydrator head script is bundled and loaded as a module before custom-element scripts.
- Updated dependencies []:
    - @ecopages/core@0.10.1
    - @ecopages/file-system@0.10.1
    - @ecopages/mdx@0.10.1

## 0.10.0

### Minor Changes

- [#1253](https://github.com/ecopages/ecopages/pull/1253) [`fd57e3d`](https://github.com/ecopages/ecopages/commit/fd57e3dfcc274148005994cc96ea4f6575c915cd) Thanks [@andeeplus](https://github.com/andeeplus)! - The `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` peer and dependency ranges move to `^0.11.0` (`@ecopages/radiant-ui` and `@ecopages/radiant-themes` `^0.4.3` in the templates). Update them in your app with `pnpm add @ecopages/jsx@^0.11.0 @ecopages/radiant@^0.11.0 @ecopages/signals@^0.11.0`. Radiant 0.10.0 removed the `$name` companion bindings and the `bind` option on reactive members: read bindings from `this.$`, for example `{this.$.count}`. Radiant 0.11.0 replaces the `@query` options object with `@ref`, `@refAll`, `@query(selector)` and `@queryAll(selector)`, and scopes `data-ref` parts to the host that owns them. `npx @ecopages/codemod migrate-radiant-bindings` and `npx @ecopages/codemod migrate-radiant-refs` rewrite both.

### Patch Changes

- Updated dependencies [[`bfdcc19`](https://github.com/ecopages/ecopages/commit/bfdcc19a2bf016dacc07a9115a52acd6dd1db454), [`99047f0`](https://github.com/ecopages/ecopages/commit/99047f0421f426db290b717c4ffec4658948ccd8), [`374c6d7`](https://github.com/ecopages/ecopages/commit/374c6d7883e51c794bb1ea22fe69fb2634e48a96), [`be912d4`](https://github.com/ecopages/ecopages/commit/be912d46e41f3b4544e72e60ce67468988b40368), [`10ee483`](https://github.com/ecopages/ecopages/commit/10ee4831bf55fc3b2c91c805ded41a76b5c9de68)]:
    - @ecopages/core@0.10.0
    - @ecopages/mdx@0.10.0
    - @ecopages/file-system@0.10.0

## 0.9.0

### Minor Changes

- [#1229](https://github.com/ecopages/ecopages/pull/1229) [`1f026d9`](https://github.com/ecopages/ecopages/commit/1f026d9b58d4186f558bceae4e799802a460fd51) Thanks [@andeeplus](https://github.com/andeeplus)! - Render pages that mix Integrations faster. Each component's declared assets are resolved once instead of on every render, a route's shell assets are processed once per page in production, and Foreign Subtrees are placed in one pass over the host HTML. The rendered HTML is unchanged.

    Breaking, for custom Integrations only: the `renderQueuedChildren` Integration hook now receives a single `resolveTokens(html)` callback as its third argument, in place of the token map and the per-token `resolveToken` callback. `resolveQueuedTokens` is no longer exported from `@ecopages/core/integration`; call `resolveTokens` instead.

    Migration: in a custom Integration's `renderQueuedChildren`, replace the per-token lookup and `resolveQueuedTokens(...)` with one call to the `resolveTokens(html)` argument on the HTML that holds the queued tokens. First-party Integrations are already updated.

### Patch Changes

- Updated dependencies [[`fb32d97`](https://github.com/ecopages/ecopages/commit/fb32d97ff2be69bee94fa06ada9e42d8b5e6f553), [`71c7dc6`](https://github.com/ecopages/ecopages/commit/71c7dc6939f3c2e21d90f9e63727a4802f115026), [`57371af`](https://github.com/ecopages/ecopages/commit/57371af9e22874988af90faa066d9bf779586e9d), [`62b92c8`](https://github.com/ecopages/ecopages/commit/62b92c827af1a97c4c9fad2ad990fd2b07128430), [`a73a4a7`](https://github.com/ecopages/ecopages/commit/a73a4a7d53ee83fa35229bf83cb976ee4227ab69), [`be4c717`](https://github.com/ecopages/ecopages/commit/be4c7175d57740d4d9747d9756805c928af37e33), [`3163124`](https://github.com/ecopages/ecopages/commit/3163124422c410cce2815374cdf70e44137d9f53), [`3eae52c`](https://github.com/ecopages/ecopages/commit/3eae52ce2220641d3fc1766c0e7ea6ba46aee483), [`85641c0`](https://github.com/ecopages/ecopages/commit/85641c049ff104026fff6bbbe3b7148b1802f88b), [`38f33f8`](https://github.com/ecopages/ecopages/commit/38f33f8bfa1aef3a80a3dec765eb47e53dd90e9e), [`a5dbfb8`](https://github.com/ecopages/ecopages/commit/a5dbfb8f66cfc69421284d78999e36db74a4c82e), [`1f026d9`](https://github.com/ecopages/ecopages/commit/1f026d9b58d4186f558bceae4e799802a460fd51), [`3add6c6`](https://github.com/ecopages/ecopages/commit/3add6c62678d8234ee1ca00542e93ce7630a236c), [`d4cf50d`](https://github.com/ecopages/ecopages/commit/d4cf50dd72245369834793313aefea9ae1b3a9b4)]:
    - @ecopages/core@0.9.0
    - @ecopages/mdx@0.9.0
    - @ecopages/file-system@0.9.0

## 0.8.0

### Patch Changes

- [#1174](https://github.com/ecopages/ecopages/pull/1174) [`9731ebb`](https://github.com/ecopages/ecopages/commit/9731ebbd393cf11750e468f059ad06b5cfedf1a3) Thanks [@andeeplus](https://github.com/andeeplus)! - The `@ecopages/jsx` and `@ecopages/radiant` peer and dependency ranges move to `^0.8.4` (`@ecopages/signals` `^0.8.4`, `@ecopages/radiant-ui` `^0.3.6` in the templates). Update them in your app with `pnpm add @ecopages/jsx@^0.8.4 @ecopages/radiant@^0.8.4 @ecopages/signals@^0.8.4`.

    Radiant 0.8.4 answers a `context-request` with the context value, as the community context protocol specifies, so a manual `ContextRequestEvent` callback receives the value rather than the provider, and the unused `context-on-mount` and `context-mounted` events are removed. The Radiant agent skill in the templates now covers manual requests and other protocol libraries.

- [#1178](https://github.com/ecopages/ecopages/pull/1178) [`a012ff0`](https://github.com/ecopages/ecopages/commit/a012ff021402c5954e854c3c63551ab28c86d502) Thanks [@andeeplus](https://github.com/andeeplus)! - The `@ecopages/jsx`, `@ecopages/radiant` and `@ecopages/signals` peer and dependency ranges move to `^0.9.0` (`@ecopages/radiant-ui` `^0.4.0` and `@ecopages/radiant-themes` `^0.4.0` in the templates). Update them in your app with `pnpm add @ecopages/jsx@^0.9.0 @ecopages/radiant@^0.9.0 @ecopages/signals@^0.9.0`.
- Updated dependencies []:
    - @ecopages/core@0.8.0
    - @ecopages/mdx@0.8.0
    - @ecopages/file-system@0.8.0

## 0.7.1

### Patch Changes

- Updated dependencies []:
    - @ecopages/core@0.7.1
    - @ecopages/file-system@0.7.1
    - @ecopages/mdx@0.7.1

## 0.7.0

### Minor Changes

- [#1137](https://github.com/ecopages/ecopages/pull/1137) [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c) Thanks [@andeeplus](https://github.com/andeeplus)! - Require Node.js `^24.22.0 || >=26.0.0`, declared in `engines.node`. Node 24 releases before 24.22 and Node 25 are no longer supported, because older Node 24 releases report file deletions unreliably in the Linux recursive watcher. Upgrade Node.js before updating.

- [#1067](https://github.com/ecopages/ecopages/pull/1067) [`3ca010e`](https://github.com/ecopages/ecopages/commit/3ca010e0e853dbf620003c74d3f539d37389f4cd) Thanks [@andeeplus](https://github.com/andeeplus)! - A build copied or moved to another folder now starts and serves every page. Server modules and `processed-assets.json` hold no path of the machine that built them: component identity files, discovered stylesheets, imported views and content entries are written relative to the app root, and a package stylesheet by its package name, version and subpath, such as `some-lib@1.2.0/css/style.css`, resolved at load from the folder of the module that imports it, so another store layout or a linked workspace package's own dependency keeps working too. Node-module scripts are keyed by package path the same way. React page, island and lazy entries key their generated text with the files they import written relative to the app root, and no build plugin `cacheKey` holds an absolute path.

    `processed-assets.json` moves to version 4; run `ecopages build` again before `ecopages start`. For Integration and plugin authors: `identity.file` is root-relative; a package stylesheet's `fromPackage` is its package path (`some-lib@1.2.0/css/style.css`) instead of `true`; `collectComponentConfigFilePaths` now requires its options, with `rootDir`; `createViewReference` keeps a relative path and resolves it against the app root at render instead of the working directory; `@ecopages/core/build` exports `toRootRelativePath`; and a plugin `cacheKey` must not contain an absolute path.

    Under Node, `ecopages start` of a workspace app whose PostCSS processor is linked from source no longer fails to load `postcss-import`.

- [#1060](https://github.com/ecopages/ecopages/pull/1060) [`c605ac6`](https://github.com/ecopages/ecopages/commit/c605ac69ac0c5159472c375289854800037462aa) Thanks [@andeeplus](https://github.com/andeeplus)! - Pages declare their data only through the `staticPaths`, `staticProps` and `metadata` options of `eco.page({ ... })`. Core no longer reads the module-level `getStaticPaths`, `getStaticProps` and `getMetadata` exports, and `eco.staticPaths()`, `eco.staticProps()` and `eco.metadata()` are removed. A page module that still exports one of them fails in `ecopages dev` and `ecopages build` with an error that names the file and points to the `migrate-to-eco-page` codemod, which now also migrates `export function` declarations, export lists, the removed wrappers and pages that already call `eco.page()`. MDX pages keep their `getMetadata` export, since they cannot call `eco.page()`. The React client-graph boundary no longer special-cases the legacy exports.

- [#1039](https://github.com/ecopages/ecopages/pull/1039) [`c093be3`](https://github.com/ecopages/ecopages/commit/c093be3141227ffb65566e7092c264b5b54b00b6) Thanks [@andeeplus](https://github.com/andeeplus)! - `ecopages start` from a complete build no longer plans routes at boot: it restores the asset ledger, seals it, and serves every Page, explicit view (`ctx.render`) and error page from what `ecopages build` recorded. Boot runs no route data hook and does not grow with the number of routes. A request compiles and writes nothing; a dependency the build did not record fails with "Run `ecopages build` again". A start from the source tree restores no ledger, so it never serves outputs older than its sources.

    To make that complete, `ecopages build` now records every dependency it processes, content scripts and stylesheets included, plans the views the server entry imports, bundles a hydrated React Page without the router in the app-wide build, and processes each planned route's dependencies before it writes the ledger. Static export renders each Page with the preparation its plan made, so data hooks still run once per Page, and a route instance that fails to plan fails the build unless the build keeps going past page failures (a route template or an imported view, planned without request props, logs a warning instead). Under a sealed start, a `cache: 'dynamic'` Page whose dependencies appear only at render time, or depend on per-request props, fails with "Run `ecopages build` again" instead of compiling. `processed-assets.json` is now version 3 and no longer lists route instances; run `ecopages build` again before `ecopages start`.

    The Lit static-render worker restores the ledger of the build it renders for, so an earlier build in the configured `distDir` no longer breaks Lit Pages.

    Breaking for Integration authors: `restoreProductionPageBrowserGraphs` from `@ecopages/core/build` is now `restoreProductionBrowserBuild(appConfig, { seal })`; `IntegrationRenderer.buildGroupedGraphBuildPlan` and `prebuildProductionPageBrowserGraph` are replaced by `planProductionRoutes`, which returns the plan, a `prepare` step and each instance's preparation, and `execute` accepts that preparation; `resolvePageBrowserGraphForFile` and `resolvePageBrowserGraphForRoute` are removed. A `collectPageBrowserGraphContribution` hook now returns a `PageBrowserGraphDeclaration`, which has no `assets`. A `prepareAssetDependencies` hook should return new dependency objects named from their own content, so every batch keys a script the same. `loadEcoPagesConfig` accepts `directories` to replace the configured `distDir` and `workDir`.

### Patch Changes

- [#1122](https://github.com/ecopages/ecopages/pull/1122) [`834edb8`](https://github.com/ecopages/ecopages/commit/834edb8ec025c10f08eada32ccbae6ffa80f6449) Thanks [@andeeplus](https://github.com/andeeplus)! - Discover the extensions the stylesheet Processor declares in MDX documents. An `.mdx` page that writes `import './card.scss'` now links the processed stylesheet when the registered Processor declares `*.scss`, as a `.tsx` page already did. `createMdxLoaderPlugin` of `@ecopages/mdx/core` takes the app's stylesheet kinds as `stylesheets`; build them with the new `getStylesheetKinds` of `@ecopages/core/integration`. A side-effect import of a package file with a declared non-`.css` extension, such as `some-lib/theme.scss`, now fails the build naming the importer and the file, because packages must ship built CSS.

- [#1071](https://github.com/ecopages/ecopages/pull/1071) [`a763a03`](https://github.com/ecopages/ecopages/commit/a763a036b9dc7831cc5eb26b60080f7781d417b2) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `@ecopages/file-system/path`, path operations that always return forward slashes, with converters from native paths and `file:` URLs. `fileSystem.realpath`, `glob`, `readdir`, `readlink`, `mkdtemp` and watcher events now return paths in that form on Windows.

    Ecopages now holds every path in that form, so on Windows paths no longer leak backslashes into URLs, cache keys and generated imports, and a separator difference no longer breaks a path comparison. On Windows, resolved config paths (`rootDir` and `absolutePaths.*`) and the paths build plugins receive in `onResolve`, `onLoad` and `transform` are now forward-slash paths such as `D:/app/src/page.tsx`. A server build with `preserveModules` also names a module on another drive than its root instead of failing.

- [#1120](https://github.com/ecopages/ecopages/pull/1120) [`3e17c88`](https://github.com/ecopages/ecopages/commit/3e17c88cea628005d1db0e69f5d3545db983962e) Thanks [@andeeplus](https://github.com/andeeplus)! - An Integration's `ssrScriptPreload` is now the only statement of whether its renderer preloads `ssr: true` scripts. A renderer gets its `CustomElementScriptPreloader` from `createSsrScriptPreloader()` in its hook factory options, which throws when the Integration declares no `ssrScriptPreload`, and `getRenderer()` throws when an Integration declares one but its renderer builds no preloader. Before, the two could disagree and the scripts were silently left unevaluated.

    Core also assigns the `ssr: true` scripts once per Page render, over the whole tree, instead of once per renderer hook. A script declared on both a Kita Component and an Ecopages JSX Component is now evaluated once, by Ecopages JSX, whichever Integration owns the Page. A Page owned by an Integration without a preloader, such as Kita, now also has the scripts it hands to Lit evaluated before it renders.

    A Page lists the global scripts of every Integration it uses from each plugin's `getResolvedIntegrationDependencies()`; the owner's no longer come from the render session.

    Breaking:

    - `CustomElementScriptPreloaderOptions` loses `enabled`, and a renderer no longer constructs a preloader. Call `createSsrScriptPreloader({ integrationName, cacheScope, importServerModule, logLabel })` from the hook factory options and declare `ssrScriptPreload` on the plugin.
    - `collectCustomElementSsrPreloadScripts` is replaced by `assignSsrPreloadScripts`, which returns every Integration's scripts as a `SsrScriptAssignment` map. `CustomElementScriptPreloader` gains `preloadAssigned()` and `preloadScripts()`.
    - `IntegrationRenderer.resolveRouteDependencies` returns `resolvedDependencies` only; `integrationDependencies` is gone, and `createRenderSession()` takes no argument.
    - A renderer outside a configured app, such as a test that builds a Lit or Ecopages JSX renderer by hand, needs the plugin in `appConfig.integrations`.

- [#1101](https://github.com/ecopages/ecopages/pull/1101) [`378442a`](https://github.com/ecopages/ecopages/commit/378442a0666b6a8a5a587f7791706a10ea4c0e35) Thanks [@andeeplus](https://github.com/andeeplus)! - An `ssr: true` script is now evaluated on the server by one preloader, the one for the Integration that owns it. With Radiant, a script on an Ecopages JSX Component goes to Ecopages JSX. Lit evaluates the scripts of Lit Components and of Components whose Integration has no preloader, such as Kita or React. Before, Lit also evaluated Radiant scripts on a Lit Page, so Radiant's server graph loaded twice.

    A Page also lists every Integration's global scripts in config order, before its Component scripts, whichever Integration owns it. Before, the owning Integration's came after the foreign ones.

    Breaking:

    - An Integration with a custom-element preloader declares which scripts it evaluates with `ssrScriptPreload` (`'own'` or `'own-and-foreign'`) on `IntegrationPlugin`, and its renderer gets the preloader from `createSsrScriptPreloader()` in the hook factory options.

- [#1116](https://github.com/ecopages/ecopages/pull/1116) [`711dce1`](https://github.com/ecopages/ecopages/commit/711dce1055e730c1d5cc845545f0670de20403bc) Thanks [@andeeplus](https://github.com/andeeplus)! - The `@ecopages/jsx` and `@ecopages/radiant` peer and dependency ranges move to `^0.8.2` (`@ecopages/signals` `^0.8.2`, `@ecopages/radiant-ui` `^0.3.4` in the templates). Update them in your app with `pnpm add @ecopages/jsx@^0.8.2 @ecopages/radiant@^0.8.2 @ecopages/signals@^0.8.2`.

    Radiant 0.8 removes `<slot>`: a host that renders its children uses `{this.slotted}` (and `this.slottedElements` in place of `@querySlot` and `getSlotElements()`), and named slots become properties. Radiant and JSX 0.7 also made `className` on a native element a type error: write `class`. The `ecopages` skills and templates now describe the 0.8 model.

- Updated dependencies [[`0711bb7`](https://github.com/ecopages/ecopages/commit/0711bb77bdc1c7af2df3ce363e1a5083f1c30565), [`abb8396`](https://github.com/ecopages/ecopages/commit/abb8396523f41fc62969e0f3f0cce0880f2dc88a), [`171663f`](https://github.com/ecopages/ecopages/commit/171663fca1b0e171478d0677b0ec71f7e3d53000), [`604d6b6`](https://github.com/ecopages/ecopages/commit/604d6b6117e0225edf583c8575d9022fb0247350), [`80fd65e`](https://github.com/ecopages/ecopages/commit/80fd65ee261384646ee59b7686df52cd74ba8992), [`4773d85`](https://github.com/ecopages/ecopages/commit/4773d8583d2ef74f795ddf2c7f045be339c90b2d), [`ecaf79f`](https://github.com/ecopages/ecopages/commit/ecaf79f2f0bf6dd9892e517d244c0afff8127ff6), [`9957081`](https://github.com/ecopages/ecopages/commit/9957081efba5a8fb98abedc2e31d2fc990b7809b), [`014087b`](https://github.com/ecopages/ecopages/commit/014087bb4149841fbdde98d0e0751aef2680040b), [`57c8af2`](https://github.com/ecopages/ecopages/commit/57c8af26ec775fa886c8bc3553a7741ce27d4d98), [`423a59b`](https://github.com/ecopages/ecopages/commit/423a59bbb66dc8c5aba5f33acdc62430d88df189), [`5afc28d`](https://github.com/ecopages/ecopages/commit/5afc28df3bb7f45f15950e53daf0f969229b0ab4), [`f26326d`](https://github.com/ecopages/ecopages/commit/f26326dbd1aaa44fbde18047ea321caf9921330e), [`66fde2f`](https://github.com/ecopages/ecopages/commit/66fde2fde0e6893e07cdc408f4e3e96f4a5fbd7a), [`43c3a42`](https://github.com/ecopages/ecopages/commit/43c3a42dad0f1d6899f4e87fc54f3cd6694a6cc7), [`f5ec852`](https://github.com/ecopages/ecopages/commit/f5ec852827eaaa8fca00c74b35192822ce1af145), [`90cb9ea`](https://github.com/ecopages/ecopages/commit/90cb9eaa22f847c5860748b0654f1b1b05530731), [`5e56009`](https://github.com/ecopages/ecopages/commit/5e56009967d6e84b57f03856da45b3feff1e85ad), [`b76f196`](https://github.com/ecopages/ecopages/commit/b76f196a37e8a04c656cd56b31e1c7a4c5aa970a), [`883a20c`](https://github.com/ecopages/ecopages/commit/883a20cd8320e5e23c35b46320f02d990e2ecc70), [`f3fdb55`](https://github.com/ecopages/ecopages/commit/f3fdb55f7b061b3624aa66778e7b2d2042faab65), [`f887c63`](https://github.com/ecopages/ecopages/commit/f887c6394398d7580190ace4218661ba6bbd7022), [`58f59ab`](https://github.com/ecopages/ecopages/commit/58f59ab2b4caa8388439aba2a433ca7a80f50d10), [`af37fe8`](https://github.com/ecopages/ecopages/commit/af37fe8bc0faf3d632ef328b13c8b376a22105b8), [`bdd5c06`](https://github.com/ecopages/ecopages/commit/bdd5c06d404a8d58e5776508a8d7c6b3511443f1), [`b76f196`](https://github.com/ecopages/ecopages/commit/b76f196a37e8a04c656cd56b31e1c7a4c5aa970a), [`efa15e8`](https://github.com/ecopages/ecopages/commit/efa15e8f5aab9479c7aa86dd3118b4b6ee43eb8b), [`f74dd62`](https://github.com/ecopages/ecopages/commit/f74dd62fb0a714ddf398b9683e4113b6466e3e9d), [`a0c9373`](https://github.com/ecopages/ecopages/commit/a0c9373acab41b6c75a245e4530e5fb21708b449), [`834edb8`](https://github.com/ecopages/ecopages/commit/834edb8ec025c10f08eada32ccbae6ffa80f6449), [`cf135b1`](https://github.com/ecopages/ecopages/commit/cf135b1a02e5bc61b4e297a84d7435fd3304396c), [`2608e0a`](https://github.com/ecopages/ecopages/commit/2608e0ad83cb684711579703983306da779cf6cb), [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`719419c`](https://github.com/ecopages/ecopages/commit/719419c1229af6ace2f8d747c25fa5be57d5c9c9), [`a763a03`](https://github.com/ecopages/ecopages/commit/a763a036b9dc7831cc5eb26b60080f7781d417b2), [`e0e8cb6`](https://github.com/ecopages/ecopages/commit/e0e8cb646a282055bad038c2fed98ede3f0d478c), [`121be12`](https://github.com/ecopages/ecopages/commit/121be12940d6c3e68c602178b6f4e4a9c1756ba9), [`f14c921`](https://github.com/ecopages/ecopages/commit/f14c9213b440f535e0261810440911921671bb35), [`0a0e9cd`](https://github.com/ecopages/ecopages/commit/0a0e9cdeff94077bf63d20678db3dd54c195b221), [`3573a51`](https://github.com/ecopages/ecopages/commit/3573a51150f36202228b6982bc0506f2b0168858), [`631d8de`](https://github.com/ecopages/ecopages/commit/631d8de32a3f46ea4d36a87c1015295895c53baf), [`b8d7d41`](https://github.com/ecopages/ecopages/commit/b8d7d418befab0cba03dffc34cb4f2b815bc0803), [`f6deeef`](https://github.com/ecopages/ecopages/commit/f6deeef6871846009748ad85e5ed95fc0f71890a), [`823234c`](https://github.com/ecopages/ecopages/commit/823234cf54364d857b6844a12ac74ad15c08d368), [`98115a8`](https://github.com/ecopages/ecopages/commit/98115a8c7cabd1c494f27c712a9a11de23a9cd7e), [`3ca010e`](https://github.com/ecopages/ecopages/commit/3ca010e0e853dbf620003c74d3f539d37389f4cd), [`3e17c88`](https://github.com/ecopages/ecopages/commit/3e17c88cea628005d1db0e69f5d3545db983962e), [`a918f0c`](https://github.com/ecopages/ecopages/commit/a918f0c46eebb59d80e3e8eea4c7d684edd64770), [`c9cd54a`](https://github.com/ecopages/ecopages/commit/c9cd54ab0554239ea55dea3395c263067fa2f5f5), [`a91d95f`](https://github.com/ecopages/ecopages/commit/a91d95f0a4d058a3da443f4044d3bd7542a7c242), [`4499261`](https://github.com/ecopages/ecopages/commit/449926197fa2bc41e7e4b180c5c4a491d89a7cea), [`a13ca81`](https://github.com/ecopages/ecopages/commit/a13ca81cfa488ab9fe65830ccc2329cbb6a0c8a9), [`57f6c2a`](https://github.com/ecopages/ecopages/commit/57f6c2a262ab0b1b01d41f9e557ea0581d09f4cf), [`c605ac6`](https://github.com/ecopages/ecopages/commit/c605ac69ac0c5159472c375289854800037462aa), [`bbb8bdd`](https://github.com/ecopages/ecopages/commit/bbb8bdd3a740df1fe4fd3af6331ecf482f6f5ab6), [`a8cb035`](https://github.com/ecopages/ecopages/commit/a8cb0355a62aa5d7e46bcaaef4d33055355ef1d6), [`c093be3`](https://github.com/ecopages/ecopages/commit/c093be3141227ffb65566e7092c264b5b54b00b6), [`a80bb61`](https://github.com/ecopages/ecopages/commit/a80bb61aabae07909a96fc67e42cb3c81ae18549), [`378442a`](https://github.com/ecopages/ecopages/commit/378442a0666b6a8a5a587f7791706a10ea4c0e35), [`c904fb2`](https://github.com/ecopages/ecopages/commit/c904fb207ffcd8cb14c6127264cb5fb7ebc48979), [`2f09819`](https://github.com/ecopages/ecopages/commit/2f098197dc4cdc5e20ba92c97130630c200280f3), [`a1306ca`](https://github.com/ecopages/ecopages/commit/a1306cab979d7974d04722877b6406af30cb1cc9), [`59b51d2`](https://github.com/ecopages/ecopages/commit/59b51d269019d8ee7db74686ace6fab11b0d373f), [`eea38b2`](https://github.com/ecopages/ecopages/commit/eea38b2b330dd937d96e16cb4078d8da3b64dc26), [`b5d5a82`](https://github.com/ecopages/ecopages/commit/b5d5a8225577ceda27bd78befac6421e7d89ac45), [`8cda72b`](https://github.com/ecopages/ecopages/commit/8cda72bb22410679b850924eccd7230d9b1fcfda), [`507dca2`](https://github.com/ecopages/ecopages/commit/507dca219ea88f97bb864b0bf4c50db2c9b0456a), [`c060354`](https://github.com/ecopages/ecopages/commit/c060354edb128cd9c76959f61f7259715a21e4ee), [`71b8166`](https://github.com/ecopages/ecopages/commit/71b81664c98516027522afe5285697b3eaccc966), [`a038b9b`](https://github.com/ecopages/ecopages/commit/a038b9b3845fc1b7644fe5c3b468cf7b162b68b9)]:
    - @ecopages/core@0.7.0
    - @ecopages/mdx@0.7.0
    - @ecopages/file-system@0.7.0

## 0.6.1

### Patch Changes

- Updated dependencies [[`e5c1162`](https://github.com/ecopages/ecopages/commit/e5c1162e3dd59d624d8ef72d9f4152e0b664c2e0), [`c3ba059`](https://github.com/ecopages/ecopages/commit/c3ba0598653139c9cde15bcb6164847017ba5009)]:
    - @ecopages/core@0.6.1
    - @ecopages/mdx@0.6.1
    - @ecopages/file-system@0.6.1

## 0.6.0

### Minor Changes

- [#916](https://github.com/ecopages/ecopages/pull/916) [`09f64d9`](https://github.com/ecopages/ecopages/commit/09f64d954261b842c7cfbb64607ef9f8119ede06) Thanks [@andeeplus](https://github.com/andeeplus)! - Require `@ecopages/jsx`, `@ecopages/radiant`, and `@ecopages/signals` 0.6.0, and `@ecopages/radiant-ui` 0.3.0.

    Radiant 0.6.0 needs `@ecopages/jsx` 0.6.0. Apps still on 0.5 must upgrade those packages together.

### Patch Changes

- [#909](https://github.com/ecopages/ecopages/pull/909) [`3b74da3`](https://github.com/ecopages/ecopages/commit/3b74da3e25f64004e1098e25b1ca5ad63ace5e7a) Thanks [@andeeplus](https://github.com/andeeplus)! - Install the server DOM once at startup, Radiant first and Lit second, so Lit elements still render after a Radiant element in the same process.
- Updated dependencies [[`a059041`](https://github.com/ecopages/ecopages/commit/a0590417e2e9909eecd0db7873597965aded52c8), [`6c6a6bf`](https://github.com/ecopages/ecopages/commit/6c6a6bf1f58aa14d43f370b27f03a3be8b20f8f8), [`9652bc3`](https://github.com/ecopages/ecopages/commit/9652bc34afb2f092360bfd57c68350419ff29cd7), [`0d8d251`](https://github.com/ecopages/ecopages/commit/0d8d251dd38991277e454dcdddd6f9faf5b3ef98), [`e8e4344`](https://github.com/ecopages/ecopages/commit/e8e4344aaf001403b77aa9a4946ff9e9ea20c748), [`3b74da3`](https://github.com/ecopages/ecopages/commit/3b74da3e25f64004e1098e25b1ca5ad63ace5e7a), [`0a9c069`](https://github.com/ecopages/ecopages/commit/0a9c0692dee75708854b20d0bad19c7b671bc2b1), [`a79e6f9`](https://github.com/ecopages/ecopages/commit/a79e6f9ed70e135f489ba4d728af7b52f62ff738), [`b5f1c8b`](https://github.com/ecopages/ecopages/commit/b5f1c8bdd7d466783f0df9e2ca145fa89636aba9), [`cfd553a`](https://github.com/ecopages/ecopages/commit/cfd553a4faa19c494c8c39d28e86d3b841d5eb93), [`73e4a03`](https://github.com/ecopages/ecopages/commit/73e4a03df266f1272882a90f0a60fe15e85996f4), [`253b702`](https://github.com/ecopages/ecopages/commit/253b702a7622e69af6b6d5c19ea92a2de5358ba0), [`40c661d`](https://github.com/ecopages/ecopages/commit/40c661d3841d3117a261efc181fb9af4ba63707e), [`ea0d42d`](https://github.com/ecopages/ecopages/commit/ea0d42d4eb0368bfd2d93e5bb5e8a706d32eaa95), [`fbacb7c`](https://github.com/ecopages/ecopages/commit/fbacb7cd1a9d73c13776fa570d1fe53b84cd2d96), [`2d92e9f`](https://github.com/ecopages/ecopages/commit/2d92e9f9c81f5f993ea8b7f61342365f0aafa7d8), [`6b8b8ac`](https://github.com/ecopages/ecopages/commit/6b8b8acf46f0853930aeb25370bce38674ef623e)]:
    - @ecopages/core@0.6.0
    - @ecopages/file-system@0.6.0
    - @ecopages/mdx@0.6.0

## 0.5.0

### Minor Changes

- [#888](https://github.com/ecopages/ecopages/pull/888) [`c143a6e`](https://github.com/ecopages/ecopages/commit/c143a6e3a6c039954c9d094ededb27034c1bddc7) Thanks [@andeeplus](https://github.com/andeeplus)! - Route render errors are wrapped only by core, as `Error rendering page`, keeping the original error as `cause` and passing an `HttpError` through. React no longer prefixes `Failed to render component`; Ecopages JSX no longer prefixes `Error rendering component`.

- [#887](https://github.com/ecopages/ecopages/pull/887) [`09da5cf`](https://github.com/ecopages/ecopages/commit/09da5cf45c20d5cb155c13123f396e98fd4d9d1c) Thanks [@andeeplus](https://github.com/andeeplus)! - A page's stylesheets and scripts are now collected once, before the page renders, from the Dependencies of every component the route declares and from the Page's `dependencies`. Rendering no longer adds assets.

    **Breaking for apps:** a Foreign Child the route never declares now renders in production without its stylesheets and scripts; a development render fails for it when its parent has a declared Foreign Child descendant. To migrate, import the component statically from the module that declares it with `eco.component()`, list it in its parent's `dependencies.components`, or return it in `components` from the Page's `dependencies` function.

    **Breaking for Integration authors:**

    - `ComponentRenderResult` no longer has `assets`. A `renderComponent` hook returns the component's HTML, `canAttachAttributes`, `integrationName` and optional `rootAttributes`; declare the component's files in its Dependencies instead of returning them.
    - `DocumentShellComposeChildrenResult` is now `{ children }`, and `DocumentShellComposeChildrenContext` no longer has `primaryRender`.
    - `PageClientBrowserAssets` no longer has `islandRenderAssetsByFile`, and `PageClientBuildEntry` no longer has `islandFile`; a `buildIslandClientAssets` hook returns its island and lazy-entry assets in `processedAssets` only.
    - The hook factory no longer receives `resolveComponentDependencies()`.
    - `@ecopages/core/integration` no longer exports `mergePageBrowserGraph()`; the page package is final once prepared, so there is nothing to merge a page browser graph into.
    - For `IntegrationRenderer` subclasses: `appendProcessedDependencies()`, `getActiveIslandRenderAssets()` and `collectIslandRenderAssets()` are removed, as are `dedupeProcessedAssets()`, `injectPageAssets()` and `applyAttributesToFirstBodyElement()` on `this.htmlTransformer`, `resolveQueuedForeignSubtrees()` resolves to the HTML string, and `transformRouteResponse()` reads the page package from its render options instead of a separate argument.

### Patch Changes

- Updated dependencies [[`febb034`](https://github.com/ecopages/ecopages/commit/febb0347326a0a985c8c1ede038cd325810723f6), [`c143a6e`](https://github.com/ecopages/ecopages/commit/c143a6e3a6c039954c9d094ededb27034c1bddc7), [`d551580`](https://github.com/ecopages/ecopages/commit/d55158002bf16b02057eb8b434d60a34a0dd1149), [`bf42314`](https://github.com/ecopages/ecopages/commit/bf42314d5369348a99cae49ebb0680505c0fe3d4), [`7a2649d`](https://github.com/ecopages/ecopages/commit/7a2649ddf4500f6c9b205ad68b3fb89cd79ba789), [`fbc00ac`](https://github.com/ecopages/ecopages/commit/fbc00ac4c2d4fdbd856f1fd3bb0d4f4d3ed90f77), [`09da5cf`](https://github.com/ecopages/ecopages/commit/09da5cf45c20d5cb155c13123f396e98fd4d9d1c), [`92c017e`](https://github.com/ecopages/ecopages/commit/92c017ea24cf86d56c315e0cc56f1b9fef228115)]:
    - @ecopages/core@0.5.0
    - @ecopages/mdx@0.5.0
    - @ecopages/file-system@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [[`711ae17`](https://github.com/ecopages/ecopages/commit/711ae174bab888f316d7de402174f95620558859), [`fd88c3a`](https://github.com/ecopages/ecopages/commit/fd88c3ab8a07a4c7248b6fbcd8d35a71cb176ac1), [`43e3d43`](https://github.com/ecopages/ecopages/commit/43e3d43d43e5fd585231c84f0f2c2690a2047ad4), [`4e4c1c4`](https://github.com/ecopages/ecopages/commit/4e4c1c4a6a55a0b4005e727274b8eb32665e7a5a), [`2db3a30`](https://github.com/ecopages/ecopages/commit/2db3a30bc9666b2896d30be3ec623602d2d488ea), [`9370261`](https://github.com/ecopages/ecopages/commit/9370261c7e68b321b6ccad5feec57e2b1a276857)]:
    - @ecopages/core@0.4.0
    - @ecopages/mdx@0.4.0
    - @ecopages/file-system@0.4.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`4026351`](https://github.com/ecopages/ecopages/commit/40263519401705b54e90efc8ce93c2bf70cdb9e5), [`a7e4217`](https://github.com/ecopages/ecopages/commit/a7e42178e12300d0bdb19fe1ac89b67c6c197a76), [`3db914f`](https://github.com/ecopages/ecopages/commit/3db914f33894366b48a011c78b326d59d1f668a9), [`c9e99d6`](https://github.com/ecopages/ecopages/commit/c9e99d6dd7caf30bc39549b3b037fbb247041c93), [`e8985f1`](https://github.com/ecopages/ecopages/commit/e8985f10b5434c191e8308368fb119390aa53c1c)]:
    - @ecopages/file-system@0.3.2
    - @ecopages/core@0.3.2
    - @ecopages/mdx@0.3.2

## 0.3.1

### Patch Changes

- Updated dependencies [[`8ebf1bf`](https://github.com/ecopages/ecopages/commit/8ebf1bf200754867a666b8cfc4bcbb32d55c0381), [`6d58f32`](https://github.com/ecopages/ecopages/commit/6d58f32800199fb5e6dbc15cbdc2309bbdd5ea34), [`db6ec28`](https://github.com/ecopages/ecopages/commit/db6ec28fbb674ff716f70b2f441b13f4f3101772), [`d7a5bee`](https://github.com/ecopages/ecopages/commit/d7a5bee78fc670398b50b5da215c5d91cdccddbd), [`c2cd071`](https://github.com/ecopages/ecopages/commit/c2cd071b724888f5d0af6fe7c52bb33914f9e539), [`b0e4a80`](https://github.com/ecopages/ecopages/commit/b0e4a801a32257a39d9d12acc3221706b7cfcf84), [`46b4a4a`](https://github.com/ecopages/ecopages/commit/46b4a4abf11c7d7109acc35184b26a887058d31f), [`0857ed4`](https://github.com/ecopages/ecopages/commit/0857ed44eb12f0cba2e47c257a56491ba3448021), [`040c48d`](https://github.com/ecopages/ecopages/commit/040c48d2e24d50f943c098a29ff74a3512cfddf4), [`15c4275`](https://github.com/ecopages/ecopages/commit/15c4275e5c757e3e66b28ad77797293829362dd4), [`3d2c2ae`](https://github.com/ecopages/ecopages/commit/3d2c2ae819af1f97af68c38a14a576d157a8d65a), [`7d1280e`](https://github.com/ecopages/ecopages/commit/7d1280ef02b176e304ed70c6e70e0bb4db1e1d46), [`a2817ae`](https://github.com/ecopages/ecopages/commit/a2817aeea7d817a2c1ca26494f4e98e8ae97db36), [`093a31d`](https://github.com/ecopages/ecopages/commit/093a31d8ef94966682c0075b029b71806116a189), [`559d4ae`](https://github.com/ecopages/ecopages/commit/559d4aecde62fb90762394124755b8603807652b), [`ad66534`](https://github.com/ecopages/ecopages/commit/ad665347bffcef339e8eb4a405f136b249e7c58e), [`08485ba`](https://github.com/ecopages/ecopages/commit/08485ba56bbf8d4c245b4cae4dc1329a7d214e21), [`87c0399`](https://github.com/ecopages/ecopages/commit/87c039971a4474e197eed65425a9b5477644efbe), [`f2d71bc`](https://github.com/ecopages/ecopages/commit/f2d71bce7f02ba8103bb33700f336882dceb59e3)]:
    - @ecopages/core@0.3.1
    - @ecopages/file-system@0.3.1
    - @ecopages/mdx@0.3.1

## 0.3.0

### Minor Changes

- [#535](https://github.com/ecopages/ecopages/pull/535) [`3e5807e`](https://github.com/ecopages/ecopages/commit/3e5807e6c687cf3df90674b30c1a9bdbf3ce12a3) Thanks [@andeeplus](https://github.com/andeeplus)! - Island and lazy-entry browser modules for a Page are emitted together. Hydration scripts use the emitted URLs, so islands that import the same app module share one browser module instance.

- [#722](https://github.com/ecopages/ecopages/pull/722) [`b6a980d`](https://github.com/ecopages/ecopages/commit/b6a980d41c5d9a2d672d6cee1600a0d55d74955e) Thanks [@andeeplus](https://github.com/andeeplus)! - Simplify the plugin lifecycle contract and move collection builds to the content processor.
  Static export also reconciles the Lit render worker with the export base URL when setup used a different runtime origin.

    **Breaking:**

    - Remove `Processor.collectDevPrewarmPaths()`; the content processor adds its collection paths to `appConfig.devPrewarmPaths` from `setup()`.
    - Remove `Processor.invalidateServerArtifacts()` and the core collection-build subpath. Collection module builds and cache invalidation now belong to `@ecopages/content-processor`.
    - Remove `prepareBuildContributions()`. Core reads pure `plugins(app)` once during finalization; processors and integrations create needed state in `setup()` or lazily in their build callbacks. The `buildContributionsPrepared` flags and Image processor Lit-worker guard are removed.
    - Replace Integration setters `setConfig()`, `setRuntimeOrigin()`, `setHmrManager()`, and `initializeAssetDefinitionService()`, plus `createRendererOptions()`, `attachRendererRuntimeServices()`, and `initializeRenderer()`, with `setup(ctx)` and `createRenderer(base)`. Replace `getHmrStrategy()` with `hmr(ctx)`. `browserRuntimeManifest` is constructor data.
    - Replace `beforeStaticExport()` with `staticExport(ctx)`, which may return a release function that core awaits after export.
    - Core calls Integration `teardown()` after static-export releases, including when route discovery or generation fails.
    - Replace the abstract Processor `process()` contract with optional `transformStylesheet(css, file)`. Replace PostCSS `matchesFileFilter()` with the capability `filter` field.
    - Remove the `sourceTransforms` app option and the `EcoSourceTransform`, `mergeSourceTransformPlugins()`, and `getAppSourceTransforms()` APIs. Use build plugins with `transform`; core's component identity transform is now an internal build plugin.

- [#688](https://github.com/ecopages/ecopages/pull/688) [`e870f8c`](https://github.com/ecopages/ecopages/commit/e870f8c68c0ec6c7d04596220367b3a5bc961f2d) Thanks [@andeeplus](https://github.com/andeeplus)! - Plugins and Processors have one build phase. Core reads each `plugins(app)` once while finalizing the config and runs nothing else of a Processor there, so a Processor whose `setup()` fails no longer fails config loading, and collection generation, image syncing and PostCSS config loading no longer run during finalization.

    The content processor generates its collection modules in `setup()`, and a build that resolves a collection before then waits for the same generation. PostCSS loads its plugin list on the first stylesheet transform. `ecopages build` and `ecopages preview` now empty `dist/` and set Processors up before the router reads any Page, so a dynamic Page's `getStaticPaths()` can read what a Processor generates in `setup()`. The image processor restores and optimizes images in `setup()` and no longer has a Lit worker guard, because core already skips Processor setup in the Lit worker.

    **Breaking:**

    - `Processor.prepareBuildContributions()` and `IntegrationPlugin.prepareBuildContributions()` are gone. Move the work that reads or writes files into `setup()`, and the plugin list into `plugins(app)`. When a build can run before `setup()`, start the work from the plugin's own callback and share one promise between callers.
    - `plugins` is a method, `plugins(app: EcoPagesAppConfig): EcoBuildPlugin[]`, on `Processor` and `IntegrationPlugin`, no longer a getter or a field. Change `get plugins() { return [...] }` and `plugins = [...]` to `override plugins(app) { return [...] }`. It must not do I/O, and `Processor` no longer requires subclasses to declare it: the default returns no plugins.
    - `ecopages types` now sets the Processors up, because they write their virtual-module types in `setup()`. Image optimization and the first PostCSS pass run as part of it.
    - `PostCssProcessorPlugin.processSync()` is gone. It had no callers and ran no PostCSS plugin until a `transformStylesheet()` call had loaded them; use `transformStylesheet()`.
    - `sealAppBuildManifest()` is synchronous.

- [#745](https://github.com/ecopages/ecopages/pull/745) [`bf2c0e4`](https://github.com/ecopages/ecopages/commit/bf2c0e4e14231f456cc9c7bc23edbcd63b72fbcf) Thanks [@andeeplus](https://github.com/andeeplus)! - Require `@ecopages/jsx`, `@ecopages/radiant`, and `@ecopages/signals` 0.4, and `@ecopages/radiant-ui` 0.2. The previous ranges included the broken 0.3.0 release and stopped before 0.4.0.

- [#516](https://github.com/ecopages/ecopages/pull/516) [`93ec91b`](https://github.com/ecopages/ecopages/commit/93ec91b5de06086b0973cb07a9c079e7fd4378d0) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the `rendererModules` option from Integration renderers. No host passed it, so renderers always used the app's `html` template and added no island client script; that stays the behaviour.

    **Breaking:** `initializeRenderer()` on Integration plugins takes no arguments, and renderer constructors no longer accept `rendererModules`. Drop the option where a custom Integration passes it or overrides `initializeRenderer(options)`.

- [#596](https://github.com/ecopages/ecopages/pull/596) [`c15eec0`](https://github.com/ecopages/ecopages/commit/c15eec0a9a178981e4ec05d70d0132c6c9214a37) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove `enabled` from React and Ecopages JSX MDX options. Providing the `mdx` object now enables MDX; omit it to
  disable MDX. Move remark, rehype, and recma plugin lists from `compilerOptions` to the top level of the `mdx` options.

### Patch Changes

- [#746](https://github.com/ecopages/ecopages/pull/746) [`6fe17cc`](https://github.com/ecopages/ecopages/commit/6fe17ccccf977175d293e41f3d54c0cfdfb4d05c) Thanks [@andeeplus](https://github.com/andeeplus)! - Render the JSX children of a Radiant host inside the host's context providers during SSR. A context consumer passed as a child of a provider host now resolves that provider in the server HTML instead of rendering its fallback state until it connects in the browser. Requires Radiant 0.4.

- [#478](https://github.com/ecopages/ecopages/pull/478) [`e749563`](https://github.com/ecopages/ecopages/commit/e749563892ca1b3c9a7cce6b968a35e0fe895fd0) Thanks [@andeeplus](https://github.com/andeeplus)! - Mark a component as an island only when it ships its own client script, excluding the scripts of Foreign Children (components of another integration nested inside it, whether declared in `dependencies.components` or rendered inside it). A Lit, Ecopages JSX, KitaJS, MDX or HTML component without scripts that wraps an island of another integration no longer gets `data-eco-component-id` or `data-eco-island-integration` on its root. The Page still receives every script.

    **Breaking:** `finalizeIslandComponentRender()` takes a required third argument. Custom integrations must pass the component's own assets, excluding those of Foreign Children, separately from the merged `assets` of the render result.

- [#711](https://github.com/ecopages/ecopages/pull/711) [`f4fdb10`](https://github.com/ecopages/ecopages/commit/f4fdb102f269375d352be0c4e751b07238399863) Thanks [@andeeplus](https://github.com/andeeplus)! - Move render and development per-app state (Page Browser Graph session, page cache, server invalidation state, entrypoint dependency graph, module loader, integration activation map, runtime asset preparation state, HTML Page module-script state, and registered script entrypoint change handlers) onto `AppRuntime`, delete the remaining per-config `WeakMap`/`WeakSet` stores and `getApp*`/`setApp*`/`registerApp*` accessors, and remove `runtime` from `EcoPagesAppConfig`.

    **Breaking:** `EcoPagesAppConfig.runtime` is removed. Read and update per-app runtime state through `requireAppRuntime(appConfig)` from `@ecopages/core/config/app-runtime`, and pass a finalized `EcoPagesAppConfig` to core render, cache, and development services.

- [#711](https://github.com/ecopages/ecopages/pull/711) [`f4fdb10`](https://github.com/ecopages/ecopages/commit/f4fdb102f269375d352be0c4e751b07238399863) Thanks [@andeeplus](https://github.com/andeeplus)! - Read runtime `origin` and `hmr` directly from `AppRuntime`, remove `RouteRendererFactory.setRuntimeOrigin()`, `IntegrationPlugin.setRuntimeOrigin()`, and mutable `runtimeOrigin` copies across adapters, route renderers, and integrations, and register script-entrypoint change handlers on the per-session HMR manager (`IHmrManager.onScriptEntrypointChanged`) instead of `AppRuntime`.

    **Breaking:** `IntegrationPlugin.setRuntimeOrigin()`, `IntegrationPlugin.runtimeOrigin`, `RouteRendererFactory.setRuntimeOrigin()`, `RouteRendererFactory.runtimeOrigin`, `IntegrationRendererOptions.runtimeOrigin`, the `runtimeOrigin` constructor option on `RouteRendererFactory`, `ServerAdapterOptions`, `NodeServerAdapterParams`, and `ServerStaticBuilderParams`, and `AppRuntime.registeredScriptEntrypointChangeHandlers` are removed. Read and update the active origin through `requireAppRuntime(appConfig).origin`, read the active HMR manager from `requireAppRuntime(appConfig).hmr`, and register script-entrypoint change handlers via `hmrManager.onScriptEntrypointChanged(handler)`.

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

- [#734](https://github.com/ecopages/ecopages/pull/734) [`eaee971`](https://github.com/ecopages/ecopages/commit/eaee9713018daf454b98ad6219f29e78f0cb8644) Thanks [@andeeplus](https://github.com/andeeplus)! - Restore registered Ecopages JSX page HMR and avoid duplicate public asset copies during export setup.

- [#541](https://github.com/ecopages/ecopages/pull/541) [`829b699`](https://github.com/ecopages/ecopages/commit/829b69950d5b8820fdb79f9bb691d3537995e91d) Thanks [@andeeplus](https://github.com/andeeplus)! - Vite no longer warns that the app config loader and Radiant SSR runtime dynamic imports cannot be analyzed. Those specifiers are resolved at runtime on purpose.
- Updated dependencies [[`01a2e7f`](https://github.com/ecopages/ecopages/commit/01a2e7f415d0e7002d4e46ed823ca569bbec85e4), [`44ec56c`](https://github.com/ecopages/ecopages/commit/44ec56c0da5dab7f6df2b02f8ef4b5ef06a4addb), [`ffb4dc3`](https://github.com/ecopages/ecopages/commit/ffb4dc39fb0d4d5121b2ad7a41c042d3feb3e717), [`a0e4687`](https://github.com/ecopages/ecopages/commit/a0e468747450384bb62f552b0e819aaf6e782a4d), [`0e04ec6`](https://github.com/ecopages/ecopages/commit/0e04ec6008ca04f8de1ea6cb48377141f454d372), [`294a354`](https://github.com/ecopages/ecopages/commit/294a3544a444fcc2408374c65c0725a1810edfed), [`a16f0e1`](https://github.com/ecopages/ecopages/commit/a16f0e1dcbc4e42dcb2ddaa2ac44a48f9ce2aa43), [`8e732e3`](https://github.com/ecopages/ecopages/commit/8e732e328ccba1b9595b9bd8cffce3bd88515a0a), [`3e5807e`](https://github.com/ecopages/ecopages/commit/3e5807e6c687cf3df90674b30c1a9bdbf3ce12a3), [`830d848`](https://github.com/ecopages/ecopages/commit/830d84888431c7b56f020edfe1509698229bb6b8), [`45ea9a1`](https://github.com/ecopages/ecopages/commit/45ea9a1e4b8dfaf37c85de8ded58c41dbeb0609b), [`2c4044d`](https://github.com/ecopages/ecopages/commit/2c4044d45467ba31f395ba404ec81c9d87147ed7), [`342eb0b`](https://github.com/ecopages/ecopages/commit/342eb0bc56df6d0c49af2dee2298dee848639e09), [`a5fd67d`](https://github.com/ecopages/ecopages/commit/a5fd67d38b5f47c81c9fefb5d6cf18845cd712ad), [`6e40453`](https://github.com/ecopages/ecopages/commit/6e4045372e195b65d2e1a96d6c36763f09fff171), [`47f2b35`](https://github.com/ecopages/ecopages/commit/47f2b350e031f92c3afa4e134a807e5ccf6630b0), [`4513b61`](https://github.com/ecopages/ecopages/commit/4513b6108ee74160c680108f8a50f1aa613d8359), [`2937034`](https://github.com/ecopages/ecopages/commit/2937034542eda4ac6cb6055f992b0ecaeb786228), [`caed6fe`](https://github.com/ecopages/ecopages/commit/caed6fea817ef0bebdd6ae9abb7b93f4ec7b94a7), [`d7c7b72`](https://github.com/ecopages/ecopages/commit/d7c7b721ff9e7961c302ac0019f31d643bb761fc), [`15a9b79`](https://github.com/ecopages/ecopages/commit/15a9b799c52d35e6c2c0ec843a1d78a24a1bcf79), [`840cca6`](https://github.com/ecopages/ecopages/commit/840cca68f800a872180289a6ac0717cb97a90e68), [`094a380`](https://github.com/ecopages/ecopages/commit/094a3805f1bf3ccb6d76e0de3831c7142ffe6b90), [`b6a980d`](https://github.com/ecopages/ecopages/commit/b6a980d41c5d9a2d672d6cee1600a0d55d74955e), [`4157f71`](https://github.com/ecopages/ecopages/commit/4157f71b9715aaef4c0e6b3cc210c9242dacd308), [`bfee9eb`](https://github.com/ecopages/ecopages/commit/bfee9eb2bbf40b9db0a0a1ebce4f0b47bafa0d32), [`5ef3dfd`](https://github.com/ecopages/ecopages/commit/5ef3dfd5884b49fe36714822aa47b80b25770927), [`80d07b4`](https://github.com/ecopages/ecopages/commit/80d07b43eec74e5b46844055c77ec7457056e343), [`af9331a`](https://github.com/ecopages/ecopages/commit/af9331af8f4f8b8e398e72159bc6a117e98e6594), [`bad4aa8`](https://github.com/ecopages/ecopages/commit/bad4aa8afa086dfd4e3b3fce4ebc10f563c701d9), [`56d5df1`](https://github.com/ecopages/ecopages/commit/56d5df1cae2a872aa9afc85bbf6ab84f6f8ce75f), [`bfb12e5`](https://github.com/ecopages/ecopages/commit/bfb12e56842b89818ae77a466371a59ef71a4b96), [`ac71172`](https://github.com/ecopages/ecopages/commit/ac71172a6b023740604add471a3828bb7debf072), [`c7177f7`](https://github.com/ecopages/ecopages/commit/c7177f781903bf846450a427b078f0e3cc9a8e2a), [`a419298`](https://github.com/ecopages/ecopages/commit/a419298f811fa4402604aaa471587c43c03f6c94), [`9d8c968`](https://github.com/ecopages/ecopages/commit/9d8c968846cebbb993a4b7f203c44fa7e6e54e44), [`32e5ab9`](https://github.com/ecopages/ecopages/commit/32e5ab9d27a43e262ad00081f11b42da32f182ac), [`a225788`](https://github.com/ecopages/ecopages/commit/a22578874431df65e86f7683a57e24aadf0ea108), [`9c3ecf5`](https://github.com/ecopages/ecopages/commit/9c3ecf571740c4e15e2c247c899daee18fdfa0ff), [`5dd032d`](https://github.com/ecopages/ecopages/commit/5dd032d588338cca493b55b55b4612c362f5139a), [`0fc9efd`](https://github.com/ecopages/ecopages/commit/0fc9efd66ae07c8f176def2aee7290dfd10d756c), [`cf5d3c0`](https://github.com/ecopages/ecopages/commit/cf5d3c016aaa8a5f41f137136f71b3d963337c2c), [`afdf6bf`](https://github.com/ecopages/ecopages/commit/afdf6bf52264f399e5b3620215436bd8e7bc086c), [`7542162`](https://github.com/ecopages/ecopages/commit/75421624b5d342e977f6b568b02e902e7610d51c), [`2c88724`](https://github.com/ecopages/ecopages/commit/2c88724c8af009832ccc9340119cdff9959f9ce2), [`53bd531`](https://github.com/ecopages/ecopages/commit/53bd531bb017ba621b013512ad4dc0f995eb170b), [`78f326c`](https://github.com/ecopages/ecopages/commit/78f326cf944968772d9128b1769b30f10dc648d3), [`30f0640`](https://github.com/ecopages/ecopages/commit/30f0640d1cfe62171bef49a2fd7573ba8fa535c7), [`267917e`](https://github.com/ecopages/ecopages/commit/267917ecfed51d00df34821d0452b466abba5140), [`b5adb2c`](https://github.com/ecopages/ecopages/commit/b5adb2c3242df9c7a634daaa5e2ca12c0b889115), [`4f6b4e9`](https://github.com/ecopages/ecopages/commit/4f6b4e9a82432e3c842d3dbecf2a0a58213d5b0c), [`fee1c6d`](https://github.com/ecopages/ecopages/commit/fee1c6d03e3816ff5b83d6348f3611393325d3a7), [`4ddc338`](https://github.com/ecopages/ecopages/commit/4ddc338513a03f076ba3705cfa83813ea74d4b9d), [`09d8c85`](https://github.com/ecopages/ecopages/commit/09d8c85c73877b010cf5626133cff8ec756dc703), [`b85997a`](https://github.com/ecopages/ecopages/commit/b85997a4457485c75cee3a2f3cc882249658198a), [`ab6456b`](https://github.com/ecopages/ecopages/commit/ab6456ba8ee47bf495ccc307bb3bc874e9fbc5e5), [`d830944`](https://github.com/ecopages/ecopages/commit/d830944931e1736ac90a2c7f20db0eb74c23e6f8), [`c6aefde`](https://github.com/ecopages/ecopages/commit/c6aefde210681db95b83a7f97c75aba86bdb7c1a), [`f764dfb`](https://github.com/ecopages/ecopages/commit/f764dfb11ec4c9bde3e82b050c6aa5d6f319a424), [`017c524`](https://github.com/ecopages/ecopages/commit/017c5244e010775ed6d760a9a4eace707a5783f0), [`1390084`](https://github.com/ecopages/ecopages/commit/139008462ec6a812dcc2a119bb95c3cb438f2bb4), [`a055062`](https://github.com/ecopages/ecopages/commit/a0550627a2ed1cf0a8020f9bc2fb1f33f780410f), [`e702d0e`](https://github.com/ecopages/ecopages/commit/e702d0ebd02396706355531fd275e6b4cf8b4dab), [`57933f0`](https://github.com/ecopages/ecopages/commit/57933f0b58f5b6a454584cc61df6c5cff4ebbfc0), [`b9095f9`](https://github.com/ecopages/ecopages/commit/b9095f9d0f163bf1071efb2e5647118d9ad9a1e0), [`a204edd`](https://github.com/ecopages/ecopages/commit/a204edd8f094fc327149ead25e685670e1114b8a), [`a73167d`](https://github.com/ecopages/ecopages/commit/a73167dcde8806b391cd9a59a33cab0a9856c038), [`d252a24`](https://github.com/ecopages/ecopages/commit/d252a24b2c7003d305bfeae09181e6f5ee0b6657), [`e749563`](https://github.com/ecopages/ecopages/commit/e749563892ca1b3c9a7cce6b968a35e0fe895fd0), [`1990d16`](https://github.com/ecopages/ecopages/commit/1990d16622d61feb39b3184699755f6eda579093), [`bd31dcb`](https://github.com/ecopages/ecopages/commit/bd31dcbba6b4402e0bad9eb067f2ba9b14c31c85), [`cee05ea`](https://github.com/ecopages/ecopages/commit/cee05eabb31dd0cf78317fd6eb19db7da4e07a87), [`87af373`](https://github.com/ecopages/ecopages/commit/87af373077358538e1bf9e46aba05870c247efeb), [`0a2c938`](https://github.com/ecopages/ecopages/commit/0a2c938528e09f0d4980646fedd40c1058a4d067), [`873e38b`](https://github.com/ecopages/ecopages/commit/873e38b4f2387f12dafe99bba080d0e1d7e5b5c4), [`71b5426`](https://github.com/ecopages/ecopages/commit/71b5426c5e818f68a1335efd632df3e239419682), [`4ff37bf`](https://github.com/ecopages/ecopages/commit/4ff37bf7f15afef272367656d5badbdda3307327), [`4abe50a`](https://github.com/ecopages/ecopages/commit/4abe50a1fb6511f15cfb980742ce6fc366c457c1), [`b84c5b9`](https://github.com/ecopages/ecopages/commit/b84c5b930f36067a4af6f3d0eb71230443aa502b), [`5aea490`](https://github.com/ecopages/ecopages/commit/5aea490205077855b55bb8fdaf2945ff8adc433c), [`f4fdb10`](https://github.com/ecopages/ecopages/commit/f4fdb102f269375d352be0c4e751b07238399863), [`1bea878`](https://github.com/ecopages/ecopages/commit/1bea878fc8edae81839704b3d8aa3f391b7b890b), [`f88f71a`](https://github.com/ecopages/ecopages/commit/f88f71a597dfb825ebea89e1bf9d8c02f98440da), [`13b96f1`](https://github.com/ecopages/ecopages/commit/13b96f1f081743b29e5edd9d1947e9d60d34c390), [`8abf88a`](https://github.com/ecopages/ecopages/commit/8abf88a25e3b8ca1a24f36864cc9ac7b1f980f33), [`cacb592`](https://github.com/ecopages/ecopages/commit/cacb59272bd03dc39f42b2d05b49070e5e01de28), [`e65a3b3`](https://github.com/ecopages/ecopages/commit/e65a3b34a6d33c453d924e0a0d2114f4f6d30e2d), [`77895ca`](https://github.com/ecopages/ecopages/commit/77895cafb53c09afd8cbf710d3f8301d563dac28), [`e35d1f0`](https://github.com/ecopages/ecopages/commit/e35d1f066fea947cc58412f6e3c1b3b1a8b2da1d), [`e870f8c`](https://github.com/ecopages/ecopages/commit/e870f8c68c0ec6c7d04596220367b3a5bc961f2d), [`0a925b0`](https://github.com/ecopages/ecopages/commit/0a925b0255c714218af27fa60aaefd0bc5f178a4), [`f4fdb10`](https://github.com/ecopages/ecopages/commit/f4fdb102f269375d352be0c4e751b07238399863), [`718bbfe`](https://github.com/ecopages/ecopages/commit/718bbfeafc24d7532328ff0fc36bdf838afe4d8f), [`f9c09f7`](https://github.com/ecopages/ecopages/commit/f9c09f7a00784dae251ccd7295e1e3570869d716), [`e2b207c`](https://github.com/ecopages/ecopages/commit/e2b207c55ac975757ef1873dc2b096890f9898fc), [`cf63e63`](https://github.com/ecopages/ecopages/commit/cf63e63f98ea8bbc2f98a1eed7f02b6ecee3798c), [`05592de`](https://github.com/ecopages/ecopages/commit/05592de5ea9db8a085c11d4467aecdfe1512cd3f), [`dfa6056`](https://github.com/ecopages/ecopages/commit/dfa6056f4ecdc4afca6122ffdc1477c69a214d78), [`c28450d`](https://github.com/ecopages/ecopages/commit/c28450d76af8de1bf0a000f00acb5cdf970d3d0d), [`96bf42d`](https://github.com/ecopages/ecopages/commit/96bf42de39bf6fe0578a66895b8a7c9ac757280e), [`476d694`](https://github.com/ecopages/ecopages/commit/476d69430cee598162434d1643422801995495b0), [`f1bebae`](https://github.com/ecopages/ecopages/commit/f1bebae9c14c2019c4341238f2196e1243ac2188), [`852398e`](https://github.com/ecopages/ecopages/commit/852398ebf178776da7f6de94345953fbab8151d4), [`d6ea425`](https://github.com/ecopages/ecopages/commit/d6ea42557521af8ca257cdd6ea884c7a9cf992d7), [`451db72`](https://github.com/ecopages/ecopages/commit/451db7229ea4347dda001d102e85a7fbf410bd53), [`c156bfd`](https://github.com/ecopages/ecopages/commit/c156bfd9ef34eb3050f52e7330cf7068c50431c5), [`9bee11f`](https://github.com/ecopages/ecopages/commit/9bee11f8e1d60456d530d90235eafecdf0daef8b), [`93ec91b`](https://github.com/ecopages/ecopages/commit/93ec91b5de06086b0973cb07a9c079e7fd4378d0), [`7b1a52c`](https://github.com/ecopages/ecopages/commit/7b1a52c3cc92b56d0d7e04e15b07301f5cd11ee4), [`d4c4e1d`](https://github.com/ecopages/ecopages/commit/d4c4e1d3c9cf956d50c5e95d261e44f6fcf43e26), [`2b79877`](https://github.com/ecopages/ecopages/commit/2b79877690284fad9641449a52b7b27cc463c9c4), [`552dd03`](https://github.com/ecopages/ecopages/commit/552dd03eedce689c0918a7eea06c38a2ee84c6df), [`dcceabd`](https://github.com/ecopages/ecopages/commit/dcceabd4f831cb272ffe70a68a19208b4486ea09), [`1ac0930`](https://github.com/ecopages/ecopages/commit/1ac0930a56aa9d3cc6e7883ad575c1c39d6185b7), [`0652cd8`](https://github.com/ecopages/ecopages/commit/0652cd811de0b0cc10d1e76f0ba4648471e08c5c), [`3bd811c`](https://github.com/ecopages/ecopages/commit/3bd811ceb711da4154821da7cd9c7a5bfcdd0841), [`4de39b5`](https://github.com/ecopages/ecopages/commit/4de39b5b5ea1a99a145df06ca1487dc808f90e52), [`e280787`](https://github.com/ecopages/ecopages/commit/e2807879e5040fc7fdc544b1f3aa197148a0a6e4), [`433b970`](https://github.com/ecopages/ecopages/commit/433b970e566951dc2cf68343a0424ab6ff408911), [`1870c69`](https://github.com/ecopages/ecopages/commit/1870c6902ffcfb09b5421639662f97e7710dbcea), [`155f913`](https://github.com/ecopages/ecopages/commit/155f91384d7e797ee95b3b7ce93ceb4e0ddac93b), [`5af0c5f`](https://github.com/ecopages/ecopages/commit/5af0c5f7d6a6d7091143760fb9d7c301301b6be2), [`60589f7`](https://github.com/ecopages/ecopages/commit/60589f7f2e2f2f5e960db22ec2a58e8019311428), [`ad3abc0`](https://github.com/ecopages/ecopages/commit/ad3abc050683727fd4ca90465709fbb57560d6c8), [`79d642a`](https://github.com/ecopages/ecopages/commit/79d642a423d1759b2343710909d2bdca204cada2), [`77954a0`](https://github.com/ecopages/ecopages/commit/77954a0d5281d37cffd3ed1112581abd4da7d8d0), [`306454a`](https://github.com/ecopages/ecopages/commit/306454a704babb0bcafc6c83f8fd66d2b5f6b4fb), [`0b01998`](https://github.com/ecopages/ecopages/commit/0b019986aec3fa7f63c15958d07de378c3f4e978), [`d9dd2eb`](https://github.com/ecopages/ecopages/commit/d9dd2eb2f6aeb3fa886eaf5ea509143d7e45780a), [`5998a2b`](https://github.com/ecopages/ecopages/commit/5998a2bb2e0c2686d946a30204be1902cc83228b), [`0e0a63f`](https://github.com/ecopages/ecopages/commit/0e0a63f011f3faf7ec6fe56f91418aaa452302b9), [`f60ed39`](https://github.com/ecopages/ecopages/commit/f60ed39e1d875427226d8f64a739c0e211704c18), [`6e0961e`](https://github.com/ecopages/ecopages/commit/6e0961e626bcd247621679fe0ad2363b57a2cdc0), [`76f220c`](https://github.com/ecopages/ecopages/commit/76f220c1412a02c5330213e8e019bfd6bbe9851d), [`94af66f`](https://github.com/ecopages/ecopages/commit/94af66f0293c9b50e53907ecb0e57d995201dd92), [`836cbea`](https://github.com/ecopages/ecopages/commit/836cbea28790fd284604acb395dbc1e8fd49fc5e), [`eaee971`](https://github.com/ecopages/ecopages/commit/eaee9713018daf454b98ad6219f29e78f0cb8644), [`e7e48fa`](https://github.com/ecopages/ecopages/commit/e7e48fa2f53a5680dfb18393ff8e6d25265e9e83), [`ee6f61c`](https://github.com/ecopages/ecopages/commit/ee6f61c88c53c34ed0c9543e9121a61af2251a21), [`c15eec0`](https://github.com/ecopages/ecopages/commit/c15eec0a9a178981e4ec05d70d0132c6c9214a37), [`268ef9d`](https://github.com/ecopages/ecopages/commit/268ef9d0add25f8fe3fcfe2113ce59823b803c4a), [`384b343`](https://github.com/ecopages/ecopages/commit/384b343e96f03049b4a1b305a0fa62e2fda56829), [`9e495f2`](https://github.com/ecopages/ecopages/commit/9e495f2c0bdf136464da8d45468496cd7492e7bf), [`343796d`](https://github.com/ecopages/ecopages/commit/343796d2e7c633bf41f952fc1264b576a2e8257f), [`829b699`](https://github.com/ecopages/ecopages/commit/829b69950d5b8820fdb79f9bb691d3537995e91d), [`829b699`](https://github.com/ecopages/ecopages/commit/829b69950d5b8820fdb79f9bb691d3537995e91d), [`dfb5e6b`](https://github.com/ecopages/ecopages/commit/dfb5e6b5c5a065cd7c6161ff7eb4641a3ef59b1d)]:
    - @ecopages/core@0.3.0
    - @ecopages/mdx@0.3.0

## 0.2.0

### Minor Changes

- [`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee) Thanks [@andeeplus](https://github.com/andeeplus)! - Ecopages JSX owns JSX routes, optional Radiant hydration, and optional MDX compiled against `@ecopages/jsx`. Mixed-integration authoring uses `@ecopages/ecopages-jsx/eco-embed`. Intrinsic custom elements load through explicit `dependencies.scripts`, not implicit tag-to-script discovery.

    `ssr: true` on a script entry registers the custom element on the server. Do not add a side-effect import of that module only for SSR, and do not set `ssr: true` on browser-only scripts.

    ```tsx
    export const ThemeToggle = eco.component({
    	dependencies: {
    		scripts: [{ src: './theme-toggle.script.ts', ssr: true, lazy: { 'on:idle': true } }],
    	},
    	render: () => <theme-toggle />,
    });
    ```

### Patch Changes

- Updated dependencies [[`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee), [`8ee835b`](https://github.com/ecopages/ecopages/commit/8ee835baff535f70469cd9e63e398c65d04b4dee)]:
    - @ecopages/core@0.2.0
    - @ecopages/mdx@0.2.0

All notable changes to `@ecopages/ecopages-jsx` are documented here.

> Changelog tracking begins at version `0.2.0`. Prerelease history lives in git tags and GitHub Releases.
