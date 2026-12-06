---
'@ecopages/core': minor
'@ecopages/content-processor': minor
---

A production start no longer sets any Processor up: it calls neither `setup()` nor a restore hook, since what Pages need from a Processor is already in `dist/`. The Processor hook `restoreProductionRuntime()` is renamed `restoreBuildOutputs()`, and only a build worker, the Lit static-render worker, calls it instead of `setup()`. A custom Processor that overrides `restoreProductionRuntime()` renames the override; one that relied on it at start must emit what Pages need as server modules they import.

Before:

```ts
class MyProcessor extends Processor<MyConfig> {
	override async restoreProductionRuntime(): Promise<void> {
		this.index = await readIndexFromDist();
	}
}
```

After:

```ts
class MyProcessor extends Processor<MyConfig> {
	override async restoreBuildOutputs(): Promise<void> {
		this.index = await readIndexFromDist();
	}
}
```
