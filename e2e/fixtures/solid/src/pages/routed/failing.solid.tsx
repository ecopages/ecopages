/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import { isServer, type JSX } from '@solidjs/web';
import { Outer } from '../../layouts/routed.layout.solid.tsx';

function Failing() {
	if (!isServer) throw new Error('This Page fails in the browser');
	return <p data-testid="page-failing">From the server</p>;
}

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	layout: [{ component: Outer, props: () => ({ title: 'Title failing' }) }],
	metadata: () => ({ title: 'Routed failing', description: 'Routed failing' }),
	render: () => <Failing />,
});
