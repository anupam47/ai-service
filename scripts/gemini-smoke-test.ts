import mongoose from 'mongoose';

import { env } from '../src/config/env.js';
import { AppError } from '../src/shared/errors/app-error.js';
import { generateGeminiText } from '../src/integrations/llm/providers/gemini.provider.js';

async function main(): Promise<void> {
  try {
    if (!env.GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    if (!env.MONGODB_URI) {
      throw new Error('MONGODB_URI is not configured');
    }

    console.log('Connecting to MongoDB...');

    await mongoose.connect(env.MONGODB_URI, {
      dbName: env.MONGODB_DB_NAME,
      serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
    });

    console.log('MongoDB connected');
    console.log('Gemini model:', env.GEMINI_MODEL);
    console.log('Generating interview question...');

    const startTime = Date.now();

    const result = await generateGeminiText({
      prompt:
        'Generate one intermediate-level React interview question about hooks. Return only the question.',
      systemInstruction:
        'You are an experienced technical interviewer. Be concise and technically accurate.',
    });

    console.log('\nGemini smoke test successful\n');

    console.log(
      JSON.stringify(
        {
          success: true,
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
        message: 'Gemini smoke test failed',
      });
    }

    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

await main();
