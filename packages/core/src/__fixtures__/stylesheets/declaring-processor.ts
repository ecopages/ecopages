import { Processor, type ProcessorConfig } from '../../plugins/processor.ts';

/** The config of a {@link DeclaringProcessor}: a `stylesheet` capability for `*.scss` that scopes CSS Modules. */
export const DECLARING_PROCESSOR_CONFIG: ProcessorConfig = {
	name: 'declaring',
	capabilities: [{ kind: 'stylesheet', extensions: ['*.css', '*.scss'], cssModules: true }],
};

/** A stylesheet Processor whose capability declares an extension beyond `.css`, as a third-party Sass Processor does. */
export class DeclaringProcessor extends Processor {
	constructor(config: ProcessorConfig = DECLARING_PROCESSOR_CONFIG) {
		super(config);
	}

	override async setup(): Promise<void> {}
}
