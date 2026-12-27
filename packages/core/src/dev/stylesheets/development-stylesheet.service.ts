import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import {
	applyStylesheetProcessors,
	type ProcessedStylesheet,
} from '../../assets/asset-processing-service/processors/stylesheet/stylesheet-processor-pipeline.ts';
import {
	toClassMapModule,
	toStylesheetModule,
} from '../../assets/asset-processing-service/processors/stylesheet/stylesheet-module.ts';
import { listImportedStylesheets } from '../../assets/asset-processing-service/processors/stylesheet/imported-stylesheets.ts';
import { emptyStylesheetModule } from '../../assets/asset-processing-service/processors/stylesheet/stylesheet-failure.ts';
import { writeSourceRelativeStylesheet } from '../../assets/asset-processing-service/processors/stylesheet/source-relative-stylesheet.ts';
import type { EcoPagesAppConfig, IClientBridge } from '../../config/internal-types.ts';
import { appLogger } from '../../global/app-logger.ts';
import type { AnyProcessor, StylesheetInvalidation } from '../../plugins/processor.ts';
import {
	findStylesheetProcessor,
	getStylesheetKinds,
	isImportableStylesheet,
	PLAIN_CSS_KINDS,
	type StylesheetKinds,
} from '../../plugins/stylesheet-kinds.ts';
import { requireBuildRuntime } from '../../utils/app-runtime.ts';
import { contentHash } from '../../utils/content-hash.ts';
import { isPathInside } from '../../utils/path-containment.ts';

/** One watcher batch, by kind. Paths are absolute. */
export interface StylesheetChanges {
	created: readonly string[];
	changed: readonly string[];
	deleted: readonly string[];
}

/** The stylesheet Processor, if the app has one, and the stylesheet kinds one task of the service works with. */
interface StylesheetScope {
	processor: AnyProcessor | undefined;
	kinds: StylesheetKinds;
}

/** The last good output of a stylesheet and its digest. */
interface StylesheetOutput {
	css: string;
	/** The serialized class map of a CSS Module, which is the module a binding import receives. */
	classMap?: string;
	digest: string;
}

/**
 * Keeps the app's stylesheets processed while `ecopages dev` runs.
 *
 * @remarks
 * Core owns this lifecycle for whichever stylesheet Processor the app registers; the Processor only transforms. The
 * service:
 * - prewarms every stylesheet the Processor owns in `srcDir`, or every plain `.css` one when the app has none, so the first edit has an output to compare with;
 * - keeps each stylesheet's last good output, and the reverse map from each file a transform read to the stylesheets
 *   that read it, taken from the transform's own `dependencies`;
 * - runs watcher batches one at a time, in order;
 * - writes each output at its source-relative href (only for a stylesheet in `srcDir`) and sends `css-update` only
 *   when the bytes changed;
 * - tells apart an edit to a CSS Module that keeps its class map, which only the delivered CSS follows, from one that
 *   changes the map, which the modules that import it must re-import (see {@link keepsClassMap}).
 *
 * Only the Project Watcher and the dev transform server create it, so it never runs in production, which writes no
 * stylesheet outside the build.
 *
 * A stylesheet that fails keeps its last good output and sends `bridge.error`, except a partial processed on its own,
 * which may only compile inside the stylesheets that import it and so fails silently. The first success after a failure
 * always sends `css-update`, even with the same bytes, since the browser clears the error overlay only on a message
 * that is not an error. A stylesheet in the public directory is copied as written, so the service leaves it alone.
 */
export class DevelopmentStylesheetService {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly outputs = new Map<string, StylesheetOutput>();
	/** The error message of each stylesheet whose latest transform failed. */
	private readonly failed = new Map<string, string>();
	/** Stylesheets that failed while another one accounted for it, retried when a stylesheet is created. */
	private readonly failedPartials = new Set<string>();
	/** The CSS Modules the latest batch rebuilt, by whether their class map is the one the browser holds. */
	private readonly classMapKept = new Map<string, boolean>();
	private readonly dependencies = new Map<string, ReadonlySet<string>>();
	private readonly dependents = new Map<string, Set<string>>();
	private queue: Promise<unknown> = Promise.resolve();

	constructor(appConfig: EcoPagesAppConfig) {
		this.appConfig = appConfig;
	}

