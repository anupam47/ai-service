import { readFileSync } from 'node:fs';
import { Router, type Request, type Response } from 'express';
import { deploymentCommitSha, env } from '../config/env.js';

interface PackageMetadata {
  name?: unknown;
  version?: unknown;
}

const packageUrl = new URL('../../package.json', import.meta.url);
const packageMetadata = JSON.parse(readFileSync(packageUrl, 'utf8')) as PackageMetadata;

const applicationVersion =
  typeof packageMetadata.version === 'string' ? packageMetadata.version : 'unknown';

export const versionRouter = Router();

versionRouter.get('/version', (_request: Request, response: Response) => {
  response.status(200).json({
    service: env.SERVICE_NAME,
    version: applicationVersion,
    commit: deploymentCommitSha,
    environment: env.NODE_ENV,
  });
});
