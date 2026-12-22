import { test } from '@playwright/test';
import { defineStreamingTests } from './streaming-tests';

test.describe('Streaming demo pages under `ecopages dev` @content', () => {
	defineStreamingTests(test, { streams: false });
});
