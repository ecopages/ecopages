import { test } from '../../../e2e/app-fixture.ts';
import { defineSolidTests } from './solid-tests';

test.describe('Solid Pages and islands', () => {
	defineSolidTests(test);
});
