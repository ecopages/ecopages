import { eco } from '@ecopages/core';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import { ErrorMessage } from '@/components/error-message.kita';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'Conflict', description: 'The request does not match the current state.' }),
	render: ({ message }: ErrorPageTemplateProps) => (
		<ErrorMessage
			status={409}
			title="Conflict"
			message={message ?? 'The request does not match the current state.'}
		/>
	),
});
