const MAX_DELAY_MS = 2_147_483_647;

/**
 * Waits `ms`, or rejects as soon as `signal` aborts.
 *
 * Does not rely on n8n helpers: `sleepWithAbort` was removed in n8n-workflow 2.34 and its
 * replacement only exists in later versions. `AbortSignal.timeout` needs an integer delay. Its timer
 * does not keep the process alive, and after a cancellation it is left to the garbage collector.
 */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		const cancelled = () => reject(new Error('The wait was cancelled.'));
		if (signal?.aborted) {
			cancelled();
			return;
		}
		const timer = AbortSignal.timeout(Math.min(MAX_DELAY_MS, Math.max(0, Math.ceil(ms))));
		const onTimeout = () => {
			signal?.removeEventListener('abort', onCancel);
			resolve();
		};
		const onCancel = () => {
			timer.removeEventListener('abort', onTimeout);
			cancelled();
		};
		timer.addEventListener('abort', onTimeout, { once: true });
		signal?.addEventListener('abort', onCancel, { once: true });
	});
}
