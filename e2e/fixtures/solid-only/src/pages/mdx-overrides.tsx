import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import Note from '../components/note.mdx';
import { Main } from '../layouts/main.tsx';

function CustomHeading(props: { children?: JSX.Element }) {
	const [clicks, setClicks] = createSignal(0);
	return (
		<h2 data-testid="override-heading" onClick={() => setClicks(clicks() + 1)}>
			{props.children} ({clicks()})
		</h2>
	);
}

function CustomWrapper(props: { children?: JSX.Element }) {
	return <section data-testid="override-wrapper">{props.children}</section>;
}

export default eco.page<object, JSX.Element>({
	layout: Main,
	metadata: () => ({ title: 'MDX Overrides', description: 'Solid Page rendering an imported MDX component' }),
	render: () => <Note components={{ h1: CustomHeading, wrapper: CustomWrapper }} />,
});
