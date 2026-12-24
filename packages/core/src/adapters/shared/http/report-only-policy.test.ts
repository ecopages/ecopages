import { describe, expect, it } from 'vitest';
import { announceReportOnlyPolicy } from './report-only-policy.ts';

const nonce = "script-src 'nonce-YWJj'";

function announce(headers: Record<string, string>): string | null {
	const response = new Response('<p>page</p>', {
		headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers },
	});
	return announceReportOnlyPolicy(response).headers.get('Server-Timing');
}

describe('announceReportOnlyPolicy', () => {
	it('names a document whose nonce policy only reports, also beside an enforced policy without a nonce', () => {
		expect(announce({ 'Content-Security-Policy-Report-Only': nonce })).toBe('eco-csp-report-only');
		expect(
			announce({ 'Content-Security-Policy-Report-Only': nonce, 'Content-Security-Policy': "default-src 'self'" }),
		).toBe('eco-csp-report-only');
	});

	it('keeps the entries the app wrote, the status and the body', async () => {
		const response = announceReportOnlyPolicy(
			new Response('<p>gone</p>', {
				status: 404,
				headers: {
					'Content-Type': 'text/html',
					'Content-Security-Policy-Report-Only': nonce,
					'Server-Timing': 'db;dur=5',
				},
			}),
		);

		expect(response.headers.get('Server-Timing')).toBe('db;dur=5, eco-csp-report-only');
		expect(response.status).toBe(404);
		expect(await response.text()).toBe('<p>gone</p>');
	});

	it('adds nothing when a nonce is enforced, when no policy has one, or to another file', () => {
		expect(announce({ 'Content-Security-Policy': nonce })).toBeNull();
		expect(announce({ 'Content-Security-Policy': nonce, 'Content-Security-Policy-Report-Only': nonce })).toBeNull();
		expect(announce({ 'Content-Security-Policy-Report-Only': "script-src 'self'" })).toBeNull();
		expect(announce({ 'Content-Security-Policy-Report-Only': nonce, 'Content-Type': 'text/css' })).toBeNull();
	});
});
