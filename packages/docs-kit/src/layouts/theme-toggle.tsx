import type { JsxRenderable } from '@ecopages/jsx';
import {
	RuiCycleToggleButton,
	RuiCycleToggleItem,
	ThemePreferenceItemContent,
} from '@ecopages/radiant-ui/cycle-toggle';
import { COLOR_SCHEME_PREFERENCES } from '@ecopages/radiant-ui/helpers';
import type { DocsColorSchemeOptions } from '@ecopages/docs-kit/config';
import type { DocsThemeToggleProps } from '../elements/theme-toggle.ts';

export type ThemeToggleProps = DocsThemeToggleProps & {
	label?: string;
	/** The site's `docs.colorScheme`, so the toggle saves and marks the scheme as the boot script does. */
	colorScheme?: DocsColorSchemeOptions;
	/** The `data-eco-persist` id that keeps the toggle across client navigation; unique per toggle on a page. */
	persistId?: string;
};

/**
 * The header's colour-scheme toggle, which keeps its state across client navigation.
 *
 * @remarks
 * It renders the `docs-theme-toggle` element, which `@ecopages/docs-kit/elements` registers.
 */
export function ThemeToggle({
	label = 'Theme',
	value = 'system',
	variant = 'ghost',
	size = 'sm',
	disabled,
	persistId = 'docs-theme-toggle',
	colorScheme,
	...props
}: ThemeToggleProps): JsxRenderable {
	return (
		<docs-theme-toggle
			data-eco-persist={persistId}
			attr:color-scheme={
				colorScheme && Object.keys(colorScheme).length > 0 ? JSON.stringify(colorScheme) : undefined
			}
			{...props}
			value={value}
			label={label}
			variant={variant}
			size={size}
			disabled={disabled}
		>
			<RuiCycleToggleButton variant={variant} size={size} disabled={disabled}>
				{COLOR_SCHEME_PREFERENCES.map((preference) => (
					<RuiCycleToggleItem id={preference} selected={value === preference}>
						<ThemePreferenceItemContent preference={preference} showLabel={false} />
					</RuiCycleToggleItem>
				))}
			</RuiCycleToggleButton>
		</docs-theme-toggle>
	);
}
