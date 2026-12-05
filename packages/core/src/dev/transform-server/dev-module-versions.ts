import { contentHash } from '../../utils/content-hash.ts';
import { browserModuleKey, type BrowserGraphCrawl, type BrowserModuleRef } from './dev-browser-module-graph.ts';
import type { CompiledDevModule } from './dev-transform-bundler.ts';
import type { ModuleVersion } from './dev-transform-import-rewriter.ts';

export type ModuleVersionsOptions = {
	/** The crawl the versions are derived from, or none: every module then takes its leaf version. */
	crawl?: BrowserGraphCrawl;
	/** A hash of one module's compiled output. */
	hashCompiled: (compiled: CompiledDevModule) => string;
	/** The version of a module that is not compiled in the crawl, such as a data file or a stylesheet, or `undefined` for its source hash. */
	leafVersion: (modulePath: string) => string | undefined;
	/** The version of a leaf with no `leafVersion`: the hash of its source. */
	sourceVersion: (modulePath: string) => string | undefined;
	isStylesheet: (modulePath: string) => boolean;
};

/**
 * The version each project module's URL names, derived from what the browser loads when it imports the module.
 *
 * @remarks
 * A module's version is a hash of its own compiled output and of the versions of the modules it imports, so a change
 * anywhere below it, such as the data a plugin inlined into a module three imports away, gives every importer on the
 * way a new URL, and a browser that holds the module imports it again. Modules that import each other have no order
 * to hash in, so a cycle is one unit: its members share the hash of all their outputs and of what they import from
 * outside. A module that is not compiled in the crawl, such as a data file or a stylesheet, is a leaf, versioned by the
 * output the stylesheet service last produced for it or else by its source. A module is keyed by its path and its
 * variant, since a variant is another compile.
 */
export class ModuleVersions {
	private readonly options: ModuleVersionsOptions;
	private readonly versions = new Map<string, string>();
	private readonly leaves = new Map<string, string | undefined>();
	private computed = false;

	constructor(options: ModuleVersionsOptions) {
		this.options = options;
	}

	/** The lookup the import rewriter takes. */
	readonly lookup: ModuleVersion = (modulePath, variant) => this.version(modulePath, variant);

	/** The version of the module at `modulePath` in `variant`, or `undefined` when it is versioned by its source alone. */
	version(modulePath: string, variant?: string): string | undefined {
		const key = browserModuleKey(modulePath, variant);
		if (!this.isCompiled(key, modulePath)) return this.options.leafVersion(modulePath);
		this.compute();
		return this.versions.get(key);
	}

	private isCompiled(key: string, modulePath: string): boolean {
		return this.options.crawl?.modules.get(key)?.compiled !== undefined && !this.options.isStylesheet(modulePath);
	}

	/** The leaf version a hash of a parent holds for a module outside the compiled closure. */
	private leafValue(modulePath: string): string {
		let value = this.leaves.get(modulePath);
		if (value === undefined) {
			value = this.options.leafVersion(modulePath) ?? this.options.sourceVersion(modulePath) ?? 'missing';
			this.leaves.set(modulePath, value);
		}
		return value;
	}

	/** Versions every compiled module of the crawl, one strongly connected component at a time. */
	private compute(): void {
		if (this.computed) return;
		this.computed = true;
		const modules = this.options.crawl?.modules;
		if (!modules) return;

		const order = new Map<string, number>();
		const lowLink = new Map<string, number>();
		const stack: string[] = [];
		const onStack = new Set<string>();
		const childrenOf = (key: string): string[] =>
			(modules.get(key)?.children ?? []).map((child: BrowserModuleRef) =>
				browserModuleKey(child.path, child.variant),
			);
		const isCompiledKey = (key: string): boolean => {
			const module = modules.get(key);
			return module?.compiled !== undefined && !this.options.isStylesheet(key.replace(/\?[^/]*$/u, ''));
		};

		const visit = (key: string): void => {
			order.set(key, order.size);
			lowLink.set(key, order.get(key)!);
			stack.push(key);
			onStack.add(key);
			for (const child of childrenOf(key)) {
				if (!isCompiledKey(child)) continue;
				if (!order.has(child)) {
					visit(child);
					lowLink.set(key, Math.min(lowLink.get(key)!, lowLink.get(child)!));
				} else if (onStack.has(child)) {
					lowLink.set(key, Math.min(lowLink.get(key)!, order.get(child)!));
				}
			}
			if (lowLink.get(key) !== order.get(key)) return;
			const members: string[] = [];
			for (let member = stack.pop()!; ; member = stack.pop()!) {
				onStack.delete(member);
				members.push(member);
				if (member === key) break;
			}
			this.hashComponent(members, childrenOf, isCompiledKey);
		};

		for (const key of modules.keys()) {
			if (isCompiledKey(key) && !order.has(key)) visit(key);
		}
	}

	private hashComponent(
		members: readonly string[],
		childrenOf: (key: string) => string[],
		isCompiledKey: (key: string) => boolean,
	): void {
		const modules = this.options.crawl!.modules;
		const memberSet = new Set(members);
		const own = members.toSorted().map((key) => `${key}:${this.options.hashCompiled(modules.get(key)!.compiled!)}`);
		const outside = new Set<string>();
		for (const member of members) {
			for (const child of childrenOf(member)) {
				if (memberSet.has(child)) continue;
				outside.add(
					`${child}:${isCompiledKey(child) ? this.versions.get(child)! : this.leafValue(child.replace(/\?[^/]*$/u, ''))}`,
				);
			}
		}
		const version = contentHash([...own, ...[...outside].toSorted()].join('\n'), 16);
		for (const member of members) this.versions.set(member, version);
	}
}
