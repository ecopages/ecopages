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
		{ component: Outer, props: () => ({ title: 'Title aside' }) },
		{ component: Inner, props: () => ({ note: 'Note aside', aside: true }) },
	],
	metadata: () => ({ title: 'Routed aside', description: 'Routed aside' }),
	render: (props) => <RoutedContent name="aside" gate={props.query?.gate} />,
});
