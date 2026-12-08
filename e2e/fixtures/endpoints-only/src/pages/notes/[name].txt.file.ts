import { eco } from '@ecopages/core';

/**
 * @remarks
 * The production server answers from the file the build wrote and never imports this module: the e2e start command
 * sets `ECOPAGES_E2E_FORBID_GENERATED_FILES`, so an import there fails the request.
 */
function refuseImportAtStart(): void {
	if (process.env.ECOPAGES_E2E_FORBID_GENERATED_FILES === '1') {
		throw new Error('ecopages start imported a Generated File');
	}
}

refuseImportAtStart();

export default eco.file({
	paths: async () => [{ params: { name: 'listed' } }],
	content: ({ params }) => `note ${String(params.name)}`,
});
