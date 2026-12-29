/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { LitCounter } from '../../components/lit-counter.lit.tsx';
import { ReactCounter } from '../../components/react-counter.react.tsx';
import { RoutedContent } from '../../components/routed-content.solid.tsx';
import { Inner, Outer } from '../../layouts/routed.layout.solid.tsx';

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [ReactCounter, LitCounter] },
	layout: [
		{ component: Outer, props: () => ({ title: 'Title a' }) },
		{ component: Inner, props: () => ({ note: 'Note a' }) },
	],
	metadata: () => ({ title: 'Routed a', description: 'Routed a' }),
	render: (props) => <RoutedContent name="a" gate={props.query?.gate} />,
});
