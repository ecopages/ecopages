import { describe, expect, it, vi } from 'vitest';
import { canonicalPath, DevState, pluginInput } from './dev-state.ts';
import { ModuleVersionIndex } from './dev-module-versions.ts';

const file = (name: string) => canonicalPath(`/virtual/${name}`);

function hold(
	index: ModuleVersionIndex,
	name: string,
	options: { children?: string[]; leaves?: string[]; inputs?: string[] } = {},
): void {
	index.set(file(name), {
		inputs: [file(name), ...(options.inputs ?? [])],
		children: (options.children ?? []).map(file),
		leaves: (options.leaves ?? []).map(file),
	});
}

describe('ModuleVersionIndex', () => {
	it('keeps the generation of a deleted module in the version of its importers until they read their imports again', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		hold(index, 'page.ts', { children: ['child.ts'] });
		hold(index, 'child.ts');
		state.fileChanged('/virtual/child.ts');
		const edited = index.version(file('page.ts'));

		state.fileChanged('/virtual/child.ts');
		index.delete(file('child.ts'), [file('child.ts')]);

		expect(index.version(file('page.ts'))).toBe(state.generation);
		expect(index.version(file('page.ts'))).toBeGreaterThan(edited!);
		expect(index.held(file('child.ts'))?.deleted).toBe(true);

		state.fileChanged('/virtual/page.ts');
		hold(index, 'page.ts');

		expect(index.held(file('child.ts'))).toBeUndefined();
		expect(index.version(file('page.ts'))).toBe(state.generation);
	});

	it('never goes back when a module stops importing the one that changed last', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		hold(index, 'page.ts', { children: ['child.ts'] });
		hold(index, 'child.ts');
		state.fileChanged('/virtual/page.ts');
		state.fileChanged('/virtual/child.ts');
		const importing = index.version(file('page.ts'));

		hold(index, 'page.ts');

		expect(index.version(file('page.ts'))).toBe(importing);
	});

	it('takes a module that is created again as a new version for the modules that import it', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		hold(index, 'page.ts', { children: ['child.ts'] });
		hold(index, 'child.ts');
		index.delete(file('child.ts'), [file('child.ts')]);
		const whileDeleted = index.version(file('page.ts'));

		state.fileChanged('/virtual/child.ts');
		hold(index, 'child.ts');

		expect(index.held(file('child.ts'))?.deleted).toBeUndefined();
		expect(index.version(file('page.ts'))).toBeGreaterThan(whileDeleted!);
		expect(index.version(file('page.ts'))).toBe(state.generation);
	});

	it('holds and versions a module that imports itself, at registration and after an edit', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);

		hold(index, 'self.ts', { children: ['self.ts'] });
		hold(index, 'page.ts', { children: ['self.ts'] });
		const registered = index.version(file('self.ts'));
		state.fileChanged('/virtual/self.ts');

		expect(registered).toBeDefined();
		expect(index.version(file('self.ts'))).toBe(state.generation);
		expect(index.version(file('page.ts'))).toBe(state.generation);
	});

	it('names an unchanged module by the same version, however often it is asked', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		hold(index, 'page.ts', { children: ['barrel.ts'] });
		hold(index, 'barrel.ts');

		const before = index.version(file('page.ts'));
		state.fileChanged('/virtual/unrelated.ts');

		expect(index.version(file('page.ts'))).toBe(before);
	});

	it('gives a module and every importer of it, at any depth, the generation of the change', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		hold(index, 'page.ts', { children: ['barrel.ts'] });
		hold(index, 'barrel.ts', { children: ['leaf.ts'] });
		hold(index, 'leaf.ts');
		hold(index, 'sibling.ts');
		const sibling = index.version(file('sibling.ts'));
		index.version(file('page.ts'));

		state.fileChanged('/virtual/leaf.ts');

		const changedAt = state.generation;
		expect(index.version(file('leaf.ts'))).toBe(changedAt);
		expect(index.version(file('barrel.ts'))).toBe(changedAt);
		expect(index.version(file('page.ts'))).toBe(changedAt);
		expect(index.version(file('sibling.ts'))).toBe(sibling);
	});

	it('gives the modules of an import cycle one version, so the cycle is imported by one URL', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		hold(index, 'page.ts', { children: ['barrel.ts'] });
		hold(index, 'barrel.ts', { children: ['page.ts'] });

		state.fileChanged('/virtual/barrel.ts');

		expect(index.version(file('page.ts'))).toBe(state.generation);
		expect(index.version(file('barrel.ts'))).toBe(state.generation);
	});

	it('reaches a module through a stylesheet it imports, as an edit to an @import partial reports it', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		hold(index, 'page.ts', { children: ['barrel.ts'] });
		hold(index, 'barrel.ts', { leaves: ['styles.css'] });
		const before = index.version(file('page.ts'));

		state.fileChanged('/virtual/styles.css');

		expect(index.version(file('barrel.ts'))).toBe(state.generation);
		expect(index.version(file('page.ts'))).toBe(state.generation);
		expect(state.generation).not.toBe(before);
	});

	it('reaches a module through the plugin that provided one of its imports', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		hold(index, 'page.ts', { inputs: [pluginInput('content')] });

		state.pluginChanged('content');

		expect(index.version(file('page.ts'))).toBe(state.generation);
	});

	it('moves every module past a reset', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		hold(index, 'a.ts');
		const before = index.version(file('a.ts'));

		state.reset();

		expect(index.version(file('a.ts'))).toBe(state.generation);
		expect(state.generation).toBeGreaterThan(before!);
	});

	it('names a module again by the generation of its new closure when its imports change', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		hold(index, 'page.ts');
		hold(index, 'extra.ts');
		state.fileChanged('/virtual/extra.ts');
		const extraChange = state.generation;
		const before = index.version(file('page.ts'));

		hold(index, 'page.ts', { children: ['extra.ts'] });

		expect(index.version(file('page.ts'))).toBe(extraChange);
		expect(before).toBeLessThan(extraChange);
	});

	it('forgets a deleted module', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		hold(index, 'a.ts');

		index.delete(file('a.ts'));

		expect(index.version(file('a.ts'))).toBeUndefined();
	});

	it('does work for a change that follows what the change reaches, not the size of the graph', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		const depth = 2000;
		for (let level = 0; level < depth; level += 1) {
			hold(index, `m${level}.ts`, { children: level + 1 < depth ? [`m${level + 1}.ts`] : [] });
		}
		index.version(file('m0.ts'));
		const lastChange = vi.spyOn(state, 'lastChange');

		state.fileChanged('/virtual/elsewhere.ts');
		index.version(file('m0.ts'));
		expect(lastChange).not.toHaveBeenCalled();

		state.fileChanged(`/virtual/m${depth - 1}.ts`);
		index.version(file('m0.ts'));
		const afterLeaf = lastChange.mock.calls.length;
		expect(afterLeaf).toBeLessThanOrEqual(depth);

		state.fileChanged('/virtual/m0.ts');
		lastChange.mockClear();
		index.version(file('m0.ts'));
		expect(lastChange.mock.calls.length).toBe(1);
	});

	it('versions an import chain deeper than the call stack, and a cycle at its end', () => {
		const state = new DevState();
		const index = new ModuleVersionIndex(state);
		const depth = 20_000;
		for (let level = 0; level < depth; level += 1) {
			hold(index, `m${level}.ts`, { children: [level + 1 < depth ? `m${level + 1}.ts` : `m${depth - 2}.ts`] });
		}

		state.fileChanged(`/virtual/m${depth - 1}.ts`);
		const version = index.version(file('m0.ts'));

		expect(version).toBe(state.generation);
		expect(index.version(file(`m${depth - 2}.ts`))).toBe(version);
	}, 30_000);
});
