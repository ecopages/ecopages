import { describe, expect, it } from 'vitest';
import { readServedOrigin } from '../../packages/core/__fixtures__/served-origin.ts';

describe('readServedOrigin', () => {
	it('reads the origin from the colored line the server logs once it listens', () => {
		const output = [
			'\u001b[36m[ecopages:cli] Runtime: node \u001b[0m',
			'\u001b[32m[@ecopages/core] Node server running at http://localhost:39717 \u001b[0m',
		].join('\n');

		expect(readServedOrigin(output)).toBe('http://localhost:39717');
	});

	it('reads the origin a Bun process logs, without a trailing slash', () => {
		expect(readServedOrigin('[@ecopages/core] Bun server running at http://127.0.0.1:3210/\n')).toBe(
			'http://127.0.0.1:3210',
		);
	});

	it('returns undefined until the server has logged it', () => {
		expect(readServedOrigin('[ecopages:cli] Running: node app.ts --start\n')).toBeUndefined();
	});

	it('returns nothing while the line is still arriving, when the port could be cut short', () => {
		expect(readServedOrigin('[@ecopages/core] Node server running at http://localhost:397')).toBeUndefined();
	});
});
