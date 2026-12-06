import type { EcoPagesElement } from '../types/contracts.ts';
import { IntegrationPlugin, type ServeIntegration } from './integration-plugin.ts';

/**
 * Declares an Integration's serve half.
 *
 * @remarks
 * Returns the definition as it is: it types the object a `./serve` entry's `createServeIntegration(options)` returns.
 */
export function defineServeIntegration<C = EcoPagesElement>(definition: ServeIntegration<C>): ServeIntegration<C> {
	return definition;
}

export interface DefineIntegrationDefinition<O = undefined, C = EcoPagesElement> {
	/** The package specifier of the Integration's `./serve` entry, such as `'@ecopages/kitajs/serve'`. */
	module: string;
	/** The `createServeIntegration` that `module` exports. */
	createServeIntegration: (options?: O) => ServeIntegration<C>;
	jsxImportSource?: string;
}

export interface DefinedIntegration<O = undefined, C = EcoPagesElement> {
	(options?: O): IntegrationPlugin<C>;
	Plugin: new (options?: O) => IntegrationPlugin<C>;
}

/**
 * Creates the build Integration factory of an Integration that adds nothing to its serve half at build.
 *
 * @remarks
 * The factory's options are the serve half's options, so they must be JSON-serializable.
 */
export function defineIntegration<O = undefined, C = EcoPagesElement>(
	definition: DefineIntegrationDefinition<O, C>,
): DefinedIntegration<O, C> {
	const { module, createServeIntegration, jsxImportSource } = definition;

	class DefinedIntegrationPlugin extends IntegrationPlugin<C> {
		constructor(options?: O) {
			super({
				serve: { module, options: options ?? {} },
				serveIntegration: createServeIntegration(options),
				jsxImportSource,
			});
		}
	}

	const factory = ((options?: O) => new DefinedIntegrationPlugin(options)) as DefinedIntegration<O, C>;

	factory.Plugin = DefinedIntegrationPlugin;

	return factory;
}
