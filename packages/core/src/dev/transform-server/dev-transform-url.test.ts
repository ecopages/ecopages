import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it } from 'vitest';
import {
	resolveDevTransformModuleUrl,
	resolveDevTransformModuleSourcePath,
	DEV_TRANSFORM_URL_PREFIX,
} from './dev-transform-url.ts';
import { DevModuleAccess } from './dev-module-access.ts';

/** A temporary folder by its real path, so the paths a test builds are the ones the access check reads. */
function tempDir(prefix: string): string {
	return path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))));
}

function accessFor(srcDir: string, workspacePackageRoots: string[] = [], workspaceRoot?: string): DevModuleAccess {
	return new DevModuleAccess({ srcDir, workspacePackageRoots, workspaceRoot: workspaceRoot ?? path.dirname(srcDir) });
}

describe('dev transform urls', () => {
	const srcDir = path.resolve('/app/src');

	it('maps page source paths to stable browser URLs', () => {
		const pagePath = path.join(srcDir, 'pages', 'login.tsx');
		expect(resolveDevTransformModuleUrl(accessFor(srcDir), pagePath)).toBe(
			`${DEV_TRANSFORM_URL_PREFIX}/pages/login.tsx`,
		);
	});

	it('percent-encodes the brackets of dynamic route segments', () => {
		const pagePath = path.join(srcDir, 'pages', 'users', '[id]', 'index.tsx');
		expect(resolveDevTransformModuleUrl(accessFor(srcDir), pagePath)).toBe(
			`${DEV_TRANSFORM_URL_PREFIX}/pages/users/%5Bid%5D/index.tsx`,
		);
	});

	it.each(['app', 'installed'])(
		'round-trips %s module paths with underscore-wrapped and bracketed segments',
		(location) => {
			const tempRoot = tempDir('dev-url-underscore-');
			try {
				const srcDir = path.join(tempRoot, 'app', 'src');
				const packageRoot = path.join(
					tempRoot,
					'node_modules/.pnpm/@ecopages+docs-kit@0.12.0_@ecopages+browser-router@0.12.0_abc/node_modules/@ecopages/docs-kit',
				);
				const moduleDir =
					location === 'app'
						? path.join(srcDir, 'pages', '_drafts_', '[slug]')
						: path.join(packageRoot, 'src');
				fs.mkdirSync(moduleDir, { recursive: true });
				const sourcePath = path.join(moduleDir, 'theme_toggle_.ts');
				fs.writeFileSync(sourcePath, 'export const island = 1;\n');
				const access = accessFor(srcDir, [], tempRoot);
				if (location === 'installed') access.allowServedModule(sourcePath);
				const moduleUrl = resolveDevTransformModuleUrl(access, sourcePath);
				const requestPath = new URL(moduleUrl, 'http://localhost').pathname;
				expect(resolveDevTransformModuleSourcePath(access, requestPath)).toBe(sourcePath);
			} finally {
				fs.rmSync(tempRoot, { recursive: true, force: true });
			}
		},
	);

	it('rejects entrypoints outside srcDir and extra roots', () => {
		expect(() => resolveDevTransformModuleUrl(accessFor(srcDir), '/etc/passwd.tsx')).toThrow(
			'[dev-transform] Entrypoint must be under srcDir, a workspace package',
		);
	});

	it('maps workspace-package files to @fs URLs', () => {
		const tempRoot = tempDir('dev-transform-url-fs-');
		try {
			const packageRoot = path.join(tempRoot, 'packages/testing');
			const islandPath = path.join(packageRoot, 'src/kitchen-sink/react-shell.react.tsx');
			fs.mkdirSync(path.dirname(islandPath), { recursive: true });
			fs.writeFileSync(islandPath, 'export const shell = 1;\n');
			const access = accessFor(path.join(tempRoot, 'app/src'), [packageRoot], tempRoot);

			expect(resolveDevTransformModuleUrl(access, islandPath)).toBe(
				`${DEV_TRANSFORM_URL_PREFIX}/@fs/${islandPath
					.replace(/^\//, '')
					.split('/')
					.map(encodeURIComponent)
					.join('/')}`,
			);
		} finally {
			fs.rmSync(tempRoot, { recursive: true, force: true });
		}
	});

	it('maps a file of srcDir to one URL whether its path names srcDir as configured or by its real path', () => {
		const tempRoot = tempDir('dev-transform-url-linked-root-');
		try {
			fs.mkdirSync(path.join(tempRoot, 'real/src/pages'), { recursive: true });
			fs.writeFileSync(path.join(tempRoot, 'real/src/pages/index.tsx'), 'export default 1;\n');
			fs.symlinkSync(path.join(tempRoot, 'real'), path.join(tempRoot, 'linked'), 'dir');
			const access = accessFor(path.join(tempRoot, 'linked/src'), [], path.join(tempRoot, 'linked'));

			expect(resolveDevTransformModuleUrl(access, path.join(tempRoot, 'real/src/pages/index.tsx'))).toBe(
				resolveDevTransformModuleUrl(access, path.join(tempRoot, 'linked/src/pages/index.tsx')),
			);
		} finally {
			fs.rmSync(tempRoot, { recursive: true, force: true });
		}
	});

	it('resolves browser URLs back to source entrypoints', () => {
		const tempRoot = tempDir('dev-transform-url-roundtrip-');
		const pagesDir = path.join(tempRoot, 'src', 'pages');
		fs.mkdirSync(pagesDir, { recursive: true });
		const pagePath = path.join(pagesDir, 'index.tsx');
		fs.writeFileSync(pagePath, 'export default function Page() { return null; }\n', 'utf8');

		const access = accessFor(path.join(tempRoot, 'src'));
		const moduleUrl = resolveDevTransformModuleUrl(access, pagePath);
		expect(resolveDevTransformModuleSourcePath(access, moduleUrl)).toBe(pagePath);

		fs.rmSync(tempRoot, { recursive: true, force: true });
	});

	it('resolves stylesheet URLs back to css source files', () => {
		const tempRoot = tempDir('dev-transform-url-css-');
		const componentsDir = path.join(tempRoot, 'src', 'components');
		fs.mkdirSync(componentsDir, { recursive: true });
		const cssPath = path.join(componentsDir, 'widget.css');
		fs.writeFileSync(cssPath, ':host { display: block; }\n', 'utf8');

		const srcDir = path.join(tempRoot, 'src');
		const moduleUrl = `${DEV_TRANSFORM_URL_PREFIX}/components/widget.css`;
		expect(resolveDevTransformModuleSourcePath(accessFor(srcDir), moduleUrl)).toBe(cssPath);
	});

	it('resolves @fs URLs back to workspace-package source files', () => {
		const tempRoot = tempDir('dev-transform-url-ws-');
		const packageRoot = path.join(tempRoot, 'packages', 'testing');
		const islandDir = path.join(packageRoot, 'src', 'kitchen-sink');
		fs.mkdirSync(islandDir, { recursive: true });
		const islandPath = path.join(islandDir, 'react-shell.react.tsx');
		fs.writeFileSync(islandPath, 'export const shell = 1;\n', 'utf8');

		const srcDir = path.join(tempRoot, 'app', 'src');
		const access = accessFor(srcDir, [packageRoot], tempRoot);
		const moduleUrl = resolveDevTransformModuleUrl(access, islandPath);
		expect(resolveDevTransformModuleSourcePath(access, moduleUrl)).toBe(islandPath);

		fs.rmSync(tempRoot, { recursive: true, force: true });
	});
	/**
	 * @remarks
	 * Windows does not allow `?` in a file name, so the name there keeps only the other reserved characters.
	 */
	const reservedFileName = process.platform === 'win32' ? 'island #1 100%.tsx' : 'island #1?100%.tsx';

	it.each(['app', 'workspace'])('round-trips URL-reserved characters in %s module paths', (location) => {
		const tempRoot = tempDir('dev-url-encoded-');
		try {
			const srcDir = path.join(tempRoot, 'app', 'src');
			const packageRoot = path.join(tempRoot, 'packages', 'my kit');
			const moduleDir = location === 'app' ? path.join(srcDir, 'components') : packageRoot;
			fs.mkdirSync(moduleDir, { recursive: true });
			const sourcePath = path.join(moduleDir, reservedFileName);
			fs.writeFileSync(sourcePath, 'export const island = 1;\n');
			const access = accessFor(srcDir, [packageRoot], tempRoot);
			const moduleUrl = resolveDevTransformModuleUrl(access, sourcePath);
			const requestPath = new URL(moduleUrl, 'http://localhost').pathname;
			expect(resolveDevTransformModuleSourcePath(access, requestPath)).toBe(sourcePath);
		} finally {
			fs.rmSync(tempRoot, { recursive: true, force: true });
		}
	});

	it('rejects malformed URL encoding', () => {
		expect(
			resolveDevTransformModuleSourcePath(accessFor(srcDir), `${DEV_TRANSFORM_URL_PREFIX}/bad%zz.js`),
		).toBeUndefined();
	});
});
