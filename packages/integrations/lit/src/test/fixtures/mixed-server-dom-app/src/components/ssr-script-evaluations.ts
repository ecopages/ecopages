/**
 * Logs which probe scripts ran on the server to a file of this thread, which every copy of this module appends to, so
 * a script that a second module graph evaluates cannot hide.
 *
 * @remarks
 * The probe scripts are also bundled for the browser, which rejects Node builtins, so `node:fs` comes from
 * `process.getBuiltinModule` rather than an import; the browser, which has no `process`, records nothing.
 *
 * The log lives in `ECOPAGES_EVALUATION_LOG_DIR`, which the test points at its temporary directory, so no log
 * outlives its test; without it nothing is recorded. The file is named by the process, the thread and the thread's
 * `performance.timeOrigin`, so a later process that the system gives a reused id, as Windows does within seconds,
 * never reads an earlier process's log.
 */
function evaluationLog(): { fs: typeof import('node:fs'); file: string } | undefined {
	if (typeof process === 'undefined') return undefined;
	const dir = process.env.ECOPAGES_EVALUATION_LOG_DIR;
	if (!dir) return undefined;
	const { threadId } = process.getBuiltinModule('node:worker_threads');
	return {
		fs: process.getBuiltinModule('node:fs'),
		file: `${dir}/.eco-mixed-server-dom-ssr-scripts-${process.pid}-${threadId}-${performance.timeOrigin}.log`,
	};
}

/** Records that the probe script `script` ran on the server. */
export function recordSsrScriptEvaluation(script: string): void {
	const log = evaluationLog();
	log?.fs.appendFileSync(log.file, `${script}\n`);
}

/** How often this thread ran the probe script `script`. */
export function countSsrScriptEvaluations(script: string): number {
	const log = evaluationLog();
	if (!log?.fs.existsSync(log.file)) return 0;
	return log.fs
		.readFileSync(log.file, 'utf8')
		.split('\n')
		.filter((line) => line === script).length;
}

export function clearSsrScriptEvaluations(): void {
	const log = evaluationLog();
	log?.fs.rmSync(log.file, { force: true });
}
