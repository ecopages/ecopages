import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Test instrumentation, kept outside every module it observes: a module that loads twice must not be able to hide
 * it, so evaluations go to a log file of this process, and a class is identified by an id stored on itself.
 */
const evaluationLog = join(tmpdir(), `eco-module-identity-evaluations-${process.pid}.log`);

/** Records one evaluation of the module named `name`. */
export function recordEvaluation(name: string): void {
	appendFileSync(evaluationLog, `${name}\n`);
}

/** How often this process evaluated the module named `name`. */
export function countEvaluations(name: string): number {
	if (!existsSync(evaluationLog)) return 0;
	return readFileSync(evaluationLog, 'utf8')
		.split('\n')
		.filter((line) => line === name).length;
}

const CLASS_ID = '__ecopagesFixtureClassId';

/** An id minted for `value` the first time it is asked for, so two copies of a class report two ids. */
export function classId(value: object): string {
	const existing: unknown = Reflect.get(value, CLASS_ID);
	if (typeof existing === 'string') return existing;
	const id = randomUUID();
	Reflect.set(value, CLASS_ID, id);
	return id;
}
