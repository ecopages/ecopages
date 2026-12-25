/**
 * Measures what a warm server keeps per call, one kind of call at a time, calls that are left or cut off included.
 *
 * Start the server with `DEMO_BENCH=1 NODE_OPTIONS=--expose-gc`, then `node bench/memory.mjs <origin> [scale] [kind]`, where
 * `kind` is a part of a name below.
 */
import http from 'node:http';
import { readFileSync } from 'node:fs';

const [origin, scale = '1', only = ''] = process.argv.slice(2);
const agent = new http.Agent({ keepAlive: true, maxSockets: 200 });
const list = JSON.parse(readFileSync(new URL('../dist/server/server-functions.json', import.meta.url), 'utf8'));
const idOf = (name) => list.functions.find((entry) => entry.name === name).id;

function send({ path, body, leave }) {
	return new Promise((resolve, reject) => {
		const headers = { 'Sec-Fetch-Site': 'same-origin', ...(body ? { 'Content-Type': 'application/json' } : {}) };
		const request = http.request(
			origin + path,
			{ agent, method: path.startsWith('/_eco') ? 'POST' : 'GET', headers },
			(response) => {
				let text = '';
				response.on('data', (chunk) => {
					text += chunk;
					if (!leave) return;
					request.destroy();
					resolve({ status: response.statusCode, text });
				});
				response.on('error', () => resolve({ status: response.statusCode, text }));
				response.on('end', () => resolve({ status: response.statusCode, text }));
			},
		);
		request.on('error', (error) => (leave ? resolve({}) : reject(error)));
		request.end(body && JSON.stringify(body));
	});
}

const slow = `/_eco/server/${idOf('SlowReport')}`;
const kinds = [
	{ name: 'plain React page', path: '/compare/react/', count: 1000, parallel: 4, expect: 200 },
	{ name: 'plain page with a control', path: '/compare/react-control/', count: 1000, parallel: 4, expect: 200 },
	{ name: 'page with HTML-only part', path: '/compare/part/', count: 1000, parallel: 4, expect: 200 },
	{ name: 'page with a client component', path: '/compare/flight/', count: 1000, parallel: 4, expect: 200 },
	{ name: 'page left in mid stream', path: '/slow/', leave: true, count: 400, parallel: 50, expect: 200 },
	{ name: 'refresh that ends', path: slow, body: { ms: 20 }, count: 1000, parallel: 20, expect: 200 },
	{
		name: 'refresh left in mid stream',
		path: slow,
		body: { ms: 1500 },
		leave: true,
		count: 400,
		parallel: 50,
		expect: 200,
	},
	{
		name: 'refresh past its limit',
		path: slow,
		body: { ms: 4000 },
		count: 400,
		parallel: 200,
		expect: 200,
		contains: /:E\{/,
	},
	{
		name: 'function past its limit',
		path: `/_eco/server/${idOf('neverAnswers')}`,
		count: 400,
		parallel: 200,
		expect: 504,
	},
];

async function repeat(kind) {
	let left = Math.round(kind.count * Number(scale));
	await Promise.all(
		Array.from({ length: kind.parallel }, async () => {
			while (left-- > 0) {
				const { status, text } = await send(kind);
				if (status !== kind.expect) throw new Error(`${kind.name} answered ${status}: ${text}`);
				if (kind.contains && !kind.contains.test(text))
					throw new Error(`${kind.name} has no error: ${text.slice(-300)}`);
			}
		}),
	);
}

/** Waits until work the calls left behind is over, then reads the memory after a full collection. */
async function settle(idle) {
	agent.destroy();
	const deadline = Date.now() + 15_000;
	for (;;) {
		await new Promise((resolve) => setTimeout(resolve, 500));
		const usage = JSON.parse((await send({ path: '/bench/usage' })).text);
		if (idle === undefined || usage.active <= idle + 3 || Date.now() > deadline) return usage;
	}
}

const mebibytes = (bytes) => (bytes / 1024 / 1024).toFixed(2);
const slope = (values) => {
	const middle = (values.length - 1) / 2;
	const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
	const over = values.reduce((sum, value, index) => sum + (index - middle) * (value - mean), 0);
	return over / values.reduce((sum, _value, index) => sum + (index - middle) ** 2, 0);
};

const { active: idle } = await settle();
for (const kind of kinds.filter(({ name }) => name.includes(only))) {
	for (let round = 0; round < 3; round += 1) await repeat(kind);
	const samples = [];
	for (let round = 0; round < 7; round += 1) {
		await repeat(kind);
		samples.push(await settle(idle));
	}
	const heap = samples.map(({ memory }) => memory.heapUsed);
	const external = samples.map(({ memory }) => memory.external);
	const count = Math.round(kind.count * Number(scale));
	console.log(
		`${kind.name.padEnd(30)} ${count} a round | heap MiB ${heap.map(mebibytes).join(' ')} | bytes kept a call: heap ${(slope(heap) / count).toFixed(1)} external ${(slope(external) / count).toFixed(1)} | rss MiB ${mebibytes(samples[0].memory.rss)} to ${mebibytes(samples.at(-1).memory.rss)} | active ${samples.map(({ active }) => active).join(' ')}`,
	);
}
process.exit(0);
