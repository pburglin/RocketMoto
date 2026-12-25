export type OfflineReadiness = 'checking' | 'ready' | 'missing' | 'unsupported' | 'uncontrolled' | 'timeout' | 'unknown';

export function offlineWorkerContainer(): ServiceWorkerContainer | undefined {
  try {
    return typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
  } catch {
    // Access can throw when browser storage is blocked.
    return undefined;
  }
}

export function checkOfflineReadiness(
  workers: Pick<ServiceWorkerContainer, 'controller'> | undefined,
  signal: AbortSignal,
  repair = false,
  timeoutMs = 5000,
): Promise<OfflineReadiness> {
  return new Promise((resolve) => {
    let channel: MessageChannel | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => finish('unknown');
    function finish(result: OfflineReadiness) {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      channel?.port1.close();
      channel?.port2.close();
      resolve(result);
    }

    try {
      if (signal.aborted) return cancel();
      if (!workers || typeof MessageChannel === 'undefined') return finish('unsupported');
      const controller = workers.controller;
      if (!controller) return finish('uncontrolled');
      channel = new MessageChannel();
      signal.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(() => finish('timeout'), timeoutMs);
      channel.port1.onmessageerror = cancel;
      channel.port1.onmessage = ({ data }) => {
        if (data?.type !== 'OFFLINE_STATUS' || typeof data.ready !== 'boolean') return cancel();
        finish(data.ready ? 'ready' : 'missing');
      };
      controller.postMessage(
        repair ? { type: 'GET_OFFLINE_STATUS', repair: true } : { type: 'GET_OFFLINE_STATUS' },
        [channel.port2],
      );
    } catch {
      cancel();
    }
  });
}
