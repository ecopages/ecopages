import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const moduleUrl = new URL('./stop-signals.ts', import.meta.url).href;

/** Windows ends a process on `kill()` without a signal it can handle. */
describe.skipIf(process.platform === 'win32')('stopOnSignals', () => {
	it('waits for every app when two copies of core stop in one process', () => {
		const script = `
			for (const [name, ms] of [['first', 0], ['second', 300]]) {
				const { stopOnSignals } = await import(${JSON.stringify(moduleUrl)} + '?copy=' + name);
				stopOnSignals(async () => {
					await new Promise((resolve) => setTimeout(resolve, ms));
					console.log(name + ' stopped');
				});
			}
			setInterval(() => {}, 1000);
			process.kill(process.pid, 'SIGTERM');
		`;

		const { status, stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
			encoding: 'utf8',
			timeout: 10_000,
		});

		expect(status, stderr).toBe(0);
		expect(stdout).toMatch(/first stopped[\s\S]*second stopped/u);
	});
});
