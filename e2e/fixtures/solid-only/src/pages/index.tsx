import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Counter } from '../components/counter.tsx';
import { Late } from '../components/late.tsx';
import { Main } from '../layouts/main.tsx';
import { contentSecurityPolicy } from '../lib/content-security-policy.ts';
import { readVisit } from '../lib/server-secret.ts';

export default eco.page<{ visit: string }, JSX.Element>({
	cache: 'dynamic',
	middleware: [contentSecurityPolicy],
	layout: Main,
	props: async () => ({ visit: readVisit().id }),
	metadata: () => ({ title: 'Solid & only', description: 'Solid only' }),
	render: (props) => (
		<>
			<p data-testid="visit">{props.visit}</p>
			<Counter name="count" />
			<Late />
		</>
	),
});
