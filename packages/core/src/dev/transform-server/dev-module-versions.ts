import type { DevState } from './dev-state.ts';

/** What the index needs of a module the graph holds: the files its compile read, the modules and files it imports. */
export type VersionedModule = {
	/** The inputs of the module's compile, as {@link DevState} keys. */
	inputs: readonly string[];
	/** The keys of the compiled modules it imports. */
	children: readonly string[];
	/** The inputs of the imports that are not compiled modules, such as stylesheets. */
	leaves: readonly string[];
	/**
	 * Set on the record of a module that no longer exists: it holds the generation of its deletion for the modules that
	 * still name it, and goes once none does.
	 */
	deleted?: boolean;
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
	/** The version each pinned module holds in place of the generation of its own inputs; see {@link pin}. */
	private readonly pins = new Map<string, { version: number; file: string }>();
	/** The modules whose compile read, or whose imports include, an input. */
	private readonly readers = new Map<string, Set<string>>();
	/** The modules that import a module. */
	private readonly importers = new Map<string, Set<string>>();

	constructor(state: DevState) {
		this.state = state;
		state.onChange((input) => (input === undefined ? this.clearVersions() : this.invalidateInput(input)));
	}

	/**
	 * Holds the module under `key`, whose file is `file` as the {@link DevState} keys it, at `version` as far as its own inputs go, until it is unpinned or deleted.
	 *
	 * @remarks
	 * A module whose compile fails still serves the bytes it last compiled to, written for the version it had then.
	 * Its inputs have moved on, and a version taken from them would name bytes nobody serves, and move the modules of
	 * its import cycle, whose bytes name the earlier one, to a version they are refused at. The pin keeps the version
	 * of the bytes that are served. The file of a pinned module is not counted as an input of any module, since the
	 * modules that read it, such as the others of its import cycle, would take its failed edit as their own change;
	 * a change of anything else the module imports still moves it.
	 */
	pin(key: string, file: string, version: number): void {
		this.pins.set(key, { version, file });
		this.invalidateModule(key);
	}

	/** Ends the pin of the module under `key`, when it has one. */
	unpin(key: string): void {
		if (this.pins.delete(key)) this.invalidateModule(key);
	}

	/** Ends every pin. */
	unpinAll(): void {
		if (this.pins.size === 0) return;
		this.pins.clear();
		this.clearVersions();
	}

	/** Holds `module`, which replaces the one held under `key`, and drops what its old closure fixed. */
	set(key: string, module: VersionedModule): void {
		const previous = this.unhold(key);
		this.modules.set(key, module);
		for (const input of [...module.inputs, ...module.leaves]) addTo(this.readers, input, key);
		for (const child of module.children) addTo(this.importers, child, key);
		for (const child of previous?.children ?? []) this.collect(child);
		this.invalidateModule(key);
	}

	/**
	 * Forgets the module held under `key`.
	 *
	 * @remarks
	 * The importers of the module still name it until they read their edges again, and its version, taken from the
	 * generation of its own file, is part of theirs, so a module they name that is gone stays as a record of its
	 * deletion, with `inputs` its file, until no module names it. An importer's version therefore never goes back
	 * when a module it imports is deleted, and a module that is created again is a new version.
	 */
	delete(key: string, inputs: readonly string[] = []): void {
		const previous = this.unhold(key);
		this.pins.delete(key);
		if (this.importers.has(key) && inputs.length > 0) {
			this.modules.set(key, { inputs, children: [], leaves: [], deleted: true });
			for (const input of inputs) addTo(this.readers, input, key);
		}
		for (const child of previous?.children ?? []) this.collect(child);
		this.invalidateModule(key);
	}

	/** Removes the module held under `key` and the edges it fixed, and returns it. */
	private unhold(key: string): VersionedModule | undefined {
		const module = this.modules.get(key);
		if (!module) return undefined;
		for (const input of [...module.inputs, ...module.leaves]) removeFrom(this.readers, input, key);
		for (const child of module.children) removeFrom(this.importers, child, key);
		this.modules.delete(key);
		return module;
	}

	/** Drops the record of a deleted module once no module imports it. */
	private collect(key: string): void {
		const module = this.modules.get(key);
		if (!module?.deleted || this.importers.has(key)) return;
		this.unhold(key);
		this.versions.delete(key);
	}

	/** The keys of the modules that import the module under `key`. */
	importersOf(key: string): readonly string[] {
		return [...(this.importers.get(key) ?? [])];
	}

	/** What the index holds under `key`, or `undefined`. */
	held(key: string): VersionedModule | undefined {
		return this.modules.get(key);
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

	/**
	 * Drops the version of `key` and of every module that imports it, directly or not.
	 *
	 * @remarks
	 * Each module is visited once, so a module that imports itself, or an import cycle, ends the walk. The walk
	 * passes through `key` whether or not it held a version, because its importers may have been versioned from
	 * the old closure; any other module without a version has importers without one.
	 */
	private invalidateModule(key: string): void {
		const visited = new Set<string>();
		const pending = [key];
		while (pending.length > 0) {
			const next = pending.pop()!;
			if (visited.has(next)) continue;
			visited.add(next);
			if (!this.versions.delete(next) && next !== key) continue;
			pending.push(...(this.importers.get(next) ?? []));
		}
	}

	private clearVersions(): void {
		this.versions.clear();
	}

	/**
	 * Versions `root` and every module of its closure that has no version yet, one strongly connected component at a
	 * time.
	 *
	 * @remarks
	 * Tarjan's algorithm with an explicit frame stack: an import chain is as deep as the app's longest one, which can
	 * pass the call stack.
	 */
	private compute(root: string): void {
		const order = new Map<string, number>();
		const lowLink = new Map<string, number>();
		const stack: string[] = [];
		const onStack = new Set<string>();
		const frames: { key: string; children: readonly string[]; next: number }[] = [];

		const enter = (key: string): void => {
			order.set(key, order.size);
			lowLink.set(key, order.get(key)!);
			stack.push(key);
			onStack.add(key);
			frames.push({ key, children: this.modules.get(key)!.children, next: 0 });
		};

		enter(root);
		while (frames.length > 0) {
			const frame = frames[frames.length - 1]!;
			const { key } = frame;
			if (frame.next < frame.children.length) {
				const child = frame.children[frame.next++]!;
				if (!this.modules.has(child) || this.versions.has(child)) continue;
				if (!order.has(child)) enter(child);
				else if (onStack.has(child)) lowLink.set(key, Math.min(lowLink.get(key)!, order.get(child)!));
				continue;
			}
			frames.pop();
			const parent = frames[frames.length - 1];
			if (parent) lowLink.set(parent.key, Math.min(lowLink.get(parent.key)!, lowLink.get(key)!));
			if (lowLink.get(key) !== order.get(key)) continue;
			const members: string[] = [];
			for (let member = stack.pop()!; ; member = stack.pop()!) {
				onStack.delete(member);
				members.push(member);
				if (member === key) break;
			}
			this.assign(members);
		}
	}

	private assign(members: readonly string[]): void {
		const memberSet = new Set(members);
		const pinnedFiles = new Set([...this.pins.values()].map((pin) => pin.file));
		let version = 0;
		for (const key of members) {
			const module = this.modules.get(key)!;
			const inputs = [...module.inputs, ...module.leaves].filter((input) => !pinnedFiles.has(input));
			version = Math.max(version, this.pins.get(key)?.version ?? 0, this.state.lastChange(inputs));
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
