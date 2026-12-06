---
'@ecopages/core': patch
---

A `"__proto__"` key in an Integration's serve options or in a serve config field, such as `defaultMetadata`, now reaches `ecopages start` as the key the build saw, instead of becoming the object's prototype. A `maxRequestBodySize` that is not a number, such as the string `'1024'`, now fails the config load instead of passing as a limit.
