import RefreshRuntime from 'react-refresh/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getHmrHandlers } from '../../../../../core/src/hmr/client/hmr-handler-registry.ts';
import { acceptModule } from './refresh-runtime.ts';

/** A module URL the browser can import, holding `source`; the fragment keeps each URL apart. */
function moduleUrl(source: string, version: number): string {
	return `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}#v${version}`;
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('acceptModule', () => {
	it('refreshes a module whose running and new versions export only components', async () => {
		const performReactRefresh = vi.spyOn(RefreshRuntime, 'performReactRefresh').mockReturnValue(null);
		const running = moduleUrl('export function Clicker() { return null; }', 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(handler!(moduleUrl('export function Clicker() { return 1; }', 2))).resolves.toBe(true);
		expect(performReactRefresh).toHaveBeenCalledOnce();
	});

	it('declines a module that also exports something other than a component', async () => {
		const performReactRefresh = vi.spyOn(RefreshRuntime, 'performReactRefresh').mockReturnValue(null);
		const running = moduleUrl("export const LABEL = 'Presses'; export function Labeled() { return null; }", 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(
			handler!(moduleUrl("export const LABEL = 'Pushes'; export function Labeled() { return null; }", 2)),
		).resolves.toBe(false);
		expect(performReactRefresh).not.toHaveBeenCalled();
	});

	it('declines a module that stops exporting only components', async () => {
		const running = moduleUrl('export function Card() { return null; }', 1);
		acceptModule(running);
		const [handler] = getHmrHandlers(running);

		await expect(handler!(moduleUrl('export const useCard = () => null;', 2))).resolves.toBe(false);
	});

	it('registers one handler for every version of a module', () => {
		const first = moduleUrl('export function Badge() { return null; }', 1);
		acceptModule(first);
		acceptModule(moduleUrl('export function Badge() { return null; }', 1));

		expect(getHmrHandlers(first)).toHaveLength(1);
	});
});
