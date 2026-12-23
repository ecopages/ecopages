/** The ready line up to the space or line break after the origin, since output arrives in chunks that can split a port. */
const READY_LINE = /\b(?:Bun|Node) server running at (https?:\/\/\S+)\s/u;
const ANSI_ESCAPE = /\u001b\[[0-9;]*m/gu;

/**
 * The origin an Ecopages server logged that it serves, read from its output, or `undefined` before it logged it.
 *
 * @remarks
 * A test requests this origin rather than a host of its own: the server listens on the address its hostname
 * resolves to, which for `localhost` can be `::1` alone, and answers only the host of its `baseUrl`, so a request to
 * another spelling of the same machine, such as `127.0.0.1`, is refused or answered with HTTP 400.
 */
export function readServedOrigin(output: string): string | undefined {
	return READY_LINE.exec(output.replace(ANSI_ESCAPE, ''))?.[1]?.replace(/\/$/u, '');
}
