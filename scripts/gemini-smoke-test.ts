import mongoose from 'mongoose';

import { env } from '../src/config/env.js';
import { AppError } from '../src/shared/errors/app-error.js';
import { generateLLMText } from '../src/integrations/llm/llm.service.js';

async function main(): Promise<void> {
  try {
    if (!env.MONGODB_URI) {
      throw new Error('MONGODB_URI is not configured');
    }

    console.log('Connecting to MongoDB...');

    await mongoose.connect(env.MONGODB_URI, {
      dbName: env.MONGODB_DB_NAME,
      serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
    });

    console.log('MongoDB connected');
    console.log('Configured LLM provider:', env.LLM_PROVIDER);
    console.log('Generating interview question...');

    const startTime = Date.now();

    const result = await generateLLMText({
      prompt:
        'Generate one intermediate-level React interview question about hooks. Return only the question.',
      systemInstruction:
        'You are an experienced technical interviewer. Be concise and technically accurate.',
    });

    console.log('\nLLM smoke test successful\n');

    console.log(
      JSON.stringify(
        {
          success: true,
          provider: result.provider,
          model: result.model,
          question: result.text,
          usage: result.usage,
          durationMs: Date.now() - startTime,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    if (error instanceof AppError) {
      console.error({
        success: false,
        code: error.code,
        statusCode: error.statusCode,
        message: error.message,
      });
    } else {
      console.error({
        success: false,
        message: 'LLM smoke test failed',
      });
    }

    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

await main();
