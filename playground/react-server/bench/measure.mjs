/**
 * Compares the pages under `/compare/` of a running server, and watches its memory over many requests and aborts.
 *
 * Start the server with `DEMO_BENCH=1 NODE_OPTIONS=--expose-gc`, then `node bench/measure.mjs <origin> [requests] [aborts]`.
 */
import http from 'node:http';
import { gzipSync } from 'node:zlib';

const [origin, requests = '1000', aborts = '1000'] = process.argv.slice(2);
const agent = new http.Agent({ keepAlive: true, maxSockets: 4 });

function get(path, { abortAfterFirstByte = false } = {}) {
	const started = performance.now();
	return new Promise((resolve, reject) => {
		const request = http.get(origin + path, { agent }, (response) => {
			let firstByte;
			const chunks = [];
			response.on('data', (chunk) => {
				firstByte ??= performance.now() - started;
				chunks.push(chunk);
				if (abortAfterFirstByte) {
					request.destroy();
					resolve({});
				}
			});
			response.on('error', () => resolve({}));
			response.on('end', () => {
				if (response.statusCode !== 200) reject(new Error(`${path} answered ${response.statusCode}`));
				resolve({ firstByte, body: Buffer.concat(chunks) });
			});
		});
		request.on('error', (error) => (abortAfterFirstByte ? resolve({}) : reject(error)));
	});
}

const usage = async () => JSON.parse((await get('/bench/usage')).body);
const mebibytes = (bytes) => (bytes / 1024 / 1024).toFixed(2);

async function repeat(total, task) {
	let next = 0;
	await Promise.all(
		Array.from({ length: 4 }, async () => {
			while (next++ < total) await task();
		}),
	);
}

async function measureCpu(path, total) {
	const before = await usage();
	await repeat(total, () => get(path));
	const after = await usage();
	return (after.cpu.user + after.cpu.system - before.cpu.user - before.cpu.system) / 1000 / total;
}

const pages = ['/compare/react/', '/compare/part/', '/compare/react-control/', '/compare/flight/'];
for (const path of pages) await repeat(300, () => get(path));
const cpu = Object.fromEntries(pages.map((path) => [path, []]));
for (let round = 0; round < 3; round += 1) {
	for (const path of pages) cpu[path].push(await measureCpu(path, Number(requests)));
}
for (const path of pages) {
	const { body } = await get(path);
	const firstBytes = [];
	for (let index = 0; index < 100; index += 1) firstBytes.push((await get(path)).firstByte);
	firstBytes.sort((a, b) => a - b);
	console.log(
		path.padEnd(26),
		`bytes ${body.length} gzip ${gzipSync(body).length}`,
		`cpu ms ${cpu[path].map((value) => value.toFixed(3)).join(' ')}`,
		`first byte median ${firstBytes[50].toFixed(2)} p95 ${firstBytes[95].toFixed(2)}`,
	);
}

const report = async (label) => {
	const { memory } = await usage();
	console.log(
		label.padEnd(34),
		`heap ${mebibytes(memory.heapUsed)} external ${mebibytes(memory.external)} rss ${mebibytes(memory.rss)} MiB`,
	);
};
await report('after warm-up');
for (const path of ['/compare/react-control/', '/compare/flight/']) {
	for (let round = 1; round <= 4; round += 1) {
		await repeat(Number(requests) / 2, () => get(path));
		await report(`${path} +${(round * Number(requests)) / 2}`);
	}
}
for (let round = 1; round <= 4; round += 1) {
	await repeat(Number(aborts) / 4, () => get('/slow/', { abortAfterFirstByte: true }));
	await new Promise((resolve) => setTimeout(resolve, 2500));
	await report(`after ${(round * Number(aborts)) / 4} aborted slow pages`);
}
process.exit(0);
