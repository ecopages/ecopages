import { describe, expect, test } from 'vitest';
import { createFixtureAppConfig } from '../../__fixtures__/app/test-app-config.ts';
import { ServerUtils } from './server-utils.module.ts';

await createFixtureAppConfig();

describe('ServerUtils', () => {
	test.each([
		['/my-file.controller.js', 'text/javascript'],
		['/my-file.css', 'text/css'],
		['/my-file.html', 'text/html'],
		['/my-file.json', 'application/json'],
		['/my-file.png', 'image/png'],
		['/my-file.jpg', 'image/jpeg'],
		['/my-file.jpeg', 'image/jpeg'],
		['/my-file.svg', 'image/svg+xml'],
		['/my-file.gif', 'image/gif'],
		['/my-file.ico', 'image/x-icon'],
		['/my-file', 'text/plain'],
		['/my-file.md', 'text/markdown'],
		['/FILE.JSON', 'application/json'],
		['/v1.2/my-file', 'text/plain'],
	])('getContentType(%p) should return %p', (filePath, expected) => {
		expect(ServerUtils.getContentType(filePath)).toBe(expected);
	});

	test.each([
		['/file.css', true],
		['/file.js', true],
		['/file.html', true],
		['/file.txt', true],
		['/file.md', true],
		['/file.png', true],
		['/page', false],
		['/page.', false],
		['/page.xyz', false],
		['/page.dd', false],
	])('hasKnownStaticExtension(%p) should return %p', (filePath, expected) => {
		expect(ServerUtils.hasKnownStaticExtension(filePath)).toBe(expected);
	});
});
