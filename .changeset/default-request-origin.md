---
'@ecopages/core': minor
'ecopages': patch
---

Check the origin of unsafe requests on every route before validation, middleware or body reads, as Astro and SvelteKit do. A request is refused with HTTP 403 unless `Sec-Fetch-Site` is `same-origin` or `none`, or, without that header, `Origin` equals the request origin. A handler that serves clients without those headers (MCP, webhooks, token APIs) sets `crossSite: 'allow-non-browser'`, or `crossSite: false` to skip the check. The app sets `csrf: { trustedOrigins }` for exact extra origins and `csrf: false` to turn the check off, which is unsafe for routes that rely on browser credentials. It relies on the new `allowedHosts` check for a trustworthy `request.url`.
