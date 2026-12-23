import { test } from '@playwright/test';
import { defineNestedLayoutsTests } from './nested-layouts-tests';

test.describe('Nested Layouts under `ecopages dev` @content', () => {
	defineNestedLayoutsTests(test);
});
