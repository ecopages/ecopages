import { type ComponentType, createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { dynamic } from '@ecopages/react/utils/dynamic';

describe('dynamic on the server', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('does not load a browser-only component while a server DOM defines window', () => {
		vi.stubGlobal('window', globalThis);
		const load = vi.fn(async () => ({ default: () => createElement('p', null, 'browser only') }));

		expect(renderToString(createElement(dynamic(load)))).toBe('');
		expect(load).not.toHaveBeenCalled();
	});

	it('takes the props of the component it loads', () => {
		const Chart = dynamic(async () => ({
			default: ({ points }: { points: number[] }) => createElement('p', null, points),
		}));

		expectTypeOf(Chart).toEqualTypeOf<ComponentType<{ points: number[] }>>();
	});
});
