/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { ReplayedForm } from '../components/replayed-form.react.tsx';
import { contentSecurityPolicy } from '../lib/content-security-policy.ts';

export default eco.page<object, ReactNode>({
	cache: 'dynamic',
	stream: true,
	middleware: [contentSecurityPolicy],
	metadata: () => ({ title: 'nonce', description: 'nonce' }),
	render: ({ query }) => <ReplayedForm query={query} />,
});
