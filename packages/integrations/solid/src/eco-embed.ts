import type { EcoComponent, EcoEmbedProps as CoreEcoEmbedProps } from '@ecopages/core';
import { createComponent, type JSX } from '@solidjs/web';
import { merge, type Component } from 'solid-js';

/** Props of Solid's `EcoEmbed`. */
export type EcoEmbedProps<TComponent extends EcoComponent> = CoreEcoEmbedProps<TComponent>;

/**
 * Renders an Eco Component of any Integration from a Solid file, typed by its own props.
 *
 * @remarks
 * `children` stay a getter, since Solid renders them when they are read, and only the owner of the Component decides
 * whether they are.
 */
export function EcoEmbed<TComponent extends EcoComponent>(embed: EcoEmbedProps<TComponent>): JSX.Element {
	const children = {
		get children() {
			return embed.children;
		},
	};
	const props = 'children' in embed ? merge(() => embed.props, children) : merge(() => embed.props);
	return createComponent(embed.component as unknown as Component<object>, props) as JSX.Element;
}
