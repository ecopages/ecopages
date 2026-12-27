import type { LayoutProps } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Counter } from '../components/counter.tsx';

export function Main(props: LayoutProps<JSX.Element>) {
	return (
		<main>
			<Counter name="layout-count" />
			{props.children}
		</main>
	);
}
