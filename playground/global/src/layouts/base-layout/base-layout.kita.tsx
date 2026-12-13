import { eco, type EcoPagesElement, type LayoutProps, toPagePath } from '@ecopages/core';
import { Navigation } from '@/components/navigation';
import { RadiantCounter } from '@/components/radiant-counter';
import './base-layout.css';

export interface BaseLayoutProps extends LayoutProps<EcoPagesElement> {
	class?: string;
}

export const BaseLayout = eco.layout<EcoPagesElement, BaseLayoutProps>({
	dependencies: {
		scripts: ['./base-layout.script.ts'],
	},

	render: ({ children, class: className }) => {
		return (
			<body>
				<Navigation
					items={[
						{ label: 'Home', url: '/' },
						{ label: 'Tailwind', url: toPagePath('/labs/tailwind') },
						{ label: 'Async', url: toPagePath('/labs/async') },
						{ label: 'MDX', url: toPagePath('/test') },
						{ label: 'Radiant', url: toPagePath('/labs/radiant') },
						{ label: 'Images', url: toPagePath('/labs/images') },
						{ label: 'Plain Css', url: toPagePath('/plain-css') },
						{ label: 'Video', url: toPagePath('/video') },
						{ label: 'Video Detail', url: toPagePath('/video-detail') },
					]}
				/>
				<RadiantCounter data-eco-persist="counter" count={5} />
				<main class={className}>{children as 'safe'}</main>
			</body>
		);
	},
});
