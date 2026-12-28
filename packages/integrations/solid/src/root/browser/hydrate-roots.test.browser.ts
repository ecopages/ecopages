import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderRootElement } from '../root-element.ts';
import { getRegisteredRerunScript } from '@ecopages/core/client';
import { hydrateRoots, LATE_ROOT_LIMIT_MS } from './hydrate-roots.ts';

const stops: (() => void)[] = [];

beforeEach(() => void vi.useFakeTimers());

afterEach(() => {
	for (const stop of stops.splice(0)) stop();
	vi.useRealTimers();
	document.body.replaceChildren();
});

/** Starts the roots `names`, whose modules arrive when the test calls `arrive`. */
function start(names: readonly string[]) {
	document.body.innerHTML = names
		.map((name) => {
			const root = { kind: 'component', moduleUrl: name, componentId: name, renderId: `${name}-` } as const;
			const { open, close } = renderRootElement({ ...root, payload: { props: {} } });
			return `${open}<b>${name}</b>${close}`;
		})
		.join('');
	const modules = new Map(names.map((name) => [name, Promise.withResolvers<unknown>()]));
	const hydrated: string[] = [];
	const hydrate = hydrateRoots({
		scriptId: `test-${names.join('-')}`,
		framework: 'Test',
		importModule: (moduleUrl) => modules.get(moduleUrl)!.promise,
		hydrate: ({ root }) => {
			hydrated.push(root.componentId);
			return () => {};
		},
	});
	stops.push(hydrate.dispose);
	const arrive = async (name: string) => {
		const component = Object.assign(() => {}, { config: { identity: { id: name } } });
		modules.get(name)!.resolve({ component });
		await vi.advanceTimersByTimeAsync(0);
	};
	/** Rejects the load of `name`. A later import of it waits for `arrive` again. */
	const fail = async (name: string) => {
		const { reject } = modules.get(name)!;
		modules.set(name, Promise.withResolvers<unknown>());
		reject(new TypeError('Failed to fetch dynamically imported module'));
		await vi.advanceTimersByTimeAsync(0);
	};
	return { hydrated, arrive, fail };
}

it('hydrates the roots together, in the order of the document', async () => {
	const { hydrated, arrive } = start(['one', 'two']);

	await arrive('two');
	expect(hydrated).toEqual([]);

	await arrive('one');
	expect(hydrated).toEqual(['one', 'two']);
});

it('hydrates the others without a module that does not arrive, and its root once it does', async () => {
	const { hydrated, arrive } = start(['stuck', 'three', 'four']);
	await arrive('three');
	await arrive('four');

	await vi.advanceTimersByTimeAsync(LATE_ROOT_LIMIT_MS - 1);
	expect(hydrated).toEqual([]);

	await vi.advanceTimersByTimeAsync(1);
	expect(hydrated).toEqual(['three', 'four']);

	await arrive('stuck');
	expect(hydrated).toEqual(['three', 'four', 'stuck']);
	expect(document.querySelectorAll('[data-eco-hydrated]')).toHaveLength(3);
});

it('tries a root whose module failed to load again after a navigation that keeps it', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	const { hydrated, arrive, fail } = start(['kept', 'broken']);
	await arrive('kept');
	await fail('broken');
	expect(hydrated).toEqual(['kept']);

	getRegisteredRerunScript('test-kept-broken')?.();
	await arrive('broken');

	expect(hydrated).toEqual(['kept', 'broken']);
	expect(document.querySelectorAll('[data-eco-hydrated]')).toHaveLength(2);
});
