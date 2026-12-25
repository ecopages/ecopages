import { expect, it, vi } from 'vitest';
import { getHmrHandlers } from '../../../../core/src/hmr/client/hmr-handler-registry.ts';
import { createHotModule } from './refresh.ts';

/** A module URL that can be imported, with a path of its own. */
const moduleUrl = (name: string) => `data:text/javascript,export const name = '${name}'`;

it('passes the new version to what the module accepted last, and keeps its data', async () => {
	const url = moduleUrl('kept');
	const [first, second] = [vi.fn(), vi.fn()];
	const running = createHotModule(url);
	running.data.state = 1;
	running.accept(first);
	createHotModule(url).accept(second);

	const [handler, ...others] = getHmrHandlers(url);

	expect(others).toEqual([]);
	await expect(handler!(url)).resolves.toBe(true);
	expect(first).not.toHaveBeenCalled();
	expect(second).toHaveBeenCalledWith(expect.objectContaining({ name: 'kept' }));
	expect(createHotModule(url).data).toEqual({ state: 1 });
});

it('declines an update Solid refuses, and takes the next one', async () => {
	const url = moduleUrl('refused');
	const hot = createHotModule(url);
	const [handler] = getHmrHandlers(url);

	hot.accept(() => hot.invalidate());
	await expect(handler!(url)).resolves.toBe(false);
	hot.accept(() => undefined);
	await expect(handler!(url)).resolves.toBe(true);
});
