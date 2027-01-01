/**
 * Waits `ms`, or rejects as soon as `signal` aborts.
 *
 * Does not rely on n8n helpers: `sleepWithAbort` was removed from n8n-workflow during 2.x and its
 * replacement only exists in later versions. `AbortSignal.timeout` needs an integer delay, and its
 * timer neither keeps the process alive nor needs to be cleared.
 */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		const cancelled = () => reject(new Error('The wait was cancelled.'));
		if (signal?.aborted) {
			cancelled();
			return;
		}
		const timer = AbortSignal.timeout(Math.max(0, Math.ceil(ms)));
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
