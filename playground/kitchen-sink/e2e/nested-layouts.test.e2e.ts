import { test } from '../../../e2e/base-test.ts';
import { defineNestedLayoutsTests } from './nested-layouts-tests';

test.describe('Nested Layouts under `ecopages dev` @content', () => {
	defineNestedLayoutsTests(test);
});
