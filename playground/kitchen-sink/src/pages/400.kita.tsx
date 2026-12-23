import { eco } from '@ecopages/core';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import { ErrorMessage } from '@/components/error-message.kita';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page<ErrorPageTemplateProps>({
	layout: BaseLayout,
	metadata: () => ({ title: 'Bad request', description: 'The server could not read the request.' }),
	render: ({ message }) => (
		<ErrorMessage status={400} title="Bad request" message={message ?? 'The server could not read the request.'} />
	),
});
