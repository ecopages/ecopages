import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILD_ERROR_OVERLAY_ID } from './build-error-overlay.ts';
import { reportBuildError, resetBuildErrors } from './build-error-presentation.ts';
import { type BuildErrorSnapshot, subscribeToBuildErrors } from './build-error-registry.ts';

const overlay = () => document.getElementById(BUILD_ERROR_OVERLAY_ID);

afterEach(() => {
	resetBuildErrors();
});

describe('subscribeToBuildErrors', () => {
	it('shows the fallback overlay when no listener claims the messages', () => {
		const unsubscribe = subscribeToBuildErrors(() => undefined);
		try {
			reportBuildError('syntax error in widget.ts');

			expect(overlay()?.textContent).toContain('syntax error in widget.ts');
		} finally {
			unsubscribe();
		}
	});

	it('shows no overlay for messages a listener claims, and gives every listener the same list', () => {
		const seen: Array<readonly string[]> = [];
		const unsubscribeObserver = subscribeToBuildErrors((snapshot) => seen.push(snapshot.messages));
		const unsubscribeClaimer = subscribeToBuildErrors((snapshot) => snapshot.claim());
		try {
			reportBuildError('first failure');
			reportBuildError('second failure');

			expect(overlay()).toBeNull();
			expect(seen).toEqual([['first failure'], ['first failure', 'second failure']]);
		} finally {
			unsubscribeObserver();
			unsubscribeClaimer();
		}
	});

	it('hands the pending messages to a late listener at once and takes the overlay down when it claims', () => {
		reportBuildError('pending failure');
		expect(overlay()?.textContent).toContain('pending failure');
		const received: BuildErrorSnapshot[] = [];

		const unsubscribe = subscribeToBuildErrors((snapshot) => {
			received.push(snapshot);
			snapshot.claim();
		});
		try {
			expect(received.map((snapshot) => snapshot.messages)).toEqual([['pending failure']]);
			expect(overlay()).toBeNull();
		} finally {
			unsubscribe();
		}
	});

	it('keeps notifying the other listeners, and shows the overlay, when a listener throws', () => {
		const failure = new Error('listener failed');
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const seen: Array<readonly string[]> = [];
		const unsubscribeThrower = subscribeToBuildErrors((snapshot) => {
			snapshot.claim();
			throw failure;
		});
		const unsubscribeObserver = subscribeToBuildErrors((snapshot) => seen.push(snapshot.messages));
		try {
			expect(() => reportBuildError('failure after a throwing listener')).not.toThrow();

			expect(seen).toEqual([['failure after a throwing listener']]);
			expect(overlay()?.textContent).toContain('failure after a throwing listener');
			expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('build error listener'), failure);
			expect(() => resetBuildErrors()).not.toThrow();
		} finally {
			unsubscribeThrower();
			unsubscribeObserver();
			consoleError.mockRestore();
		}
	});

	it('does not call a late listener when nothing is pending', () => {
		const received: Array<readonly string[]> = [];

		const unsubscribe = subscribeToBuildErrors((snapshot) => received.push(snapshot.messages));
		unsubscribe();

		expect(received).toEqual([]);
	});

	it('tells listeners the messages cleared and removes the overlay on reset', () => {
		reportBuildError('failure');
		const received: Array<readonly string[]> = [];
		const unsubscribe = subscribeToBuildErrors((snapshot) => received.push(snapshot.messages));
		try {
			resetBuildErrors();

			expect(received).toEqual([['failure'], []]);
			expect(overlay()).toBeNull();
		} finally {
			unsubscribe();
		}
	});

	it('stops calling a listener after it unsubscribes', () => {
		const received: Array<readonly string[]> = [];
		subscribeToBuildErrors((snapshot) => received.push(snapshot.messages))();

		reportBuildError('failure');

		expect(received).toEqual([]);
		expect(overlay()?.textContent).toContain('failure');
	});
});
