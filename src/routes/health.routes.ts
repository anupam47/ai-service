import { Router, type Request, type Response } from 'express';
import { env } from '../config/env.js';

export const healthRouter = Router();

healthRouter.get('/health', (_request: Request, response: Response) => {
  response.status(200).json({
    success: true,
    service: env.SERVICE_NAME,
    status: 'healthy',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});
