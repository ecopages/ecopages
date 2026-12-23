/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { ReplayedForm } from '../components/replayed-form.react.tsx';
import { contentSecurityPolicy } from '../lib/content-security-policy.ts';

export default eco.page<object, ReactNode>({
	cache: 'dynamic',
	middleware: [contentSecurityPolicy],
	metadata: () => ({ title: 'nonce-finished', description: 'nonce-finished' }),
	render: ({ query }) => <ReplayedForm query={query} />,
});