	/**
	 * The registered Processor that transforms stylesheets, if any, with the app's stylesheet kinds.
	 *
	 * @remarks
	 * Looked up at the start of each task rather than once, since the service can exist before every Processor is
	 * registered on the config. A Processor without `transformStylesheet` takes no part in stylesheets, so it is never
	 * the one, whatever its capabilities. An app with none still has plain CSS, whose `@import` partials core inlines,
	 * so the service keeps those stylesheets built too.
	 */
	private resolveScope(): StylesheetScope {
		const processor = findStylesheetProcessor(
			[...this.appConfig.processors.values()].filter(
				(candidate) => typeof candidate.transformStylesheet === 'function',
			),
		);
		return { processor, kinds: processor ? getStylesheetKinds(this.appConfig) : PLAIN_CSS_KINDS };
	}

	/**
	 * Processes every stylesheet the Processor owns in `srcDir`, logging and skipping one that fails.
	 *
	 * @remarks
	 * A partial is processed alone too, since a Page may also link it. One that fails alone but that another
	 * stylesheet imports is not reported: it may only compile inside that stylesheet, which reports its own errors.
	 */
	prewarm(): Promise<void> {
		return this.enqueue(async () => {
			const scope = this.resolveScope();
			const srcDir = this.appConfig.absolutePaths.srcDir;
			const patterns = scope.kinds.extensions.map((extension) => `**/*${extension}`);
			const failures = new Map<string, string>();
			for (const relativePath of await fileSystem.glob(patterns, { cwd: srcDir })) {
				const file = path.join(srcDir, relativePath);
				if (!this.owns(scope, file)) continue;
				const result = await this.transform(file);
				if (typeof result === 'string') failures.set(file, result);
			}
			this.recordFailures(failures);
		});
	}

	/**
	 * Rebuilds the stylesheets one watcher batch affects and returns those whose output changed, or that recovered.
	 *
	 * @remarks
	 * A changed file rebuilds every stylesheet whose transform read it, and itself when it is a stylesheet. One that
	 * another rebuilt stylesheet reads in turn is no exception: a Page can link both, as with a Tailwind entry that the
	 * stylesheets with `@apply` read for its theme. Which failures show is up to {@link recordFailures}. A created
	 * stylesheet, a `.pcss` partial included, also retries every stylesheet that failed, partials on their own included, since one may have failed
	 * on the missing import the new file satisfies, and a failed transform reports no dependencies. The changed files
	 * that are not stylesheets go to the Processor's `invalidateStylesheets` hook, which names the stylesheets they make
	 * stale. The processed stylesheet cache is emptied first, and again after the hook, so every path of this edit
	 * transforms with the current inputs.
	 */
	applyChanges(changes: StylesheetChanges, bridge: IClientBridge): Promise<string[]> {
		return this.enqueue(async () => {
			const scope = this.resolveScope();
			const resolve = (files: readonly string[]) => files.map((file) => path.resolve(file));
			const created = resolve(changes.created);
			const changed = resolve(changes.changed);
			const deleted = resolve(changes.deleted);
			for (const file of deleted) this.forget(file);

			this.classMapKept.clear();
			const cache = requireBuildRuntime(this.appConfig).processedStylesheets;
			cache.evict();
			const affected = this.collectAffected(scope, created, changed, deleted);
			for (const file of await this.invalidatedByContent(scope, [...created, ...changed, ...deleted], bridge)) {
				affected.add(file);
			}
			cache.evict();

			const restyled: string[] = [];
			const failures = new Map<string, string>();
			for (const file of affected) {
				const result = await this.rebuild(file, bridge);
				if (typeof result === 'string') failures.set(file, result);
				else if (result) restyled.push(file);
			}
			this.recordFailures(failures, bridge);
			return restyled;
		});
	}

	/** The stylesheets a batch's stylesheet changes affect, before the invalidation hook adds its own. */
	private collectAffected(
		scope: StylesheetScope,
		created: readonly string[],
		changed: readonly string[],
		deleted: readonly string[],
	): Set<string> {
		const affected = new Set<string>();
		for (const file of [...created, ...changed, ...deleted]) {
			for (const reader of this.dependents.get(file) ?? []) affected.add(reader);
		}
		for (const file of [...created, ...changed]) {
			if (this.owns(scope, file)) affected.add(file);
		}
		if (created.some((file) => this.owns(scope, file) || isImportableStylesheet(file))) {
			for (const file of [...this.failed.keys(), ...this.failedPartials]) affected.add(file);
		}
		return affected;
	}

	/**
	 * A digest of the last good output of `file`, or `undefined` when the service has none.
	 *
	 * @remarks
	 * The dev transform server versions a stylesheet import with it, so the URL changes when an `@import` partial or
	 * the Processor's content changes the CSS, not only when the stylesheet's own bytes do.
	 */
	version(file: string): string | undefined {
		return this.outputs.get(path.resolve(file))?.digest;
	}

