import { markdownTwinFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';

export default markdownTwinFile(docs, entries);
