import { clearBuildError, showBuildError } from './build-error-overlay.ts';
import { clearRecordedBuildErrors, recordBuildError } from './build-error-registry.ts';

/**
 * Shows `message` in the Dev Toolbar or, when no listener of `subscribeToBuildErrors` claims it, in the build error
 * overlay, until the next HMR message that is not an error.
 */
export function reportBuildError(message: string): void {
	if (!recordBuildError(message)) {
		showBuildError(message);
	}
}

export function resetBuildErrors(): void {
	clearBuildError();
	clearRecordedBuildErrors();
}
