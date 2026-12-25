import { createMemo, Loading } from 'solid-js';

const CONTENT_MS = 5;
const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until the content of the views below would have settled, so a rejection nobody listens to fails the run. */
export const contentSettles = () => after(CONTENT_MS * 4);

function Slow() {
	const text = createMemo(() => after(CONTENT_MS).then(() => 'slow'));
	return <em>{text()}</em>;
}

function Waiting() {
	return (
		<Loading fallback={<i>Loading</i>}>
			<Slow />
		</Loading>
	);
}

const fail = (): never => {
	throw new Error('no such report');
};

const Fails = () => fail();

function FailsLater() {
	const text = createMemo(() => after(1).then(() => 'ready'));
	return <p>{text() && fail()}</p>;
}

/** Views that fail outside every boundary while content in a `<Loading>` still waits. */
export const failingViews: [string, () => unknown][] = [
	[
		'a component',
		() => (
			<main>
				<Waiting />
				<Fails />
			</main>
		),
	],
	['a function a component returns', () => [<Waiting />, () => fail()]],
	[
		'content that was pending',
		() => (
			<main>
				<Waiting />
				<FailsLater />
			</main>
		),
	],
];
