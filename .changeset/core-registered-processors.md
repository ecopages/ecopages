---
'@ecopages/core': minor
---

`appConfig.processors` is now part of the public `EcoPagesAppConfig` type, as a read-only map of `RegisteredProcessor` by name, so build-time code such as a Generated File can find a registered Processor without a cast. It is empty at a production start.
