import { eco } from '@ecopages/core';

/** A Component of another Integration, which a Page can pass into a server part and a part cannot render itself. */
export const KitaBadge = eco.component<{ testId: string }>({
	integration: 'kitajs',
	render: ({ testId }) => `<b data-testid="${testId}">from Kita</b>`,
});
