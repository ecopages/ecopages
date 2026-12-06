---
'@ecopages/core': minor
---

Keep the build adapter and the build manifest out of the app runtime's serve state. The app runtime no longer creates the bundler itself, build and development state is attached apart from it, and the app's module loader no longer imports the server graph build.

Breaking changes, acceptable before 1.0:

- The build and development state of the app runtime moves to `runtime.build`: the HMR manager (`hmr`), the build adapter, build manifest, build queue and build-input index, the processed stylesheets, the development invalidation and stylesheet services, and the static Component renders. An Integration's `setup()` and `hmr()` read the HMR manager as `context.runtime.build?.hmr`. `runtime.build` is `null` for an app finalized for serving only.
- `requireBuildRuntime()`, exported from `@ecopages/core/integration`, returns that state and throws when the app has none.
