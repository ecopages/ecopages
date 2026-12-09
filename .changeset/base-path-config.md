---
'@ecopages/core': minor
---

Add the `basePath` config option for a site served under a path, such as `https://user.github.io/repo/`, and the `withBasePath()` and `toAbsoluteUrl()` helpers that build its URLs, exported from `@ecopages/core` and, with `isWithinBasePath()`, from `@ecopages/core/client`. The build records `basePath` for `ecopages start`, and no environment variable overrides it. A `basePath` cannot start with `/assets` or `/_hmr`, where the dev server answers its own endpoints.

The effective `baseUrl`, including one from `ECOPAGES_BASE_URL`, must now be an `http(s)` origin: a value with another scheme or none, such as `'/'` or `'example.com'`, or with credentials, a path, a query or a hash, fails config loading. Drop a `'/'` fallback such as `baseUrl: process.env.ECOPAGES_BASE_URL ?? '/'`, which the default `http://localhost:3000` replaces. A `baseUrl` such as `https://example.com/docs` used to put `/docs` in sitemap locations; set `baseUrl: 'https://example.com'` and `basePath: '/docs'` instead.
