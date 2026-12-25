import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { assertMatchingReact } from './flight-module.ts';

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function installed(versions: Record<string, string>): string {
	const root = mkdtempSync(path.join(os.tmpdir(), 'matching-react-'));
	roots.push(root);
	for (const [name, version] of Object.entries(versions)) {
		const folder = path.join(root, 'node_modules', name);
		mkdirSync(folder, { recursive: true });
		writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name, version }));
	}
	return path.join(root, 'package.json');
}

describe('assertMatchingReact', () => {
	it('accepts the same version of both', () => {
		expect(() =>
			assertMatchingReact(installed({ react: '19.3.1', 'react-server-dom-parcel': '19.3.1' })),
		).not.toThrow();
	});

	it.each([
		[
			'another version',
			{ react: '19.3.1', 'react-server-dom-parcel': '19.3.0' },
			/react 19\.3\.1 and react-server-dom-parcel 19\.3\.0\. Install react-server-dom-parcel@19\.3\.1\./,
		],
		[
			'a missing package',
			{ react: '19.3.1' },
			/react-server-dom-parcel \(not installed\)\. Install react-server-dom-parcel@19\.3\.1\./,
		],
	])('names both versions and the install for %s', (_name, versions, message) => {
		expect(() => assertMatchingReact(installed(versions))).toThrow(message);
	});
});
