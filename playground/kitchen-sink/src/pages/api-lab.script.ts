export {};

const commandSelector = '[data-api-command="true"]';

type Command = {
	body: string | null;
	description: string;
	headers: Record<string, string>;
	label: string;
	method: string;
	path: string;
};

function parseCommand(button: HTMLButtonElement): Command {
	return {
		body: button.dataset.body || null,
		description: button.dataset.description || '',
		headers: JSON.parse(button.dataset.headers || '{}') as Record<string, string>,
		label: button.dataset.label || '',
		method: button.dataset.method || 'GET',
		path: button.dataset.path || '/',
	};
}

/** The command line that sends the same request to the server of the current page. */
function toCurl({ body, headers, method, path }: Command): string {
	return [
		`curl${method === 'GET' ? '' : ` -X ${method}`} ${window.location.origin}${path}`,
		...Object.entries(headers).map(([name, value]) => `-H '${name}: ${value}'`),
		...(body ? [`-d '${body}'`] : []),
	].join(' ');
}

function formatBody(rawBody: string): string {
	try {
		return JSON.stringify(JSON.parse(rawBody), null, 2);
	} catch {
		return rawBody || '[empty response]';
	}
}

/**
 * Binds the API lab of the current document and unbinds it on `eco:before-swap`, so the evaluation that follows a
 * navigation binds the new document without a registry that outlives the module.
 */
function mountApiLab(): void {
	const viewer = document.querySelector<HTMLElement>('[data-api-response-viewer]');
	const commandButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(commandSelector));

	if (!viewer || commandButtons.length === 0) {
		return;
	}

	const setText = (field: string, text: string) => {
		const element = viewer.querySelector(`[data-response-${field}]`);
		if (element) element.textContent = text;
	};

	const abortController = new AbortController();
	document.addEventListener(
		'eco:before-swap',
		() => {
			viewer.setAttribute('data-api-lab-runtime', 'cleaned');
			abortController.abort();
		},
		{ once: true, signal: abortController.signal },
	);

	function select(button: HTMLButtonElement): Command {
		for (const candidate of commandButtons) {
			candidate.setAttribute('aria-pressed', String(candidate === button));
		}

		const command = parseCommand(button);
		setText('label', command.label);
		setText('description', command.description);
		setText('request', toCurl(command));
		return command;
	}

	function showResult(command: Command, status: string, time: string, body: string, headers: string) {
		setText('status', status);
		setText('time', time);
		setText('body', body);
		setText('headers', headers);
		setText('announcement', `${command.label}: ${status}`);
	}

	async function runCommand(button: HTMLButtonElement) {
		const command = select(button);
		setText('status', 'Loading...');
		setText('time', '... ms');
		setText('body', 'Sending request...');
		setText('headers', 'No response yet.');

		const startedAt = performance.now();
		const elapsed = () => `${Math.round(performance.now() - startedAt)} ms`;

		try {
			const response = await fetch(command.path, {
				body: command.body,
				headers: command.headers,
				method: command.method,
			});
			const time = elapsed();

			showResult(
				command,
				`${response.status} ${response.statusText}`,
				time,
				formatBody(await response.text()),
				JSON.stringify(Object.fromEntries(response.headers.entries()), null, 2),
			);
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Unknown request failure';
			showResult(command, 'Request failed', elapsed(), message, 'No response.');
		}
	}

	document.addEventListener(
		'click',
		(event) => {
			const target = event.target;
			const button = target instanceof Element ? target.closest<HTMLButtonElement>(commandSelector) : null;
			if (button) void runCommand(button);
		},
		{ signal: abortController.signal },
	);

	select(commandButtons.find((button) => button.getAttribute('aria-pressed') === 'true') ?? commandButtons[0]);
	setText('status', 'Ready');
	setText('time', '0 ms');
	setText('body', 'Select a request to send it.');
	setText('headers', 'No response yet.');
	viewer.setAttribute('data-api-lab-runtime', 'mounted');
}

mountApiLab();
