---
'@ecopages/core': patch
---

The environment helpers, such as `isDevelopmentRuntime`, `isProductionRuntime`, `isEcopagesEnvEnabled` and `getEcopagesEnv`, and the type `EcopagesEnvironmentVariable` have their types in the published package again, from every `@ecopages/core` entry that exports them. They were `any`, or an error without `skipLibCheck`, because another file took the place of their declarations. A wrong use of one can now fail your type check. `@ecopages/core/env` is unchanged.
