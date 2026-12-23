import { test } from '../../../e2e/app-fixture.ts';
import { defineNestedLayoutsTests } from './nested-layouts-tests';

test.describe('Nested Layouts of a built app under `ecopages start`', () => {
	defineNestedLayoutsTests(test);
});
