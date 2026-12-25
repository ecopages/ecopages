import { getComponentIdentity } from '../../eco/component-identity.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { EcoPageComponent, ErrorPageLoader, ErrorPageTemplateProps, ViewLoader } from '../../types/contracts.ts';
import { isViewReference, type ViewReference } from '../../types/view-reference.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { createViewLoaderFromSourceKey } from './import-view-module.ts';
import { assertViewDeclaredIn } from '../../eco/page-declaration.ts';

export type StaticViewInput<P = Record<string, unknown>> = ViewLoader<P> | ViewReference<P> | EcoPageComponent<P>;

/**
 * A view for `app.errorPage()` and its named helpers: one that takes {@link ErrorPageTemplateProps}, some of
 * them, or no props.
 */
export type ErrorPageViewInput =
	StaticViewInput<ErrorPageTemplateProps> | StaticViewInput<Partial<ErrorPageTemplateProps>>;

const PATH_VIEW_REMOVED =
	'String and URL view paths are removed. Import the view and pass it to app.static(), ctx.render(), or the error-page helpers.';

/**
 * A loader that names its source file loads the Page that file declares, as a View Reference's loader does.
 *
 * @remarks
 * Its `filePath` makes the file a production server entry, so the Page it returns must be that file's
 * (`assertViewDeclaredIn`). A loader that names no file is the inline API, and is returned as it is.
 */
function checkDeclaredView<P>(appConfig: EcoPagesAppConfig, loader: ViewLoader<P>): ViewLoader<P> {
	const { filePath } = loader;
	if (filePath === undefined) return loader;
	const { sourceKeys } = requireAppRuntime(appConfig);
	const checked: ViewLoader<P> = async () => {
		const module = await loader();
		assertViewDeclaredIn(filePath, module.default, sourceKeys);
		return module;
	};
	checked.filePath = filePath;
	return checked;
}

/**
 * Turns an imported view, an inline `eco.page` component, or a loader into the
 * lazy loader `app.static` and error pages store.
 */
export function resolveStaticView<P>(appConfig: EcoPagesAppConfig, view: StaticViewInput<P>): ViewLoader<P>;
export function resolveStaticView(appConfig: EcoPagesAppConfig, view: ErrorPageViewInput): ErrorPageLoader;
export function resolveStaticView<P>(appConfig: EcoPagesAppConfig, view: StaticViewInput<P>): ViewLoader<P> {
	if (typeof view === 'string' || view instanceof URL) {
		throw new Error(PATH_VIEW_REMOVED);
	}

	if (isViewReference(view)) {
		const { sourceKeys } = requireAppRuntime(appConfig);
		return createViewLoaderFromSourceKey(appConfig, sourceKeys.toKey(view.filePath));
	}

	if (typeof view === 'function' && 'config' in view && view.config) {
		const loader: ViewLoader<P> = async () => ({ default: view as EcoPageComponent<P> });
		const identityFile = getComponentIdentity(view)?.file;
		const { sourceKeys } = requireAppRuntime(appConfig);
		const filePath = identityFile ? sourceKeys.locate(identityFile) : undefined;
		if (filePath !== undefined) loader.filePath = filePath;
		return loader;
	}

	if (typeof view === 'function') {
		return checkDeclaredView(appConfig, view as ViewLoader<P>);
	}

	throw new Error('app.static and error pages expect an imported view, an eco.page component, or a view loader.');
}
