import path from 'node:path';
import type { Reporter, TestModule } from 'vitest/node';

const seconds = (milliseconds: number) => (milliseconds / 1000).toFixed(2).padStart(8);

/** Prints how long each test file took to import and to run its tests, the slowest first. */
export default class FileDurationsReporter implements Reporter {
	onTestRunEnd(testModules: ReadonlyArray<TestModule>): void {
		const rows = testModules
			.map((testModule) => {
				const { collectDuration, duration } = testModule.diagnostic();
				const file = path.relative(process.cwd(), testModule.moduleId);
				return { collectDuration, duration, name: `${testModule.project.name}  ${file}` };
			})
			.sort((a, b) => b.collectDuration + b.duration - (a.collectDuration + a.duration));
		const lines = rows.map((row) => `${seconds(row.collectDuration)}  ${seconds(row.duration)}  ${row.name}`);

		console.log(['::group::Vitest seconds per file (import, tests)', ...lines, '::endgroup::'].join('\n'));
	}
}
