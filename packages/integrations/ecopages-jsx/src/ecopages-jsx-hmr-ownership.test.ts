import { beforeEach, describe, expect, it, vi } from 'vitest';
import { path } from '@ecopages/file-system/path';
import type { EcoComponent, EcoComponentConfig } from '@ecopages/core';
import { SourceKeys } from '@ecopages/core/serve';

type OwnershipModule = typeof import('./ecopages-jsx-hmr-ownership.ts');

let getEjsxHmrOwnership: OwnershipModule['getEjsxHmrOwnership'];
let recordEjsxHmrOwnership: OwnershipModule['recordEjsxHmrOwnership'];
let withEjsxHmrOwnershipScope: OwnershipModule['withEjsxHmrOwnershipScope'];

const PAGE_FILE = path.resolve('/test/project/src/pages/docs/[...slug]/index.tsx');
const MDX_FILE = path.resolve('/test/project/src/content/docs/intro.mdx');

function makeComponent(file: string): EcoComponent {
	const fn = (() => undefined) as unknown as EcoComponent;
	(fn as { config?: EcoComponentConfig }).config = {
		identity: {
			id: `id-${file}`,
			file,
			integration: 'ecopages-jsx',
		},
	};
	return fn;
}

describe('withEjsxHmrOwnershipScope', () => {
	beforeEach(async () => {
		vi.resetModules();
		({ getEjsxHmrOwnership, recordEjsxHmrOwnership, withEjsxHmrOwnershipScope } =
			await import('./ecopages-jsx-hmr-ownership.ts'));
	});

	it('starts with an empty ownership set', () => {
		const state = getEjsxHmrOwnership();
		expect(state.fileOwners.size).toBe(0);
		expect(state.hash).toBe('');
	});

	it('publishes the merged ownership once the outermost scope completes', async () => {
		await withEjsxHmrOwnershipScope(async () => {
			recordEjsxHmrOwnership([makeComponent(PAGE_FILE)], new SourceKeys('/'));
			await withEjsxHmrOwnershipScope(async () => {
				recordEjsxHmrOwnership([makeComponent(MDX_FILE)], new SourceKeys('/'));
			});
			expect(getEjsxHmrOwnership().fileOwners.size).toBe(0);
		});

		expect([...getEjsxHmrOwnership().fileOwners].sort()).toEqual([MDX_FILE, PAGE_FILE].sort());
	});

	it('rejects recording outside a render scope', () => {
		expect(() => recordEjsxHmrOwnership([makeComponent(PAGE_FILE)], new SourceKeys('/'))).toThrow(
			/inside an active render scope/,
		);
	});
});
