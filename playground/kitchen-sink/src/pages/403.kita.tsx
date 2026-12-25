import { eco } from '@ecopages/core';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import { ErrorMessage } from '@/components/error-message.kita';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'Access denied', description: 'This Page is closed to your role.' }),
	render: ({ message }: ErrorPageTemplateProps) => (
		<ErrorMessage status={403} title="Access denied" message={message ?? 'This Page is closed to your role.'} />
	),
});
