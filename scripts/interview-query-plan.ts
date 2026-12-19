import mongoose from 'mongoose';

import { env } from '../src/config/env.js';
import { INTERVIEW_COLLECTION_NAME } from '../src/modules/interview/interview.constants.js';
import {
  INTERVIEW_ACTIVE_SORT,
  INTERVIEW_HISTORY_SORT,
  INTERVIEW_SUMMARY_PROJECTION,
} from '../src/modules/interview/interview.queries.js';
import type { InterviewSession } from '../src/modules/interview/interview.types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function collectPlanLabels(value: unknown, stages: Set<string>, indexes: Set<string>): void {
  if (isUnknownArray(value)) {
    for (const entry of value) {
      collectPlanLabels(entry, stages, indexes);
    }
    return;
  }

  if (!isRecord(value)) {
    return;
  }

  if (typeof value.stage === 'string') {
    stages.add(value.stage);
  }

  if (typeof value.indexName === 'string') {
    indexes.add(value.indexName);
  }

  for (const child of Object.values(value)) {
    collectPlanLabels(child, stages, indexes);
  }
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function summarizeExplanation(explanation: unknown): object {
  if (
    !isRecord(explanation) ||
    !isRecord(explanation.queryPlanner) ||
    !isRecord(explanation.queryPlanner.winningPlan) ||
    !isRecord(explanation.executionStats)
  ) {
    throw new Error('Unexpected query-plan response');
  }

  const stages = new Set<string>();
  const indexes = new Set<string>();

  collectPlanLabels(explanation.queryPlanner.winningPlan, stages, indexes);

  const stats = explanation.executionStats;

  return {
    stages: [...stages],
    indexes: [...indexes],
    blockingSort: stages.has('SORT'),
    collectionScan: stages.has('COLLSCAN'),
    returnedDocuments: numberOrNull(stats.nReturned),
    examinedDocuments: numberOrNull(stats.totalDocsExamined),
    examinedKeys: numberOrNull(stats.totalKeysExamined),
    executionTimeMs: numberOrNull(stats.executionTimeMillis),
  };
}

async function main(): Promise<void> {
  if (!env.MONGODB_URI) {
    throw new Error('MongoDB configuration is missing');
  }

  // Separate connection and native collection access: no models, writes,
  // auto-created collections, index builds, index drops, or quota reservations.
  const connection = mongoose.createConnection(env.MONGODB_URI, {
    dbName: env.MONGODB_DB_NAME,
    maxPoolSize: 2,
    minPoolSize: 0,
    autoCreate: false,
    autoIndex: false,
    serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
  });

  try {
    await connection.asPromise();

    if (!connection.db) {
      throw new Error('MongoDB connection unavailable');
    }

    const collection = connection.db.collection<InterviewSession>(INTERVIEW_COLLECTION_NAME);
    const indexes = await collection.indexes();

    // Output only index names; never serialize filters, documents or credentials.
    const indexNames = indexes.map((index) => index.name);

    const expectedIndexes = [
      'interview_user_history_sort_idx',
      'interview_user_status_history_sort_idx',
      'interview_user_status_updated_sort_idx',
    ];

    console.log(
      JSON.stringify(
        {
          indexes: indexNames,
          missingOptimizedIndexes: expectedIndexes.filter((name) => !indexNames.includes(name)),
        },
        null,
        2,
      ),
    );

    // Select one existing owner for a bounded diagnostic. Do not report their ID.
    const sample = await collection.findOne({}, { projection: { userId: 1 }, maxTimeMS: 1500 });

    if (!sample) {
      console.log('No interview sessions available for a representative query plan.');
      return;
    }

    const queries: {
      operation: string;
      filter: Pick<InterviewSession, 'userId'> & Partial<Pick<InterviewSession, 'status'>>;
      sort: typeof INTERVIEW_HISTORY_SORT | typeof INTERVIEW_ACTIVE_SORT;
    }[] = [
      {
        operation: 'history',
        filter: { userId: sample.userId },
        sort: INTERVIEW_HISTORY_SORT,
      },
      {
        operation: 'history_status_filtered',
        filter: { userId: sample.userId, status: 'in_progress' },
        sort: INTERVIEW_HISTORY_SORT,
      },
      {
        operation: 'active_interviews',
        filter: { userId: sample.userId, status: 'in_progress' },
        sort: INTERVIEW_ACTIVE_SORT,
      },
    ];

    for (const query of queries) {
      const explanation: unknown = await collection
        .find(query.filter, { projection: INTERVIEW_SUMMARY_PROJECTION })
        .sort(query.sort)
        .limit(10)
        .maxTimeMS(1500)
        .explain('executionStats');

      console.log(
        JSON.stringify(
          { operation: query.operation, ...summarizeExplanation(explanation) },
          null,
          2,
        ),
      );
    }
  } finally {
    await connection.close();
  }
}

try {
  await main();
} catch {
  console.error(
    'Interview query-plan diagnostic failed. No writes or index changes were requested.',
  );
  process.exitCode = 1;
}
