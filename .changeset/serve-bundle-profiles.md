---
'@ecopages/core': minor
'@ecopages/react': minor
---

A script now names its build plugins by bundle profile, so serving a React Page or island never constructs a bundler plugin.

**Breaking:**

- `AssetDefinition.bundleOptions.plugins` is replaced by `bundleOptions.profile`, `{ integration, id, input? }`, with a JSON `input` that holds no absolute path. The dependency key hashes the profile instead of each plugin's name and `cacheKey`.
- An Integration that names a profile maps it to plugins with `bundleProfiles(profile)`, which only the build calls. The default knows no profile, and a profile of an unregistered Integration fails the build. React provides `react-page` and `react-island`.
- `processed-assets.json` moves to format 10: `ecopages start` on an older build fails and asks you to run `ecopages build` again.
- React drops `ReactRendererConfig.getMdxLoaderPlugin`, the `ReactRenderer.bundleService` getter and the `mainFields` bundle option: the React profiles supply the MDX loader, and the renderer no longer holds a bundler.
