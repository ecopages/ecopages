import { describe, expect, it, vi } from 'vitest';
import { StaleDocumentError } from '../../../hmr/dev-client-runtime.ts';
import { DEV_RECOVERY_SCRIPT_URL, DEV_STALE_DOCUMENT_META } from '../../../hmr/dev-recovery-script.ts';
import { createStaleDocumentResponse } from './hmr-html-response.ts';

describe('createStaleDocumentResponse', () => {
	it('is an uncached error document that names the cause, loads the recovery script and no Browser Runtime', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const response = createStaleDocumentResponse(
			new StaleDocumentError('A rebuild finished before it was stamped.'),
		);
		const html = await response.text();
		vi.unstubAllEnvs();

		expect(response.status).toBe(500);
		expect(response.headers.get('Cache-Control')).toContain('no-store');
		expect(response.headers.get('Content-Type')).toContain('text/html');
		expect(html).toContain('A rebuild finished before it was stamped.');
		expect(html).toContain(
			`<head><meta name="${DEV_STALE_DOCUMENT_META}" content=""><script src="${DEV_RECOVERY_SCRIPT_URL}"></script>`,
		);
		expect(html).not.toContain('type="module"');
		expect(html).not.toContain('eco-browser-build');
	});
});
