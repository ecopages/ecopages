import { describe, expect, it, vi } from 'vitest';
import { StaleDocumentError } from '../../../hmr/dev-client-runtime.ts';
import {
	createDevRecoveryScript,
	DEV_RECOVERY_SCRIPT_URL,
	DEV_STALE_DOCUMENT_META,
} from '../../../hmr/dev-recovery-script.ts';
import { createStaleDocumentResponse } from './hmr-html-response.ts';

describe('createStaleDocumentResponse', () => {
	it('is an uncached error document that names the cause, carries the recovery script and no Browser Runtime', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const response = createStaleDocumentResponse(
			new StaleDocumentError('A rebuild finished before it was stamped.'),
			{ recover: true, hasConfiguredPolicy: false },
		);
		const html = await response.text();
		vi.unstubAllEnvs();

		expect(response.status).toBe(500);
		expect(response.headers.get('Cache-Control')).toContain('no-store');
		expect(response.headers.get('Content-Type')).toContain('text/html');
		expect(html).toContain('A rebuild finished before it was stamped.');
		expect(html).toContain(
			`<head><meta name="${DEV_STALE_DOCUMENT_META}" content=""><script data-eco-script-id="eco-dev-recovery">${createDevRecoveryScript()}</script>`,
		);
		expect(html).not.toContain('type="module"');
		expect(html).not.toContain('<meta name="eco-browser-build"');
	});

	it('loads the recovery script from the server under a policy the app configures', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const response = createStaleDocumentResponse(
			new StaleDocumentError('A rebuild finished before it was stamped.'),
			{ recover: true, hasConfiguredPolicy: true },
		);
		const html = await response.text();
		vi.unstubAllEnvs();

		expect(html).toContain(
			`<script src="${DEV_RECOVERY_SCRIPT_URL}" data-eco-script-id="eco-dev-recovery"></script>`,
		);
	});

	it('is the same document without the recovery script or its marker when the request is not safe to repeat', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const response = createStaleDocumentResponse(
			new StaleDocumentError('A rebuild finished before it was stamped.'),
			{ recover: false, hasConfiguredPolicy: false },
		);
		const html = await response.text();
		vi.unstubAllEnvs();

		expect(response.status).toBe(500);
		expect(response.headers.get('Cache-Control')).toContain('no-store');
		expect(html).toContain('A rebuild finished before it was stamped.');
		expect(html).toContain('Reload the page to continue.');
		expect(html).not.toContain(DEV_STALE_DOCUMENT_META);
		expect(html).not.toContain('eco-dev-recovery');
	});
});
