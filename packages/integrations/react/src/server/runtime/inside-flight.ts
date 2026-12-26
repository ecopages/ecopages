import { AsyncLocalStorage } from 'node:async_hooks';
import { Writable } from 'node:stream';

const flightRender = new AsyncLocalStorage<string>();
const htmlPartRender = new AsyncLocalStorage<string>();

/**
 * Runs `render` so that the parts inside it know they are part of a Flight render and add no boundary of their own.
 *
 * @param subject The server component or server function that renders, as errors name it.
 */
export const runInsideFlight = <T>(subject: string, render: () => T): T => flightRender.run(subject, render);

/**
 * A stream that passes what a Flight render writes on to `destination`, from outside that render.
 *
 * @remarks
 * A write wakes whoever reads `destination`, and the reader takes the context of the writer with it. The Page render
 * that waits for a part would go on as if inside its Flight render, and so would the children it renders after it.
 */
export function leaveFlight(destination: Writable): Writable {
	return new Writable({
		write: (chunk, _encoding, callback) => {
			flightRender.exit(() => destination.write(chunk));
			callback();
		},
		final: (callback) => {
			flightRender.exit(() => destination.end());
			callback();
		},
		destroy: (error, callback) => {
			flightRender.exit(() => destination.destroy(error ?? undefined));
			callback(error);
		},
	});
}

export const isInsideFlight = (): boolean => flightRender.getStore() !== undefined;

/** {@link runInsideFlight} for a server component that React renders to HTML, with no Flight output. */
export const runInsideHtmlPart = <T>(subject: string, render: () => T): T => htmlPartRender.run(subject, render);

/** The server component or server function that is rendering here, if any. */
export const getServerRenderSubject = (): string | undefined => flightRender.getStore() ?? htmlPartRender.getStore();
