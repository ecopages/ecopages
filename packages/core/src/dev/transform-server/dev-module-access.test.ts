import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { DevModuleAccess } from './dev-module-access.ts';

describe('DevModuleAccess', () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
	});

	it('reads the real path of srcDir again once a srcDir that did not exist is created', () => {
		const root = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dev-module-access-'))));
		roots.push(root);
		fs.mkdirSync(path.join(root, 'real'));
		fs.symlinkSync(path.join(root, 'real'), path.join(root, 'linked'), 'dir');
		const access = new DevModuleAccess({ srcDir: path.join(root, 'linked/src'), workspaceRoot: root });
		const realFile = path.join(root, 'real/src/page.ts');

		expect(access.srcRelativePath(realFile)).toBeUndefined();
		fs.mkdirSync(path.join(root, 'real/src'));
		fs.writeFileSync(realFile, 'export const page = 1;\n');

		expect(access.srcRelativePath(realFile)).toBe('page.ts');
		expect(access.authorize(realFile)?.realPath).toBe(realFile);
	});

	it.each(['read', 'hash'] as const)(
		'answers undefined from %s for a file deleted since it was authorized',
		(method) => {
			const root = path.fromNative(
				fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dev-module-deleted-'))),
			);
			roots.push(root);
			const file = path.join(root, 'page.ts');
			fs.writeFileSync(file, 'export const page = 1;\n');
			const authorized = new DevModuleAccess({ srcDir: root, workspaceRoot: root }).authorize(file)!;
			fs.rmSync(file);

			expect(authorized[method]()).toBeUndefined();
		},
	);

	it.each(['read', 'hash'] as const)(
		'throws from %s for a file it cannot read, which is not a deleted one',
		(method) => {
			const root = path.fromNative(
				fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dev-module-unreadable-'))),
			);
			roots.push(root);
			const file = path.join(root, 'page.ts');
			fs.writeFileSync(file, 'export const page = 1;\n');
			const authorized = new DevModuleAccess({ srcDir: root, workspaceRoot: root }).authorize(file)!;
			fs.rmSync(file);
			fs.mkdirSync(file);

			expect(() => authorized[method]()).toThrow();
		},
	);

	describe('a file of a name Vite denies by default, inside srcDir', () => {
		function rootAccess(files: string[]) {
			const root = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dev-module-deny-'))));
			roots.push(root);
			for (const file of files) {
				fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
				fs.writeFileSync(path.join(root, file), 'secret\n');
			}
			return { root, access: new DevModuleAccess({ srcDir: root, workspaceRoot: root }) };
		}

		it.each([
			'.env',
			'.env.local',
			'.env.production.json',
			'config/.ENV.Local',
			'certs/server.crt',
			'certs/server.pem',
			'certs/server.key',
			'certs/server.p12',
			'certs/server.pfx',
			'certs/server.cer',
			'certs/server.der',
			'certs/Server.PEM',
			'certs/.pem',
			'certs/.key',
			'.npmrc',
			'.yarnrc.yml',
			'.git/config',
			'.git/hooks/pre-commit.js',
			'packages/ui/.git/HEAD',
		])('denies %s', (file) => {
			const { root, access } = rootAccess([file]);

			expect(access.authorize(path.join(root, file))).toBeUndefined();
		});

		it('denies it by its real path, whatever name the link that reaches it has', () => {
			const { root, access } = rootAccess(['.env.local']);
			fs.symlinkSync(path.join(root, '.env.local'), path.join(root, 'env.json'));

			expect(access.authorize(path.join(root, 'env.json'))).toBeUndefined();
		});

		it.each(['.env', 'settings.json'])(
			'denies %s, which leads through a link named .env to another name',
			(name) => {
				const { root, access } = rootAccess(['env/production']);
				fs.symlinkSync('env/production', path.join(root, '.env'));
				if (name !== '.env') fs.symlinkSync('.env', path.join(root, name));

				expect(access.authorize(path.join(root, name))).toBeUndefined();
			},
		);

		it('denies it though a browser graph allowed it', () => {
			const { root, access } = rootAccess(['node_modules/acme/.env']);
			const file = path.join(root, 'node_modules/acme/.env');
			access.allowServedModule(file);

			expect(access.authorize(file)).toBeUndefined();
		});

		it.each(['secret.json', 'package.json', 'environment.ts', '.envrc.ts', 'git/config.ts', 'keys.ts'])(
			'allows %s',
			(file) => {
				const { root, access } = rootAccess([file]);

				expect(access.authorize(path.join(root, file))?.realPath).toBe(path.join(root, file));
			},
		);
	});
});
