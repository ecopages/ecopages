---
'@ecopages/core': patch
---

Fix `ecopages dev` answering HTTP 400 at its own address when it binds a hostname other than `localhost` or an IP address, such as `ECOPAGES_HOSTNAME=docs.test`, with no `baseUrl` configured. The dev server now allows the hostname it listens on and announces, as it already did for a configured `baseUrl`. `allowedHosts` and the production host check are unchanged.
