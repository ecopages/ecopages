---
'@ecopages/core': patch
---

Remove `ECOPAGES_DIST_DIR` and `ECOPAGES_WORK_DIR` from the environment types: nothing reads them. Set `distDir` and `workDir` in `eco.config.ts`. The build error of an Integration that has `compilePageModule()` without `serializeCompiledPageModule()` names the Integration.