	/**
	 * The error messages of the stylesheets whose latest transform failed and that no save has fixed yet.
	 *
	 * @remarks
	 * The HMR manager sends them after the updates of a batch, which the client would otherwise clear the overlay
	 * with, and to a browser that connects while they stand.
	 */
	failureMessages(): string[] {
		return [...this.failed.values()];
	}

	/**
	 * The module a binding import of `file` receives from its last good output, with the files that output read.
	 *
	 * @remarks
	 * A stylesheet that never compiled has no output: its module is empty, an empty string or an empty class map,
	 * so the importer still loads and the failure shows in the overlay.
	 */
	lastGoodModule(file: string): { code: string; dependencies: string[] } {
		const resolved = path.resolve(file);
		const output = this.outputs.get(resolved);
		const code = output
			? output.classMap === undefined
				? toStylesheetModule(output.css)
				: toClassMapModule(JSON.parse(output.classMap))
			: emptyStylesheetModule(getStylesheetKinds(this.appConfig).isCssModule(resolved));
		return { code, dependencies: [...(this.dependencies.get(resolved) ?? [])] };
	}

	/**
	 * Whether the latest batch rebuilt the CSS Module `file` and left its class map as it was.
	 *
	 * @remarks
	 * The browser then needs only the new CSS, which `css-update` carries; the modules that import the class map keep
	 * working, so the watcher does not hot-update them. A CSS Module this batch did not rebuild, or deleted, or one
	 * whose class map changed, answers `false`, as does any other stylesheet.
	 */
	keepsClassMap(file: string): boolean {
		return this.classMapKept.get(path.resolve(file)) ?? false;
	}

	/**
	 * The stylesheets the Processor's invalidation hook names for the files of a batch that are not stylesheets.
	 *
	 * @remarks
	 * A hook that throws is logged and shown, and invalidates nothing, so the rest of the batch still updates.
	 */
	private async invalidatedByContent(
		{ processor, kinds }: StylesheetScope,
		files: readonly string[],
		bridge: IClientBridge,
	): Promise<string[]> {
		const content = files.filter((file) => !kinds.isStylesheet(file));
		if (content.length === 0 || !processor?.invalidateStylesheets) return [];
		let invalidated: StylesheetInvalidation;
		try {
			invalidated = await processor.invalidateStylesheets(content);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			appLogger.error(`Processor ${processor.name} failed to invalidate stylesheets: ${message}`);
			bridge.error(message);
			return [];
		}
		if (invalidated === 'all') return this.entries();
		return invalidated.map((file) => path.resolve(file)).filter((file) => this.owns({ processor, kinds }, file));
	}

	/** The stylesheets the service processed, or failed to, that no other stylesheet imports. */
	private entries(): string[] {
		return [...new Set([...this.outputs.keys(), ...this.failed.keys()])].filter(
			(file) => ![...(this.dependents.get(file) ?? [])].some((reader) => this.imports(reader, file)),
		);
	}

	private owns({ processor, kinds }: StylesheetScope, file: string): boolean {
		return (
			(processor?.canProcessAsset('stylesheet', file) ?? true) &&
			kinds.isStylesheet(file) &&
			(kinds.scopesCssModules || !kinds.isCssModule(file)) &&
			!isPathInside(file, this.appConfig.absolutePaths.publicDir)
		);
	}

	/**
	 * Processes `file` and returns whether its output changed or it recovered from a failure that was shown, or the
	 * error message when it failed.
	 */
	private async rebuild(file: string, bridge: IClientBridge): Promise<boolean | string> {
		const result = await this.transform(file, bridge);
		if (typeof result === 'string') return result;
		this.failedPartials.delete(file);
		const recovered = this.failed.delete(file);
		if (recovered && !result) bridge.cssUpdate(file);
		return recovered || result;
	}

