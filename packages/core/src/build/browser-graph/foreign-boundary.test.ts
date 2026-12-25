import { describe, expect, it } from 'vitest';
import { readModuleVariant, withModuleVariant } from '../module-variant.ts';
import { foreignBoundaryVariant, foreignStubScheme } from './foreign-boundary.ts';

describe('the names of a foreign boundary', () => {
	const integrations = ['@foo/bar-baz', '@foo-bar/baz', 'foo_bar-baz', 'foo-bar-baz', 'foo_2f_bar', 'foo/bar'];

	it('differ for every Integration', () => {
		expect(new Set(integrations.map(foreignBoundaryVariant)).size).toBe(integrations.length);
		expect(new Set(integrations.map(foreignStubScheme)).size).toBe(integrations.length);
	});

	it.each(integrations)('keep the variant of %s whole in a module id', (integration) => {
		const variant = foreignBoundaryVariant(integration);

		expect(readModuleVariant(withModuleVariant('/app/cards.ts', variant))).toBe(variant);
	});

	it('stay readable for a plain name', () => {
		expect(foreignBoundaryVariant('react')).toBe('react-boundary');
		expect(foreignStubScheme('react')).toBe('ecopages-react-foreign-stub:');
	});
});
