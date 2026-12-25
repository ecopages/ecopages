import type { HmrAction, HmrStrategyContract } from '../types/contracts.ts';

export type { HmrAction } from '../types/contracts.ts';

/**
 * HMR Strategy Pattern
 *
 * This module defines the base classes and types for Hot Module Replacement strategies.
 * Each strategy handles a specific type of file change and determines how to process it.
 *
 * @module
 * @example
 * ```typescript
 * class CustomHmrStrategy extends HmrStrategy {
 *   readonly type = HmrStrategyType.INTEGRATION;
 *
 *   matches(filePath: string): boolean {
 *     return filePath.endsWith('.custom');
 *   }
 *
 *   async process(filePath: string): Promise<HmrAction> {
 *     return {
 *       type: 'broadcast',
 *       events: [{ type: 'update', path: filePath, timestamp: Date.now() }],
 *     };
 *   }
 * }
 * ```
 */

/**
 * Defines the category of an HMR strategy, which determines its execution priority.
 * Strategies are evaluated in descending order: INTEGRATION → SCRIPT → FALLBACK.
 *
 * @remarks
 * The numeric values represent base priorities. Strategies can fine-tune their priority
 * using the `priorityOffset` property.
 */
export const HmrStrategyType = {
	/**
	 * Integration-specific strategies (React, Lit, etc.)
	 * Highest priority to allow framework-specific HMR handling.
	 */
	INTEGRATION: 100,

	/**
	 * Generic script bundling strategies (JS/TS)
	 * Medium priority for standard script processing.
	 */
	SCRIPT: 25,

	/**
	 * Fallback strategy for unhandled file types.
	 * Lowest priority, evaluated after integration and script strategies.
	 */
	FALLBACK: 0,
} as const;

export type HmrStrategyType = (typeof HmrStrategyType)[keyof typeof HmrStrategyType];

/**
 * Base class for HMR strategies.
 *
 * Each strategy handles a specific type of file change and determines how to process it.
 * Strategies are selected based on their priority (higher values are evaluated first) and
 * whether they match the changed file path.
 *
 * @remarks
 * Strategies are expected to be stateless and idempotent. The same file change
 * should produce the same result when processed by the same strategy.
 *
 * @example
 * ```typescript
 * class MyImageStrategy extends HmrStrategy {
 *   readonly type = HmrStrategyType.INTEGRATION;
 *   readonly priorityOffset = 5;
 *
 *   matches(filePath: string): boolean {
 *     return /\.(png|jpg|svg)$/.test(filePath);
 *   }
 *
 *   async process(filePath: string): Promise<HmrAction> {
 *     await this.optimizeImage(filePath);
 *     return {
 *       type: 'broadcast',
 *       events: [{ type: 'update', path: filePath, timestamp: Date.now() }]
 *     };
 *   }
 * }
 * ```
 */
export abstract class HmrStrategy implements HmrStrategyContract {
	/**
	 * The category of this strategy, determining its base priority.
	 */
	abstract readonly type: HmrStrategyType;

	/**
	 * Optional offset to fine-tune priority within the same category.
	 * Useful when multiple strategies share the same type.
	 *
	 * @defaultValue 0
	 */
	readonly priorityOffset: number = 0;

	/**
	 * Computed priority for strategy selection.
	 * Higher values are evaluated first.
	 *
	 * @returns The sum of the strategy type and priority offset
	 */
	get priority(): number {
		return this.type + this.priorityOffset;
	}

	/**
	 * Determines if this strategy can handle the given file path.
	 *
	 * @param filePath - Absolute path to the changed file
	 * @returns `true` when this strategy should process the file
	 *
	 * @example
	 * ```typescript
	 * matches(filePath: string): boolean {
	 *   return filePath.endsWith('.css');
	 * }
	 * ```
	 */
	abstract matches(filePath: string): boolean;

	/**
	 * Returns whether the update this strategy sends for an edit to `filePath` shows the edit on the page rendered from
	 * `pageFile`, a Page or view that reads the file on the server.
	 *
	 * @remarks
	 * A `reload` or a `layout-update` does, on every page, so the default is `true`. An `update` of browser modules
	 * shows it only on the pages that load and render those modules. Return `false` for the others: core then reloads
	 * them, unless {@link appliesInPlaceOnForeignPages} holds.
	 */
	updatesPage(_filePath: string, _pageFile: string): boolean {
		return true;
	}

	/**
	 * Returns whether an edit to `filePath` updates, in place, every page another Integration renders that shows the
	 * file through this Integration's Island Hosts.
	 *
	 * @remarks
	 * A page another Integration renders reads the file on the server too, so by default its edit reloads that page.
	 * An Integration whose islands apply the edit themselves, as React's do with React Refresh when the module
	 * exports only components, returns `true`, and the page is not reloaded when no route reading the file showed a
	 * Component of this Integration as static HTML. Return `true` only when nothing else the file exports can reach
	 * the server HTML of such a page.
	 */
	appliesInPlaceOnForeignPages(_filePath: string): boolean {
		return false;
	}

	/**
	 * Processes a file change and returns the action to take.
	 *
	 * This method may perform side effects such as:
	 * - Rebuilding files
	 * - Writing to disk
	 * - Transforming code
	 * - Updating caches
	 *
	 * @param filePath - Absolute path to the changed file
	 * @returns Action to take (broadcast event or none)
	 *
	 * @example
	 * ```typescript
	 * import { writeFile } from 'node:fs/promises';
	 *
	 * async process(filePath: string): Promise<HmrAction> {
	 *   const processed = await this.transform(filePath);
	 *   await writeFile(outputPath, processed);
	 *
	 *   return {
	 *     type: 'broadcast',
	 *     events: [{ type: 'update', path: outputPath, timestamp: Date.now() }]
	 *   };
	 * }
	 * ```
	 */
	abstract process(filePath: string): Promise<HmrAction>;
}
