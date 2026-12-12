import type { JsxCustomElementAttributes } from '@ecopages/jsx';
import { customElement, onEvent } from '@ecopages/radiant';
import { ColorSchemeController } from '@ecopages/radiant-ui/controllers';
import { RuiCycleToggleElement, type RuiCycleToggleProps } from '@ecopages/radiant-ui/cycle-toggle';
import { COLOR_SCHEME_PREFERENCES, type ColorSchemePreference } from '@ecopages/radiant-ui/helpers';
import type { DocsColorSchemeOptions } from '@ecopages/docs-kit/config';

const THEME_TOGGLE_TAG = 'docs-theme-toggle';

/** Tells the other toggles on the page that one of them changed the colour scheme. */
const SCHEME_CHANGE_EVENT = 'docs-color-scheme-change';

type SchemeChangeDetail = { source: DocsThemeToggleElement; value: ColorSchemePreference };

function toPreference(value: unknown): ColorSchemePreference | undefined {
	return COLOR_SCHEME_PREFERENCES.find((candidate) => candidate === value);
}

/**
 * Cycles the colour scheme through `system`, `light` and `dark`.
 *
 * @remarks
 * radiant-ui's `ColorSchemeController` saves the choice, applies it to `<html>`, follows `prefers-color-scheme` while
 * `system` is chosen and picks up another tab's choice. The layout's boot script has already applied the saved
 * scheme before first paint, and a client navigation keeps `<html>`, so this only keeps the toggle in step. The
 * controller hears only another tab's save, so a toggle announces its change on `document` for the other toggles on
 * the same page, such as the header's and the mobile drawer's.
 *
 * The `color-scheme` attribute holds the site's `docs.colorScheme` as JSON, which `ThemeToggle` writes, so the
 * controller saves and marks the scheme as the boot script does. With a `queryKey`, a valid value in the URL the
 * toggle connects on is applied for the page without saving it, as the boot script applied it, since the controller
 * otherwise restores the saved choice when it attaches.
 */
@customElement(THEME_TOGGLE_TAG)
export class DocsThemeToggleElement extends RuiCycleToggleElement {
	private scheme: ColorSchemeController | undefined;

	private colorSchemeOptions(): DocsColorSchemeOptions {
		const attribute = this.getAttribute('color-scheme');
		return attribute ? (JSON.parse(attribute) as DocsColorSchemeOptions) : {};
	}

	/**
	 * @remarks
	 * First-connect attribute catch-up is deferred to a microtask, so setting the saved preference synchronously in
	 * `connectedCallback` would be overwritten by the server-rendered attribute. `onConnected` runs after catch-up,
	 * and the controller is created here, once the `color-scheme` attribute is readable.
	 */
	protected override onConnected(): void {
		const options = this.colorSchemeOptions();
		this.scheme ??= new ColorSchemeController({
			...options,
			onChange: ({ value }) => {
				this.value = value;
				this.resync();
			},
		});
		this.scheme.attach();
		const override = options.queryKey
			? toPreference(new URLSearchParams(window.location.search).get(options.queryKey))
			: undefined;
		if (override) this.scheme.set(override, { reason: 'restore', save: false });
		this.value = this.scheme.get().value;
		this.resync();
	}

	override disconnectedCallback(): void {
		super.disconnectedCallback();
		this.scheme?.destroy();
	}

	@onEvent({ selector: THEME_TOGGLE_TAG, type: 'rui-change' })
	onCycleChange(): void {
		const preference = toPreference(this.value);
		if (!preference) return;
		this.scheme?.set(preference);
		document.dispatchEvent(
			new CustomEvent<SchemeChangeDetail>(SCHEME_CHANGE_EVENT, { detail: { source: this, value: preference } }),
		);
	}

	/**
	 * @remarks
	 * Each toggle's controller holds its own copy of the choice, so another toggle's change is set here too, without
	 * saving it again; `onChange` then moves this toggle.
	 */
	@onEvent({ document: true, type: SCHEME_CHANGE_EVENT })
	onSchemeChangeElsewhere(event: CustomEvent<SchemeChangeDetail>): void {
		if (event.detail.source === this) return;
		this.scheme?.set(event.detail.value, { reason: 'restore', save: false });
	}
}

export type DocsThemeToggleProps = RuiCycleToggleProps & { id?: string };

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'docs-theme-toggle': JsxCustomElementAttributes<DocsThemeToggleElement, DocsThemeToggleProps>;
	}
}
