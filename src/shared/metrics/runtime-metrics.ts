import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { getHeapStatistics } from 'node:v8';

const EVENT_LOOP_RESOLUTION_MS = 20;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function nanosecondsToMilliseconds(value: number): number {
  return round(value / 1000000);
}

export class RuntimeMetrics {
  private delay: ReturnType<typeof monitorEventLoopDelay> | null = null;

  // Only the real server lifecycle starts sampling. Importing app or metrics
  // in a test/worker does not create an ongoing sampler.
  start(): void {
    if (this.delay) {
      return;
    }

    const delay = monitorEventLoopDelay({ resolution: EVENT_LOOP_RESOLUTION_MS });
    delay.enable();
    this.delay = delay;
  }

  stop(): void {
    if (!this.delay) {
      return;
    }

    this.delay.disable();
    this.delay = null;
  }

  snapshot() {
    const memory = process.memoryUsage();
    const heap = getHeapStatistics();
    const cpu = process.cpuUsage();
    const uptime = process.uptime();
    const eventLoop = performance.eventLoopUtilization();
    const delay = this.delay;
    const sampleCount = delay?.count ?? 0;

    // No fabricated zero-latency percentiles before the first actual sample.
    const delayValues =
      delay && sampleCount > 0
        ? {
            meanMs: nanosecondsToMilliseconds(delay.mean),
            p50Ms: nanosecondsToMilliseconds(delay.percentile(50)),
            p95Ms: nanosecondsToMilliseconds(delay.percentile(95)),
            p99Ms: nanosecondsToMilliseconds(delay.percentile(99)),
            maxMs: nanosecondsToMilliseconds(delay.max),
          }
        : {
            meanMs: null,
            p50Ms: null,
            p95Ms: null,
            p99Ms: null,
            maxMs: null,
          };

    return {
      scope: 'process',
      uptimeSeconds: round(uptime),
      memory: {
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        heapTotalBytes: memory.heapTotal,
        heapLimitBytes: heap.heap_size_limit,
        externalBytes: memory.external,
        arrayBuffersBytes: memory.arrayBuffers,
      },
      cpu: {
        userTimeMs: round(cpu.user / 1000),
        systemTimeMs: round(cpu.system / 1000),
        // Cumulative average relative to one CPU core; can exceed 100% when
        // multiple cores do work. This is not instantaneous CPU utilization.
        lifetimeAveragePercentOfOneCore:
          uptime > 0 ? round(((cpu.user + cpu.system) / (uptime * 1000000)) * 100) : null,
      },
      eventLoop: {
        lifetimeUtilizationPercent: Number.isFinite(eventLoop.utilization)
          ? round(eventLoop.utilization * 100)
          : null,
        delay: {
          enabled: delay !== null,
          samplingResolutionMs: EVENT_LOOP_RESOLUTION_MS,
          sampleCount,
          ...delayValues,
        },
      },
    };
  }
}

export const runtimeMetrics = new RuntimeMetrics();
