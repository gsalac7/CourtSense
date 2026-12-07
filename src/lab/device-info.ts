// Records what this browser/device can do, so every Lab result is tagged with it.

export interface DeviceInfo {
  userAgent: string;
  platform: string;
  cores: number | null;
  memoryGb: number | null;
  webgpu: boolean;
  gpuAdapter: string | null;
  webcodecsVideo: boolean;
  webcodecsAudio: boolean;
  saveFilePicker: boolean;
  privateFileStorage: boolean;
  timestamp: string;
}

interface GpuLike {
  requestAdapter(): Promise<{ info?: { vendor?: string; architecture?: string; description?: string } } | null>;
}

export async function getDeviceInfo(): Promise<DeviceInfo> {
  const nav = navigator as Navigator & { gpu?: GpuLike; deviceMemory?: number; userAgentData?: { platform?: string } };
  let gpuAdapter: string | null = null;
  if (nav.gpu) {
    try {
      const adapter = await nav.gpu.requestAdapter();
      const info = adapter?.info;
      gpuAdapter = adapter ? [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' / ') || 'available' : null;
    } catch {
      gpuAdapter = null;
    }
  }
  return {
    userAgent: navigator.userAgent,
    platform: nav.userAgentData?.platform ?? navigator.platform,
    cores: navigator.hardwareConcurrency ?? null,
    memoryGb: nav.deviceMemory ?? null,
    webgpu: gpuAdapter !== null,
    gpuAdapter,
    webcodecsVideo: 'VideoDecoder' in window,
    webcodecsAudio: 'AudioDecoder' in window,
    saveFilePicker: 'showSaveFilePicker' in window,
    privateFileStorage: typeof navigator.storage?.getDirectory === 'function',
    timestamp: new Date().toISOString(),
  };
}
