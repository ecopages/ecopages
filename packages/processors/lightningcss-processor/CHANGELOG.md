# @ecopages/lightningcss-processor

## 0.17.1

### Patch Changes

- Updated dependencies [[`8f20ec4`](https://github.com/ecopages/ecopages/commit/8f20ec4287f240a305e06fb2b920587fb69797eb)]:
    - @ecopages/core@0.17.1
    - @ecopages/file-system@0.17.1

## 0.17.0

### Patch Changes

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

- [#1534](https://github.com/ecopages/ecopages/pull/1534) [`5d57318`](https://github.com/ecopages/ecopages/commit/5d57318fc02d2189da9282b2e54ff2836ee4c933) Thanks [@andeeplus](https://github.com/andeeplus)! - Type CSS Modules with a TypeScript content mapper instead of generated declarations.

    To upgrade an app that uses CSS Modules:

    - Add `"contentMappers": [{ "package": "@ecopages/core" }]` to `tsconfig.json`.
    - Pass `--runExternalCode` to `tsc`, and [allow content mappers in your editor](https://ecopages.app/docs/ecosystem/lightningcss-processor#type-the-class-names).
    - Remove `node_modules/@types/ecopages-css-modules` from `rootDirs` and `paths`. `ecopages types` and the dev server no longer write that folder.

    An app without the mapper keeps the loosely typed default export; its named imports are type errors.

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

### Patch Changes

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

### Patch Changes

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

- Updated dependencies [[`bfdcc19`](https://github.com/ecopages/ecopages/commit/bfdcc19a2bf016dacc07a9115a52acd6dd1db454), [`99047f0`](https://github.com/ecopages/ecopages/commit/99047f0421f426db290b717c4ffec4658948ccd8), [`374c6d7`](https://github.com/ecopages/ecopages/commit/374c6d7883e51c794bb1ea22fe69fb2634e48a96), [`be912d4`](https://github.com/ecopages/ecopages/commit/be912d46e41f3b4544e72e60ce67468988b40368), [`10ee483`](https://github.com/ecopages/ecopages/commit/10ee4831bf55fc3b2c91c805ded41a76b5c9de68)]:
    - @ecopages/core@0.10.0
    - @ecopages/file-system@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [[`fb32d97`](https://github.com/ecopages/ecopages/commit/fb32d97ff2be69bee94fa06ada9e42d8b5e6f553), [`71c7dc6`](https://github.com/ecopages/ecopages/commit/71c7dc6939f3c2e21d90f9e63727a4802f115026), [`57371af`](https://github.com/ecopages/ecopages/commit/57371af9e22874988af90faa066d9bf779586e9d), [`62b92c8`](https://github.com/ecopages/ecopages/commit/62b92c827af1a97c4c9fad2ad990fd2b07128430), [`a73a4a7`](https://github.com/ecopages/ecopages/commit/a73a4a7d53ee83fa35229bf83cb976ee4227ab69), [`be4c717`](https://github.com/ecopages/ecopages/commit/be4c7175d57740d4d9747d9756805c928af37e33), [`3163124`](https://github.com/ecopages/ecopages/commit/3163124422c410cce2815374cdf70e44137d9f53), [`3eae52c`](https://github.com/ecopages/ecopages/commit/3eae52ce2220641d3fc1766c0e7ea6ba46aee483), [`85641c0`](https://github.com/ecopages/ecopages/commit/85641c049ff104026fff6bbbe3b7148b1802f88b), [`38f33f8`](https://github.com/ecopages/ecopages/commit/38f33f8bfa1aef3a80a3dec765eb47e53dd90e9e), [`a5dbfb8`](https://github.com/ecopages/ecopages/commit/a5dbfb8f66cfc69421284d78999e36db74a4c82e), [`1f026d9`](https://github.com/ecopages/ecopages/commit/1f026d9b58d4186f558bceae4e799802a460fd51), [`3add6c6`](https://github.com/ecopages/ecopages/commit/3add6c62678d8234ee1ca00542e93ce7630a236c), [`d4cf50d`](https://github.com/ecopages/ecopages/commit/d4cf50dd72245369834793313aefea9ae1b3a9b4)]:
    - @ecopages/core@0.9.0
    - @ecopages/file-system@0.9.0

## 0.8.0

### Minor Changes

- [#1182](https://github.com/ecopages/ecopages/pull/1182) [`d01f88b`](https://github.com/ecopages/ecopages/commit/d01f88b877354f52c5cc56a8252b19747f03fd9e) Thanks [@andeeplus](https://github.com/andeeplus)! - `lightningCssProcessorPlugin()` now lowers CSS for the app's browserslist config when `targets` is not set: a `.browserslistrc`, or the `browserslist` field of `package.json`, found from the app root. An app with such a config gets lowered CSS it did not get before; an app without one is unchanged. An explicit `targets` still wins, and `targets: false` keeps lowering off.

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

- [#1117](https://github.com/ecopages/ecopages/pull/1117) [`423a59b`](https://github.com/ecopages/ecopages/commit/423a59bbb66dc8c5aba5f33acdc62430d88df189) Thanks [@andeeplus](https://github.com/andeeplus)! - Scope CSS Modules. A `*.module.css` file gets class names built from `[hash]_[local]`, hashed from its path relative to the app, so they match across folders; set `cssModules: { pattern }` to change the pattern. `composes` and `composes ... from` work, and the class map lists the composed names after each class.

- [#1130](https://github.com/ecopages/ecopages/pull/1130) [`0a0e9cd`](https://github.com/ecopages/ecopages/commit/0a0e9cdeff94077bf63d20678db3dd54c195b221) Thanks [@andeeplus](https://github.com/andeeplus)! - Scope the CSS Modules of packages. The class names of a package's `*.module.css` hash the package name and the path inside the package, so they are identical across machines, folders and package-manager layouts, and the `preprocessor` does not run on a package file.

- [#1141](https://github.com/ecopages/ecopages/pull/1141) [`dc05316`](https://github.com/ecopages/ecopages/commit/dc053160d2b317b7a11e4cd4cbb64370f22e8b7f) Thanks [@andeeplus](https://github.com/andeeplus)! - `lightningCssProcessorPlugin` takes a `plugins` option: a list of `{ name, transformSource?(css, file), visitor? }`. `transformSource` rewrites a stylesheet before Lightning CSS parses it and before the Tailwind v4 preset runs, so `@apply` works in what it writes; `visitor` is a Lightning CSS visitor, composed with the `visitor` option. Plugins run in array order on the entry, every imported partial (including the ones the Tailwind preset inlines) and every CSS Module.

    The first plugin is `suffixNesting()` from `@ecopages/lightningcss-processor/plugins/suffix-nesting`, an opt-in for Sass-style suffix nesting. Lightning CSS stays standard by default, so `&--primary`, `&__element` and `&-item` still fail the build unless the plugin is listed. With it, `.button, a.button { &--primary { ... } }` becomes `.button--primary, a.button--primary { ... }`, placed after the rule it came from, and the rules nested in it keep working. A parent that is not one compound selector, such as `.card .title`, fails with the file, line, column and selector.

    The error for suffix nesting now lists every pair in a selector, points at the plugin, and gives a type selector after `&` (`&div`) its own message.

- [#1111](https://github.com/ecopages/ecopages/pull/1111) [`eee240a`](https://github.com/ecopages/ecopages/commit/eee240a34676282a0d4f80304a4a140d31910123) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `@ecopages/lightningcss-processor`, a stylesheet Processor that runs Lightning CSS. It bundles `@import` with its `layer()`, `supports()` and media conditions, resolving relative paths, tsconfig aliases and packages as core does. It lowers the CSS for browserslist `targets`, minifies in production, and keeps root-relative and remote imports external at the top of the output. Editing a nested partial rebuilds the stylesheets that import it, and a stylesheet error fails the build with its file and position. It replaces the PostCSS Processor in an app, which has one stylesheet Processor.

- [#1140](https://github.com/ecopages/ecopages/pull/1140) [`834dac5`](https://github.com/ecopages/ecopages/commit/834dac5d7122d5183140af81231aa09d79eb9209) Thanks [@andeeplus](https://github.com/andeeplus)! - A stylesheet with Sass-style suffix nesting, such as `.button { &--primary { ... } }` or `&__element`, now fails the build instead of losing the rule without a message. Native CSS nesting cannot concatenate selectors, so the rule never matched. The error names the file, line, column and the selector, and says to write the full selector, such as `.button--primary`. In development it shows in the error overlay and the last good stylesheet stays until a save fixes it.

    This is a minor change before 1.0 because a build that used to succeed with the rule silently missing now fails.

- [#1121](https://github.com/ecopages/ecopages/pull/1121) [`0514b64`](https://github.com/ecopages/ecopages/commit/0514b64e8e042c02a7fc74c152078c282d0632b9) Thanks [@andeeplus](https://github.com/andeeplus)! - Add `tailwindV4Preset({ referencePath })` at `@ecopages/lightningcss-processor/presets/tailwind-v4`, so Tailwind v4 runs inside the Lightning CSS Processor without PostCSS. Each stylesheet goes through Tailwind, then through the Processor's own bundling, `targets`, minifying and CSS Modules. `@tailwindcss/node`, `@tailwindcss/oxide` and `tailwindcss` are optional peer dependencies.

    A stylesheet that uses `@apply`, and every CSS Module, gets an `@reference` to `referencePath`, placed after its leading `@charset`, `@layer` and `@import` statements. In development, a saved template that uses a new class rebuilds only the stylesheets that scan it, and a file Tailwind does not scan rebuilds nothing.

    The Processor takes a `preprocessor` option, a stage that runs on every stylesheet before Lightning CSS, which presets use.

- [#1137](https://github.com/ecopages/ecopages/pull/1137) [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c) Thanks [@andeeplus](https://github.com/andeeplus)! - Require Node.js `^24.22.0 || >=26.0.0`, declared in `engines.node`. Node 24 releases before 24.22 and Node 25 are no longer supported, because older Node 24 releases report file deletions unreliably in the Linux recursive watcher. Upgrade Node.js before updating.

### Patch Changes

- [#1144](https://github.com/ecopages/ecopages/pull/1144) [`49314e4`](https://github.com/ecopages/ecopages/commit/49314e44184f2f6ccd615f7f262caff1ec27a667) Thanks [@andeeplus](https://github.com/andeeplus)! - The processor, its Tailwind v4 preset and the suffix nesting plugin no longer use TypeScript parameter properties, so a Node worker that loads the package source with type stripping, as the Lit static render worker does in a workspace, can import it.
- Updated dependencies [[`0711bb7`](https://github.com/ecopages/ecopages/commit/0711bb77bdc1c7af2df3ce363e1a5083f1c30565), [`abb8396`](https://github.com/ecopages/ecopages/commit/abb8396523f41fc62969e0f3f0cce0880f2dc88a), [`171663f`](https://github.com/ecopages/ecopages/commit/171663fca1b0e171478d0677b0ec71f7e3d53000), [`604d6b6`](https://github.com/ecopages/ecopages/commit/604d6b6117e0225edf583c8575d9022fb0247350), [`80fd65e`](https://github.com/ecopages/ecopages/commit/80fd65ee261384646ee59b7686df52cd74ba8992), [`4773d85`](https://github.com/ecopages/ecopages/commit/4773d8583d2ef74f795ddf2c7f045be339c90b2d), [`ecaf79f`](https://github.com/ecopages/ecopages/commit/ecaf79f2f0bf6dd9892e517d244c0afff8127ff6), [`9957081`](https://github.com/ecopages/ecopages/commit/9957081efba5a8fb98abedc2e31d2fc990b7809b), [`014087b`](https://github.com/ecopages/ecopages/commit/014087bb4149841fbdde98d0e0751aef2680040b), [`57c8af2`](https://github.com/ecopages/ecopages/commit/57c8af26ec775fa886c8bc3553a7741ce27d4d98), [`423a59b`](https://github.com/ecopages/ecopages/commit/423a59bbb66dc8c5aba5f33acdc62430d88df189), [`5afc28d`](https://github.com/ecopages/ecopages/commit/5afc28df3bb7f45f15950e53daf0f969229b0ab4), [`f26326d`](https://github.com/ecopages/ecopages/commit/f26326dbd1aaa44fbde18047ea321caf9921330e), [`66fde2f`](https://github.com/ecopages/ecopages/commit/66fde2fde0e6893e07cdc408f4e3e96f4a5fbd7a), [`43c3a42`](https://github.com/ecopages/ecopages/commit/43c3a42dad0f1d6899f4e87fc54f3cd6694a6cc7), [`f5ec852`](https://github.com/ecopages/ecopages/commit/f5ec852827eaaa8fca00c74b35192822ce1af145), [`90cb9ea`](https://github.com/ecopages/ecopages/commit/90cb9eaa22f847c5860748b0654f1b1b05530731), [`5e56009`](https://github.com/ecopages/ecopages/commit/5e56009967d6e84b57f03856da45b3feff1e85ad), [`b76f196`](https://github.com/ecopages/ecopages/commit/b76f196a37e8a04c656cd56b31e1c7a4c5aa970a), [`883a20c`](https://github.com/ecopages/ecopages/commit/883a20cd8320e5e23c35b46320f02d990e2ecc70), [`f3fdb55`](https://github.com/ecopages/ecopages/commit/f3fdb55f7b061b3624aa66778e7b2d2042faab65), [`f887c63`](https://github.com/ecopages/ecopages/commit/f887c6394398d7580190ace4218661ba6bbd7022), [`58f59ab`](https://github.com/ecopages/ecopages/commit/58f59ab2b4caa8388439aba2a433ca7a80f50d10), [`af37fe8`](https://github.com/ecopages/ecopages/commit/af37fe8bc0faf3d632ef328b13c8b376a22105b8), [`bdd5c06`](https://github.com/ecopages/ecopages/commit/bdd5c06d404a8d58e5776508a8d7c6b3511443f1), [`b76f196`](https://github.com/ecopages/ecopages/commit/b76f196a37e8a04c656cd56b31e1c7a4c5aa970a), [`efa15e8`](https://github.com/ecopages/ecopages/commit/efa15e8f5aab9479c7aa86dd3118b4b6ee43eb8b), [`f74dd62`](https://github.com/ecopages/ecopages/commit/f74dd62fb0a714ddf398b9683e4113b6466e3e9d), [`a0c9373`](https://github.com/ecopages/ecopages/commit/a0c9373acab41b6c75a245e4530e5fb21708b449), [`834edb8`](https://github.com/ecopages/ecopages/commit/834edb8ec025c10f08eada32ccbae6ffa80f6449), [`cf135b1`](https://github.com/ecopages/ecopages/commit/cf135b1a02e5bc61b4e297a84d7435fd3304396c), [`2608e0a`](https://github.com/ecopages/ecopages/commit/2608e0ad83cb684711579703983306da779cf6cb), [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`e7a129b`](https://github.com/ecopages/ecopages/commit/e7a129ba19003015bad6e64d40b191a46276273c), [`719419c`](https://github.com/ecopages/ecopages/commit/719419c1229af6ace2f8d747c25fa5be57d5c9c9), [`a763a03`](https://github.com/ecopages/ecopages/commit/a763a036b9dc7831cc5eb26b60080f7781d417b2), [`e0e8cb6`](https://github.com/ecopages/ecopages/commit/e0e8cb646a282055bad038c2fed98ede3f0d478c), [`121be12`](https://github.com/ecopages/ecopages/commit/121be12940d6c3e68c602178b6f4e4a9c1756ba9), [`f14c921`](https://github.com/ecopages/ecopages/commit/f14c9213b440f535e0261810440911921671bb35), [`0a0e9cd`](https://github.com/ecopages/ecopages/commit/0a0e9cdeff94077bf63d20678db3dd54c195b221), [`3573a51`](https://github.com/ecopages/ecopages/commit/3573a51150f36202228b6982bc0506f2b0168858), [`631d8de`](https://github.com/ecopages/ecopages/commit/631d8de32a3f46ea4d36a87c1015295895c53baf), [`b8d7d41`](https://github.com/ecopages/ecopages/commit/b8d7d418befab0cba03dffc34cb4f2b815bc0803), [`f6deeef`](https://github.com/ecopages/ecopages/commit/f6deeef6871846009748ad85e5ed95fc0f71890a), [`823234c`](https://github.com/ecopages/ecopages/commit/823234cf54364d857b6844a12ac74ad15c08d368), [`98115a8`](https://github.com/ecopages/ecopages/commit/98115a8c7cabd1c494f27c712a9a11de23a9cd7e), [`3ca010e`](https://github.com/ecopages/ecopages/commit/3ca010e0e853dbf620003c74d3f539d37389f4cd), [`3e17c88`](https://github.com/ecopages/ecopages/commit/3e17c88cea628005d1db0e69f5d3545db983962e), [`a918f0c`](https://github.com/ecopages/ecopages/commit/a918f0c46eebb59d80e3e8eea4c7d684edd64770), [`c9cd54a`](https://github.com/ecopages/ecopages/commit/c9cd54ab0554239ea55dea3395c263067fa2f5f5), [`a91d95f`](https://github.com/ecopages/ecopages/commit/a91d95f0a4d058a3da443f4044d3bd7542a7c242), [`4499261`](https://github.com/ecopages/ecopages/commit/449926197fa2bc41e7e4b180c5c4a491d89a7cea), [`a13ca81`](https://github.com/ecopages/ecopages/commit/a13ca81cfa488ab9fe65830ccc2329cbb6a0c8a9), [`57f6c2a`](https://github.com/ecopages/ecopages/commit/57f6c2a262ab0b1b01d41f9e557ea0581d09f4cf), [`c605ac6`](https://github.com/ecopages/ecopages/commit/c605ac69ac0c5159472c375289854800037462aa), [`bbb8bdd`](https://github.com/ecopages/ecopages/commit/bbb8bdd3a740df1fe4fd3af6331ecf482f6f5ab6), [`a8cb035`](https://github.com/ecopages/ecopages/commit/a8cb0355a62aa5d7e46bcaaef4d33055355ef1d6), [`c093be3`](https://github.com/ecopages/ecopages/commit/c093be3141227ffb65566e7092c264b5b54b00b6), [`a80bb61`](https://github.com/ecopages/ecopages/commit/a80bb61aabae07909a96fc67e42cb3c81ae18549), [`378442a`](https://github.com/ecopages/ecopages/commit/378442a0666b6a8a5a587f7791706a10ea4c0e35), [`c904fb2`](https://github.com/ecopages/ecopages/commit/c904fb207ffcd8cb14c6127264cb5fb7ebc48979), [`2f09819`](https://github.com/ecopages/ecopages/commit/2f098197dc4cdc5e20ba92c97130630c200280f3), [`a1306ca`](https://github.com/ecopages/ecopages/commit/a1306cab979d7974d04722877b6406af30cb1cc9), [`59b51d2`](https://github.com/ecopages/ecopages/commit/59b51d269019d8ee7db74686ace6fab11b0d373f), [`eea38b2`](https://github.com/ecopages/ecopages/commit/eea38b2b330dd937d96e16cb4078d8da3b64dc26), [`b5d5a82`](https://github.com/ecopages/ecopages/commit/b5d5a8225577ceda27bd78befac6421e7d89ac45), [`8cda72b`](https://github.com/ecopages/ecopages/commit/8cda72bb22410679b850924eccd7230d9b1fcfda), [`507dca2`](https://github.com/ecopages/ecopages/commit/507dca219ea88f97bb864b0bf4c50db2c9b0456a), [`c060354`](https://github.com/ecopages/ecopages/commit/c060354edb128cd9c76959f61f7259715a21e4ee), [`71b8166`](https://github.com/ecopages/ecopages/commit/71b81664c98516027522afe5285697b3eaccc966), [`a038b9b`](https://github.com/ecopages/ecopages/commit/a038b9b3845fc1b7644fe5c3b468cf7b162b68b9)]:
    - @ecopages/core@0.7.0
    - @ecopages/file-system@0.7.0
