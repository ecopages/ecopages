import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderRootElement } from '../root-element.ts';
import { hydrateRoots, LATE_ROOT_LIMIT_MS } from './hydrate-roots.ts';

beforeEach(() => void vi.useFakeTimers());

afterEach(() => {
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
	const disposed: string[] = [];
	hydrateRoots({
		scriptId: `test-${names.join('-')}`,
		framework: 'Test',
		importModule: (moduleUrl) => modules.get(moduleUrl)!.promise,
		hydrate: ({ root }) => {
			hydrated.push(root.componentId);
			return () => void disposed.push(root.componentId);
		},
	});
	const arrive = async (name: string) => {
		const component = Object.assign(() => {}, { config: { identity: { id: name } } });
		modules.get(name)!.resolve({ component });
		await vi.advanceTimersByTimeAsync(0);
	};
	return { hydrated, disposed, arrive };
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

/** The host of the root that renders `name`. */
const hostOf = (name: string) =>
	[...document.querySelectorAll('b')].find((element) => element.textContent === name)!.parentElement!;

/** Runs the callbacks of the mutations made so far, which are microtasks. */
const observed = () => Promise.resolve();

it('disposes a root once its HTML is removed without a navigation, also with an element around it', async () => {
	const { disposed, arrive } = start(['five', 'six']);
	await arrive('five');
	await arrive('six');
	const around = document.createElement('div');
	document.body.append(around);
	around.append(hostOf('six'));
	await observed();

	hostOf('five').remove();
	await observed();
	expect(disposed).toEqual(['five']);

	around.remove();
	await observed();
	expect(disposed).toEqual(['five', 'six']);
});

it('keeps a root that is moved', async () => {
	const { disposed, arrive } = start(['seven']);
	await arrive('seven');
	const around = document.createElement('div');
	document.body.append(around);

	around.append(hostOf('seven'));
	await observed();

	expect(disposed).toEqual([]);
});

it('observes the document only while it has hydrated roots', async () => {
	const observe = vi.spyOn(MutationObserver.prototype, 'observe');
	const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
	const { arrive } = start(['eight']);
	expect(observe).not.toHaveBeenCalled();

	await arrive('eight');
	expect(observe).toHaveBeenCalled();
	expect(disconnect).not.toHaveBeenCalled();

	hostOf('eight').remove();
	await observed();
	expect(disconnect).toHaveBeenCalled();
});
