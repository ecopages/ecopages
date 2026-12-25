import { test } from '../../../e2e/base-test.ts';
import { defineSolidTests } from './solid-tests';

test.describe('Solid Pages and islands', () => {
	defineSolidTests(test);
});
