import type { DevState } from './dev-state.ts';

/** What the index needs of a module the graph holds: the files its compile read, the modules and files it imports. */
export type VersionedModule = {
	/** The inputs of the module's compile, as {@link DevState} keys. */
	inputs: readonly string[];
	/** The keys of the compiled modules it imports. */
	children: readonly string[];
	/** The inputs of the imports that are not compiled modules, such as stylesheets. */
	leaves: readonly string[];
};

/**
 * The version of each module the browser loads, one number per state of the module.
 *
 * @remarks
 * A module's version is the {@link DevState} generation in which anything in its import closure last changed: the
 * files its compile read, the data a plugin provides, a stylesheet it imports, or a module it imports, at any depth.
 * It is the model Vite uses for `?t=<lastHMRTimestamp>`, where an edit stamps the changed module and its importers
 * with one timestamp, and an import of a module names the stamp it holds. Every module of an import cycle holds the
 * same version, so the URL an HMR update imports and the URL the rest of the cycle imports are one, and the cycle
 * evaluates once.
 *
 * Versions are derived from the state and kept: a change drops the version of the modules whose closure it reaches,
 * found through the inputs and the importers the index holds, and a module's version is computed once until then.
 * A request therefore reads a number, and the cost of a change follows the modules it reaches and not the size of
 * the graph. A reset drops them all.
 */
export class ModuleVersionIndex {
	private readonly state: DevState;
	private readonly modules = new Map<string, VersionedModule>();
	private readonly versions = new Map<string, number>();
	/** The modules whose compile read, or whose imports include, an input. */
	private readonly readers = new Map<string, Set<string>>();
	/** The modules that import a module. */
	private readonly importers = new Map<string, Set<string>>();

	constructor(state: DevState) {
		this.state = state;
		state.onChange((input) => (input === undefined ? this.clearVersions() : this.invalidateInput(input)));
	}

	/** Holds `module`, which replaces the one held under `key`, and drops what its old closure fixed. */
	set(key: string, module: VersionedModule): void {
		this.delete(key);
		this.modules.set(key, module);
		for (const input of [...module.inputs, ...module.leaves]) addTo(this.readers, input, key);
		for (const child of module.children) addTo(this.importers, child, key);
		this.invalidateModule(key);
	}

	/** Forgets the module held under `key`. */
	delete(key: string): void {
		const module = this.modules.get(key);
		if (!module) return;
		for (const input of [...module.inputs, ...module.leaves]) removeFrom(this.readers, input, key);
		for (const child of module.children) removeFrom(this.importers, child, key);
		this.modules.delete(key);
		this.invalidateModule(key);
	}

	/** The version of the module held under `key`, or `undefined` when the index holds none. */
	version(key: string): number | undefined {
		if (!this.modules.has(key)) return undefined;
		const memo = this.versions.get(key);
		if (memo !== undefined) return memo;
		this.compute(key);
		return this.versions.get(key);
	}

	/** The version of a file the browser imports that no compile produces, such as a stylesheet. */
	leafVersion(input: string): number {
		return this.state.lastChange([input]);
	}

	private invalidateInput(input: string): void {
		for (const key of [...(this.readers.get(input) ?? [])]) this.invalidateModule(key);
	}

	/** Drops the version of `key` and of every module that imports it, directly or not. */
	private invalidateModule(key: string): void {
		const pending = [key];
		while (pending.length > 0) {
			const next = pending.pop()!;
			if (!this.versions.delete(next)) {
				if (next !== key) continue;
			}
			pending.push(...(this.importers.get(next) ?? []));
		}
	}

	private clearVersions(): void {
		this.versions.clear();
	}

	/** Versions `root` and every module of its closure that has no version yet, one strongly connected component at a time. */
	private compute(root: string): void {
		const order = new Map<string, number>();
		const lowLink = new Map<string, number>();
		const stack: string[] = [];
		const onStack = new Set<string>();

		const visit = (key: string): void => {
			order.set(key, order.size);
			lowLink.set(key, order.get(key)!);
			stack.push(key);
			onStack.add(key);
			for (const child of this.modules.get(key)!.children) {
				if (!this.modules.has(child) || this.versions.has(child)) continue;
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
			this.assign(members);
		};

		visit(root);
	}

	private assign(members: readonly string[]): void {
		const memberSet = new Set(members);
		let version = 0;
		for (const key of members) {
			const module = this.modules.get(key)!;
			version = Math.max(version, this.state.lastChange([...module.inputs, ...module.leaves]));
			for (const child of module.children) {
				if (memberSet.has(child)) continue;
				version = Math.max(version, this.versions.get(child) ?? this.state.lastChange([]));
			}
		}
		for (const key of members) this.versions.set(key, version);
	}
}

function addTo(map: Map<string, Set<string>>, key: string, value: string): void {
	const set = map.get(key);
	if (set) set.add(value);
	else map.set(key, new Set([value]));
}

function removeFrom(map: Map<string, Set<string>>, key: string, value: string): void {
	const set = map.get(key);
	if (!set) return;
	set.delete(value);
	if (set.size === 0) map.delete(key);
}
