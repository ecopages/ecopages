import { eco } from '@ecopages/core';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import { ErrorMessage } from '@/components/error-message.kita';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page<ErrorPageTemplateProps>({
	layout: BaseLayout,
	metadata: () => ({ title: 'Sign in required', description: 'This Page needs a signed-in visitor.' }),
	render: ({ message }) => (
		<ErrorMessage
			status={401}
			title="Sign in required"
			message={message ?? 'This Page needs a signed-in visitor.'}
		/>
	),
});
