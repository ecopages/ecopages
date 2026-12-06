---
'@ecopages/core': minor
---

A build fails when app code imports the Ecopages config and the config reaches a build-only package, such as `sharp` through the image processor. A production start loads every module app code imports, so it would load the build tooling. The error names the chain from the app module to the package; move what app code shares with the config into a module of its own and import it from both.

Before:

```ts
// src/pages/api/site.api.ts; eco.config.ts registers @ecopages/image-processor, which loads sharp
import config from '../../../eco.config.ts';

export const GET = () => Response.json({ name: config.defaultMetadata?.title });
```

After:

```ts
// src/site.ts, imported by eco.config.ts and by the Endpoint
export const siteTitle = 'My shop';

// src/pages/api/site.api.ts
import { siteTitle } from '../../site.ts';

export const GET = () => Response.json({ name: siteTitle });
```
