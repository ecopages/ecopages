export const integrationMatrixEntryRoutes = [
	{
		href: '/integration-matrix/ecopages-jsx-entry',
		label: 'Ecopages JSX host',
		testId: 'matrix-link-ecopages-jsx',
		description: 'Ecopages JSX owns the route, with Radiant SSR and hydration.',
	},
	{
		href: '/integration-matrix/kita',
		label: 'Kita host',
		testId: 'matrix-link-kita',
		description: 'Kita owns the route and nests the other shells.',
	},
	{
		href: '/integration-matrix/lit-entry',
		label: 'Lit host',
		testId: 'matrix-link-lit',
		description: 'Lit owns the route and nests the other shells.',
	},
	{
		href: '/integration-matrix/react-entry',
		label: 'React shell',
		testId: 'matrix-link-react',
		description: 'Kita owns the route, and a React Component nests the other shells.',
	},
] as const;

export const integrationMatrixShellKinds = ['ecopages-jsx', 'kita', 'lit', 'react'] as const;

export type IntegrationMatrixShellKind = (typeof integrationMatrixShellKinds)[number];

export const integrationMatrixHostShellIds = {
	kita: 'integration-matrix-host-shell-kita',
	lit: 'integration-matrix-host-shell-lit',
	react: 'integration-matrix-host-shell-react',
	'ecopages-jsx': 'integration-matrix-host-shell-ecopages-jsx',
} as const;

export const integrationMatrixHostShellLeafText = 'integration-matrix-host-child';

export const integrationMatrixShellCounterCases = integrationMatrixShellKinds.map((shell) => ({
	shell,
	testId: `integration-matrix-shell-counters-${shell}`,
	radiantId: `integration-matrix-shell-radiant-${shell}`,
	shellId: `integration-matrix-counter-shell-${shell}`,
}));

export const integrationMatrixTestIds = {
	hub: 'page-integration-matrix',
	kitaPage: 'page-integration-matrix-kita',
	hostShellStack: 'integration-matrix-host-shell-stack',
	kitaCounters: 'integration-matrix-kita-counters',
	shellCounters: 'integration-matrix-shell-counters',
	litCounters: 'integration-matrix-lit-counters',
	reactCounters: 'integration-matrix-react-counters',
	ecopagesJsxCounters: 'integration-matrix-ecopages-jsx-counters',
} as const;

export const integrationMatrixHostPages = [
	{
		host: 'kita',
		href: '/integration-matrix/kita',
		flatCountersTestId: integrationMatrixTestIds.kitaCounters,
		radiantId: 'kita-entry-radiant',
		radiantInitialValue: '0',
	},
	{
		host: 'lit',
		href: '/integration-matrix/lit-entry',
		flatCountersTestId: integrationMatrixTestIds.litCounters,
		radiantId: 'lit-entry-radiant',
		radiantInitialValue: '0',
	},
	{
		host: 'react',
		href: '/integration-matrix/react-entry',
		flatCountersTestId: integrationMatrixTestIds.reactCounters,
		radiantId: 'react-entry-radiant',
		radiantInitialValue: '0',
	},
	{
		host: 'ecopages-jsx',
		href: '/integration-matrix/ecopages-jsx-entry',
		flatCountersTestId: integrationMatrixTestIds.ecopagesJsxCounters,
		radiantId: 'ecopages-jsx-entry-radiant',
		radiantInitialValue: '0',
	},
] as const;
