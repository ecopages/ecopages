import { homeTwinFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/wiki';
import { docs } from '@/docs.config';

export default homeTwinFile(docs, entries);
