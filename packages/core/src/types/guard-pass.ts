/**
 * What a guard returns to let a request through.
 *
 * @remarks
 * It is no promise and no response: a guard decides and cannot wait for the handler. The type is invariant in
 * `TLocals`, so a guard that returns `next({ user })` on one path and `next()` on another keeps both shapes.
 */
export class GuardPass<TLocals extends object> {
	declare protected readonly invariant: (locals: TLocals) => TLocals;
	readonly locals: TLocals;

	constructor(locals: TLocals) {
		this.locals = locals;
	}
}
