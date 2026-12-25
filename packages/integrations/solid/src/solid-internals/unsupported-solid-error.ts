import { createRequire } from 'node:module';
import { SUPPORTED_SOLID_VERSIONS } from '../solid.constants.ts';

function readSolidVersion(): string {
	try {
		return (createRequire(import.meta.url)('solid-js/package.json') as { version: string }).version;
	} catch {
		return '(unknown version)';
	}
}

/** Solid's output does not have the form this package reads. */
export class UnsupportedSolidError extends Error {
	constructor(problem: string) {
		super(
			`[ecopages] Solid ${readSolidVersion()} ${problem}. This version of @ecopages/solid supports solid-js and @solidjs/web ${SUPPORTED_SOLID_VERSIONS}.`,
		);
		this.name = 'UnsupportedSolidError';
	}
}
