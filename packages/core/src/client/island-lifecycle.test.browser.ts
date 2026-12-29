import { afterEach, expect, it, vi } from 'vitest';
import { mountIslands, registerIslandAdapter, unmountIslands } from './island-lifecycle.ts';

type Registration = ReturnType<typeof registerIslandAdapter>;
const registrations: Registration[] = [];

afterEach(() => {
	for (const registration of registrations.splice(0)) registration.dispose();
	document.body.replaceChildren();
});

function register(selector: string, mount = vi.fn(async (_hosts: HTMLElement[]) => {})) {
	const unmount = vi.fn<(host: HTMLElement) => void>();
	registrations.push(registerIslandAdapter({ selector, mount, unmount }));
	return { mount, unmount };
}

it('mounts the eager and lazy Island Hosts of an inserted subtree in one batch per adapter', async () => {
	const eager = register('[data-eager]');
	const lazy = register('[data-lazy]');
	document.body.innerHTML =
		'<section><div data-eco-island data-eager></div><div data-eco-island data-lazy></div>' +
		'<aside><div data-eco-island data-eager></div><div data-eco-island data-lazy></div></aside></section>';

	await vi.waitFor(() => expect(eager.mount).toHaveBeenCalledOnce());
	expect(eager.mount.mock.calls[0]?.[0]).toEqual([...document.querySelectorAll('[data-eager]')]);
	expect(lazy.mount.mock.calls.map(([hosts]) => hosts)).toEqual([[...document.querySelectorAll('[data-lazy]')]]);
});

it.each(['react', 'solid'])('keeps a detached child of a %s island until its owner is removed', async (framework) => {
	const react = register('[data-react]');
	const solid = register('[data-solid]');
	const childFramework = framework === 'react' ? 'solid' : 'react';
	const childAdapter = childFramework === 'react' ? react : solid;
	const ownerAdapter = framework === 'react' ? react : solid;
	document.body.innerHTML = `<section data-eco-island data-${framework}><div data-eco-island data-${childFramework}></div></section>`;
	const owner = document.querySelector<HTMLElement>('section')!;
	const child = owner.firstElementChild as HTMLElement;
	await mountIslands(owner);

	child.remove();
	await Promise.resolve();
	expect(childAdapter.unmount).not.toHaveBeenCalled();
	owner.append(child);
	await Promise.resolve();
	expect(childAdapter.mount).toHaveBeenCalledOnce();

	child.remove();
	owner.remove();
	await vi.waitFor(() => expect(childAdapter.unmount).toHaveBeenCalledExactlyOnceWith(child));
	expect(ownerAdapter.unmount).toHaveBeenCalledExactlyOnceWith(owner);
});

it('disposes each outgoing top-level host during repeated DOM replacement', async () => {
	const { mount, unmount } = register('[data-eager]');
	document.body.innerHTML = '<div data-eager>first</div>';
	await mountIslands();
	const first = document.querySelector('[data-eager]');
	document.body.innerHTML = '<div data-eager>second</div>';

	await vi.waitFor(() => expect(mount).toHaveBeenCalledTimes(2));
	expect(unmount).toHaveBeenCalledExactlyOnceWith(first);
});

it('unmounts detached descendants explicitly and waits for a new explicit mount', async () => {
	const { mount, unmount } = register('[data-eager]');
	document.body.innerHTML = '<section data-eco-island data-eager><div data-eager></div></section>';
	const owner = document.querySelector<HTMLElement>('section')!;
	const child = owner.firstElementChild as HTMLElement;
	await mountIslands(owner);
	child.remove();

	unmountIslands(owner);

	expect(unmount.mock.calls.map(([host]) => host)).toEqual([child, owner]);
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(mount).toHaveBeenCalledOnce();
	await mountIslands(owner);
	expect(mount.mock.calls.map(([hosts]) => hosts)).toEqual([[owner, child], [owner]]);
});

it('leaves an explicitly unmounted host alone when its bootstrap runs again after a navigation', async () => {
	const mount = vi.fn(async (_hosts: HTMLElement[]) => {});
	const registration = registerIslandAdapter({ selector: '[data-eager]', mount, unmount: vi.fn() });
	registrations.push(registration);
	document.body.innerHTML = '<div data-eager></div>';
	const host = document.querySelector<HTMLElement>('[data-eager]')!;
	await registration.mount();
	unmountIslands(host);

	await registration.mount();
	expect(mount).toHaveBeenCalledOnce();
	await mountIslands(host);
	expect(mount).toHaveBeenCalledTimes(2);
});

it('invalidates an in-flight mount before a connected host is explicitly unmounted', async () => {
	const module = Promise.withResolvers<string>();
	const unmount = vi.fn();
	registrations.push(
		registerIslandAdapter({
			selector: '[data-eager]',
			mount: async ([host], isCurrent) => {
				const text = await module.promise;
				if (host && isCurrent(host)) host.textContent = text;
			},
			unmount,
		}),
	);
	const host = document.createElement('div');
	host.setAttribute('data-eager', '');
	host.textContent = 'server';
	document.body.append(host);

	const pending = mountIslands(host);
	unmountIslands(host);
	module.resolve('client');
	await pending;

	expect(host.textContent).toBe('server');
	await mountIslands(host);
	expect(host.textContent).toBe('client');
});

it('mounts only the host its adapter marked as failed again', async () => {
	const mount = vi.fn(
		async (
			hosts: HTMLElement[],
			_isCurrent: (host: HTMLElement) => boolean,
			markFailed: (host: HTMLElement) => void,
		) => {
			if (hosts.length === 2) markFailed(hosts[1]!);
		},
	);
	const registration = registerIslandAdapter({ selector: '[data-eager]', mount, unmount: vi.fn() });
	registrations.push(registration);
	document.body.innerHTML = '<div data-eager></div><div data-eager></div>';
	const [, failed] = document.querySelectorAll<HTMLElement>('[data-eager]');

	await registration.mount();
	await registration.mount();
	await registration.mount();

	expect(mount.mock.calls.map(([hosts]) => hosts)).toEqual([
		[...document.querySelectorAll('[data-eager]')],
		[failed],
	]);
});
