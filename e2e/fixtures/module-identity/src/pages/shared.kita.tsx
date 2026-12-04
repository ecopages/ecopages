import { eco } from '@ecopages/core';
import SharedView from '../views/shared-view.kita.tsx';

export default eco.page({
	cache: 'dynamic',
	render: () => <SharedView />,
});
