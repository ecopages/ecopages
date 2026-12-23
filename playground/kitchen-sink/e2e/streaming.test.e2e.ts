import { test } from '../../../e2e/base-test.ts';
import { defineStreamingTests } from './streaming-tests';

test.describe('Streaming demo pages under `ecopages dev` @content', () => {
	defineStreamingTests(test, { streams: false });
});
