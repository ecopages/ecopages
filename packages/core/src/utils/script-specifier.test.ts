import { describe, expect, test } from 'vitest';
import { isScriptPackageSpecifier } from './script-specifier.ts';

describe('isScriptPackageSpecifier', () => {
	test.for([
		['./x', false],
		['../x', false],
		['/abs', false],
		['C:/abs', false],
		['https://x', false],
		['x.script.ts', true],
		['@scope/pkg/sub', true],
		['pkg', true],
	] as const)('%s is a package specifier: %s', ([src, expected]) => {
		expect(isScriptPackageSpecifier(src)).toBe(expected);
	});
});