	/**
	 * Records the stylesheets that failed together and shows the errors no other stylesheet accounts for.
	 *
	 * @remarks
	 * A partial may only compile inside the stylesheets that import it, so its error is not shown while one of those
	 * built, or shows an error of its own. A stylesheet that only references another, as one with `@apply` does with
	 * the Tailwind entry, accounts for nothing: it can build while the other fails. The other way round it does: when
	 * the referenced stylesheet failed with it, the error of that one is shown and its own is not, so one mistake in a
	 * Tailwind entry shows once.
	 */
	private recordFailures(failures: ReadonlyMap<string, string>, bridge?: IClientBridge): void {
		const failing = [...failures].map(([file, message]) => {
			const importers = [...(this.dependents.get(file) ?? [])].filter((reader) => this.imports(reader, file));
			const referenced = [...failures.keys()].filter(
				(other) => this.dependents.get(other)?.has(file) && !this.imports(file, other),
			);
			return { file, message, importers, referenced };
		});
		for (const { file } of failing) this.failed.delete(file);
		const dependsOnOthers = ({ importers, referenced }: (typeof failing)[number]) =>
			(importers.length > 0 ? 2 : 0) + (referenced.length > 0 ? 1 : 0);
		failing.sort((left, right) => dependsOnOthers(left) - dependsOnOthers(right));
		for (const { file, message, importers, referenced } of failing) {
			if (
				importers.some((importer) => this.failed.has(importer) || !failures.has(importer)) ||
				referenced.some((other) => this.failed.has(other))
			) {
				this.failedPartials.add(file);
				appLogger.debug(`Another stylesheet accounts for the failure of ${file}: ${message}`);
				continue;
			}
			this.failedPartials.delete(file);
			this.failed.set(file, message);
			appLogger.error(`Failed to process stylesheet ${file}: ${message}`);
			bridge?.error(message);
		}
	}

	/**
	 * Whether `reader`, whose transform read `file`, imports it, directly or through another stylesheet, rather than
	 * only referencing it.
	 *
	 * @remarks
	 * A Processor reports both as dependencies, so the `@import`s of the source decide. A stylesheet in another
	 * language, such as Sass, counts as importing, since only its Processor can read it.
	 */
	private imports(reader: string, file: string): boolean {
		if (!isImportableStylesheet(reader) || !fileSystem.exists(reader)) return true;
		const source = fileSystem.readFileSync(reader);
		return listImportedStylesheets(this.appConfig.rootDir, source, reader, 'imports').includes(file);
	}

	/**
	 * Transforms `file` and records its output and dependencies.
	 *
	 * @returns Whether the output changed, which writes it and, with a `bridge`, sends `css-update`; or the error
	 * message when the transform failed.
	 */
	private async transform(file: string, bridge?: IClientBridge): Promise<boolean | string> {
		if (!fileSystem.exists(file)) return false;
		let processed: ProcessedStylesheet;
		try {
			processed = await applyStylesheetProcessors(this.appConfig, await fileSystem.readFile(file), file);
		} catch (error) {
			return error instanceof Error ? error.message : String(error);
		}
		const { css, dependencies, exports } = processed;
		const classMap = exports ? JSON.stringify(exports) : undefined;
		this.recordDependencies(file, dependencies);
		const previous = this.outputs.get(file);
		if (classMap !== undefined)
			this.classMapKept.set(file, previous !== undefined && previous.classMap === classMap);
		if (previous?.css === css && previous.classMap === classMap) return false;
		const { srcDir, distDir } = this.appConfig.absolutePaths;
		writeSourceRelativeStylesheet({ srcDir, distDir, basePath: this.appConfig.basePath }, file, css);
		this.outputs.set(file, { css, classMap, digest: contentHash(classMap ?? css) });
		bridge?.cssUpdate(file);
		return true;
	}

	private recordDependencies(file: string, dependencies: readonly string[]): void {
		for (const dependency of this.dependencies.get(file) ?? []) {
			const dependents = this.dependents.get(dependency);
			dependents?.delete(file);
			if (dependents?.size === 0) this.dependents.delete(dependency);
		}
		this.dependencies.set(file, new Set(dependencies));
		for (const dependency of dependencies) {
			const dependents = this.dependents.get(dependency) ?? new Set<string>();
			dependents.add(file);
			this.dependents.set(dependency, dependents);
		}
	}

	/** Drops a deleted stylesheet's output and the files it read; the stylesheets that read it stay mapped to it. */
	private forget(file: string): void {
		this.outputs.delete(file);
		this.failed.delete(file);
		this.failedPartials.delete(file);
		this.recordDependencies(file, []);
		this.dependencies.delete(file);
	}

	private enqueue<T>(task: () => Promise<T>): Promise<T> {
		const run = this.queue.then(task, task);
		this.queue = run.catch(() => undefined);
		return run;
	}
}

/** Returns the one lazily created development stylesheet service of a finalized app. */
export function getDevelopmentStylesheetService(appConfig: EcoPagesAppConfig): DevelopmentStylesheetService {
	const runtime = requireBuildRuntime(appConfig);
	runtime.developmentStylesheets ??= new DevelopmentStylesheetService(appConfig);
	return runtime.developmentStylesheets;
}
