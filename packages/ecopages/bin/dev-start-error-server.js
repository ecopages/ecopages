import { createServer } from 'node:http';
import { stripVTControlCharacters } from 'node:util';

/** Response header that marks the supervisor's error page, so the page can tell its own answer from the app's. */
export const DEV_START_ERROR_HEADER = 'x-ecopages-dev-start-error';

/** How often the error page asks whether the dev server answers again, in milliseconds. */
const RELOAD_POLL_MS = 500;

function escapeHtml(text) {
	return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/**
 * The page the supervisor serves while no dev server runs.
 *
 * @remarks
 * The page has no HMR socket, so it requests its own URL until the answer no longer carries
 * {@link DEV_START_ERROR_HEADER}, then reloads. A failed request means neither server listens yet, between the
 * close of this one and the start of the child, and the page asks again.
 */
function renderDevStartErrorDocument({ exitCode, output }) {
	const text = stripVTControlCharacters(output).trim();
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Ecopages dev server failed to start</title>
<style>
body { font-family: system-ui, sans-serif; margin: 2rem; color: #1f2328; }
pre { background: #f6f8fa; padding: 1rem; overflow: auto; white-space: pre-wrap; }
</style>
</head>
<body>
<h1>The dev server failed to start</h1>
<p>It exited with code ${exitCode}. Fix the error and save: the dev server starts again and this page reloads.</p>
${text ? `<pre>${escapeHtml(text)}</pre>` : '<p>It wrote nothing to stderr. See the terminal.</p>'}
<script type="module">
const askLater = () => setTimeout(poll, ${RELOAD_POLL_MS});
function poll() {
	fetch(location.href, { cache: 'no-store' }).then(
		(response) => (response.headers.has('${DEV_START_ERROR_HEADER}') ? askLater() : location.reload()),
		askLater,
	);
}
askLater();
</script>
</body>
</html>
`;
}

/**
 * Serves the error page of a dev server that failed to start, on the address that dev server binds.
 *
 * @remarks
 * Every request gets the page with status 503, the exit code, and the child's stderr as `readOutput` returns it at
 * the time of the request, so output that arrives after the child exited still shows. `close` ends open
 * connections too, so the port is free once it resolves and the next child binds it rather than a fallback port.
 * @param {{ hostname: string, port: number, exitCode: number, readOutput: () => string }} failure
 * @returns {Promise<{ origin: string, close: () => Promise<void> }>} Rejects when the address cannot be bound.
 */
export async function serveDevStartError({ hostname, port, exitCode, readOutput }) {
	const server = createServer((_request, response) => {
		response.writeHead(503, {
			'content-type': 'text/html; charset=utf-8',
			'cache-control': 'no-store',
			connection: 'close',
			[DEV_START_ERROR_HEADER]: '1',
		});
		response.end(renderDevStartErrorDocument({ exitCode, output: readOutput() }));
	});

	await new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(port, hostname, () => {
			server.off('error', reject);
			resolve();
		});
	});

	const host = hostname.includes(':') ? `[${hostname}]` : hostname;
	return {
		origin: `http://${host}:${server.address().port}`,
		close: () =>
			new Promise((resolve, reject) => {
				server.close((error) => (error ? reject(error) : resolve()));
				server.closeAllConnections();
			}),
	};
}
