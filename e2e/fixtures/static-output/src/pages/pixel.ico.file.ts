import { eco } from '@ecopages/core';

export default eco.file({
	content: () => new Uint8Array([0, 1, 2, 255]),
});
