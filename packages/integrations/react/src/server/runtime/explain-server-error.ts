import { explainBrowserCode } from './browser-code-message.ts';

const HOOK =
	/Cannot read properties of null \(reading '(use\w*)'\)|null is not an object \(evaluating '[^']*\.(use\w*)'\)/;
const EVENT_HANDLER = /^Event handlers cannot be passed to Client Component props\.\s*<?(\w*)[^]*?\b(on[A-Z]\w*)=/;

/**
 * Rewrites the two errors React's Flight renderer gives for browser code, which name neither the component nor the fix.
 *
 * @remarks
 * React reads the message after this ran, so the error the page shows in development has the new one. A hook of the
 * app's React finds no render around it, and the component is the first frame of the stack outside React.
 */
export function explainServerError(error: unknown, part: string | undefined): void {
	if (!(error instanceof Error)) return;
	const hook = HOOK.exec(error.message);
	const handler = EVENT_HANDLER.exec(error.message);
	if (hook) {
		error.message = explainBrowserCode(findCaller(error.stack) ?? part ?? 'A component', `${hook[1] ?? hook[2]}()`);
	} else if (handler) {
		const element = handler[1] ? ` on <${handler[1]}>` : '';
		error.message = explainBrowserCode(part ? `A component in ${part}` : 'A component', `${handler[2]}${element}`);
	}
}

function findCaller(stack: string | undefined): string | undefined {
	for (const line of stack?.split('\n') ?? []) {
		const frame = /^\s*at (?:async )?([\w$.]+) \(/.exec(line) ?? /^([\w$.]+)@/.exec(line);
		if (frame && !/node_modules[\\/].*\breact\b/.test(line)) return frame[1];
	}
	return undefined;
}
