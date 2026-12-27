import * as React from 'react';
import { explainBrowserCode } from './browser-code-message.ts';

/** What calling one of React's own functions gives that its build for server components has not. */
const MISSING_FUNCTION = /\b(use[A-Z]\w*|createContext)\)? is not a function/;
const EVENT_HANDLER = /^Event handlers cannot be passed to Client Component props\.\s*<?(\w*)[^]*?\b(on[A-Z]\w*)=/;

/**
 * Rewrites the two errors React's Flight renderer gives for browser code, which name neither the component nor the fix.
 *
 * @remarks
 * React reads the message after this ran, so the error the page shows in development has the new one. The component is
 * the first frame of the stack outside React.
 */
export function explainServerError(error: unknown, part: string | undefined): void {
	if (!(error instanceof Error)) return;
	const missing = MISSING_FUNCTION.exec(error.message)?.[1];
	const handler = EVENT_HANDLER.exec(error.message);
	if (missing && missing in React) {
		error.message = explainBrowserCode(findCaller(error.stack) ?? part ?? 'A component', `${missing}()`);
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
