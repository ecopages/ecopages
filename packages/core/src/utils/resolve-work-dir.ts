import { path } from '@ecopages/file-system/path';
import { DEFAULT_ECOPAGES_WORK_DIR } from '../constants.ts';

type InternalPathConfig = {
	rootDir?: string;
	workDir?: string;
	absolutePaths?: {
		workDir?: string;
		distDir?: string;
	};
};

export function resolveInternalWorkDir(appConfig: InternalPathConfig): string {
	if (appConfig.absolutePaths?.workDir) {
		return appConfig.absolutePaths.workDir;
	}

	if (appConfig.rootDir) {
		return path.join(appConfig.rootDir, appConfig.workDir ?? DEFAULT_ECOPAGES_WORK_DIR);
	}

	if (appConfig.workDir) {
		return appConfig.workDir;
	}

	return DEFAULT_ECOPAGES_WORK_DIR;
}
