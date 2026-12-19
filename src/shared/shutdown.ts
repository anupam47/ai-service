// Only the HTTP server operations needed for graceful draining.
export interface DrainableServer {
  readonly listening: boolean;
  close(callback: (error?: Error) => void): unknown;
  closeAllConnections(): void;
}

export interface ShutdownCallbacks {
  onError(stage: 'http' | 'database', error: unknown): void;
  onForcedConnectionsClose(): void;
}

function drainHttp(
  server: DrainableServer | null,
  callbacks: ShutdownCallbacks,
  timeoutMs: number,
): Promise<boolean> {
  if (!server?.listening) {
    return Promise.resolve(true);
  }

  return new Promise<boolean>((resolve) => {
    let forced = false;

    const timeout = setTimeout(() => {
      forced = true;
      callbacks.onForcedConnectionsClose();

      try {
        server.closeAllConnections();
      } catch (error) {
        callbacks.onError('http', error);
      }
    }, timeoutMs);

    try {
      server.close((error) => {
        clearTimeout(timeout);

        if (error) {
          callbacks.onError('http', error);
        }

        resolve(!error && !forced);
      });
    } catch (error) {
      clearTimeout(timeout);
      callbacks.onError('http', error);
      resolve(false);
    }
  });
}

// The bootstrap owns the independent hard process-exit deadline.
export async function drainServerAndCloseDatabase(
  server: DrainableServer | null,
  closeDatabase: () => Promise<void>,
  callbacks: ShutdownCallbacks,
  httpTimeoutMs = 10000,
): Promise<boolean> {
  const httpClosedCleanly = await drainHttp(server, callbacks, httpTimeoutMs);

  try {
    await closeDatabase();
    return httpClosedCleanly;
  } catch (error) {
    callbacks.onError('database', error);
    return false;
  }
}
