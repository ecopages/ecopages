import { createElement, type FC } from 'react';
import {
	escapePageDataJson,
	resolvePageDataDocumentPayload,
	type EcoPageDataManifest,
	type EcoPageDataProps,
} from '@ecopages/react/serialize-page-data-script';

export interface EcoPropsScriptProps {
	/**
	 * Page props or a page-data envelope.
	 *
	 * @remarks
	 * When `moduleUrl` is passed and `data` is not already an envelope, the script emits a `schemaVersion: 2`
	 * envelope with that field. Passing `moduleUrl` alongside an existing envelope does not rewrite the envelope's
	 * `moduleUrl`.
	 */
	data: EcoPageDataManifest | EcoPageDataProps;
	/** Browser-importable page module URL; serialized as envelope field `moduleUrl`. */
	moduleUrl?: string;
}

/**
 * Serializes page props as JSON for hydration and SPA navigation.
 *
 * @remarks
 * Emits `#__ECO_PAGE_DATA__`, which the page bootstrap and the router read: the module URL, the props, the layout
 * tier props and the router options. It is data, never executable code.
 */
export const EcoPropsScript: FC<EcoPropsScriptProps> = ({ data, moduleUrl }) => {
	const payload = resolvePageDataDocumentPayload(data, { moduleUrl });

	return createElement('script', {
		id: '__ECO_PAGE_DATA__',
		type: 'application/json',
		dangerouslySetInnerHTML: { __html: escapePageDataJson(payload) },
	});
};
