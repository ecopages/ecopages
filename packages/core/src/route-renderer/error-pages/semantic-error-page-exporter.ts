import type { RouteRendererBody } from '../../types/contracts.ts';
import {
	ERROR_PAGE_KIND_BY_STATUS,
	HTTP_ERROR_PAGE_STATUSES,
	SEMANTIC_ERROR_PAGE_PATHNAMES,
} from '../../errors/http-error-page-contract.ts';
import { ErrorPageRenderer, type ErrorPageKind } from './error-page-renderer.ts';

type StaticArtifactWriter = (input: {
	pathname: string;
	/** Names the custom error page that writes the file; absent for the framework default. */
	source?: string;
	createContents: () => Promise<string | Buffer>;
	activeStaticPathnames: Set<string>;
}) => Promise<void>;

/**
 * Emits semantic error-page artifacts using the same renderer as requests.
 *
 * @remarks
 * A custom error page names itself as the artifact's source, so a `public/` file of the same name fails the build. The
 * framework default has no source: a `public/` file replaces it, and is not written over.
 */
export class SemanticErrorPageExporter {
	private readonly errorPageRenderer: ErrorPageRenderer;
	private readonly writeArtifact: StaticArtifactWriter;

	constructor({
		errorPageRenderer,
		writeArtifact,
	}: {
		errorPageRenderer: ErrorPageRenderer;
		writeArtifact: StaticArtifactWriter;
	}) {
		this.errorPageRenderer = errorPageRenderer;
		this.writeArtifact = writeArtifact;
	}

	async export(activeStaticPathnames: Set<string>): Promise<void> {
		await Promise.all(
			HTTP_ERROR_PAGE_STATUSES.map((status) =>
				this.exportOne(ERROR_PAGE_KIND_BY_STATUS[status], `/${status}`, activeStaticPathnames),
			),
		);
	}

	private async exportOne(kind: ErrorPageKind, pathname: string, activeStaticPathnames: Set<string>): Promise<void> {
		if (activeStaticPathnames.has(pathname)) {
			return;
		}

		const source = this.errorPageRenderer.customSourceName(kind);
		if (source === undefined && this.errorPageRenderer.publicFile(kind) !== undefined) {
			return;
		}

		await this.writeArtifact({
			pathname,
			source,
			activeStaticPathnames,
			createContents: async () => this.bodyToStaticContents((await this.errorPageRenderer.render({ kind })).body),
		});
	}

	private async bodyToStaticContents(body: RouteRendererBody): Promise<string | Buffer> {
		if (typeof body === 'string' || Buffer.isBuffer(body)) {
			return body;
		}
		return await new Response(body as BodyInit).text();
	}
}

export { SEMANTIC_ERROR_PAGE_PATHNAMES };
