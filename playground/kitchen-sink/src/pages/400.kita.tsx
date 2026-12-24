import { eco } from '@ecopages/core';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import { ErrorMessage } from '@/components/error-message.kita';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'Bad request', description: 'The server could not read the request.' }),
	render: ({ message }: ErrorPageTemplateProps) => (
		<ErrorMessage status={400} title="Bad request" message={message ?? 'The server could not read the request.'} />
	),
});
