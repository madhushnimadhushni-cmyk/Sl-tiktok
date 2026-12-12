export interface SystemCheckItem {
  id: 'storage' | 'media' | 'feed' | 'auth';
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export function validatePasswordChange(
  newPassword: string,
  confirmPassword?: string
): { valid: boolean; error?: string } {
  const trimmed = newPassword.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a new password.' };
  }
  if (trimmed.length < 6) {
    return { valid: false, error: 'Password must be at least 6 characters.' };
  }
  if (confirmPassword !== undefined && trimmed !== confirmPassword.trim()) {
    return { valid: false, error: 'Passwords do not match.' };
  }
  return { valid: true };
}

export function estimateCacheUsageMb(
  entries: Array<{ key: string; value: string | null | undefined }>,
  extraBytes = 0
): number {
  let totalBytes = Math.max(0, extraBytes);
  for (const item of entries) {
    const keyLen = item.key ? item.key.length * 2 : 0;
    const valLen = item.value ? item.value.length * 2 : 0;
    totalBytes += keyLen + valLen;
  }
  if (totalBytes === 0) return 0;
  const mb = totalBytes / (1024 * 1024);
  return Math.max(0.1, Number(mb.toFixed(1)));
}

export function resolveCameraMicSupport(opts: {
  hasMediaDevices: boolean;
  cameraPermission?: string;
  micPermission?: string;
}): { status: 'pass' | 'warn'; detail: string } {
  if (!opts.hasMediaDevices) {
    return {
      status: 'warn',
      detail: 'Camera/Mic requires HTTPS or supported browser (gallery upload active)',
    };
  }
  if (opts.cameraPermission === 'denied' || opts.micPermission === 'denied') {
    return {
      status: 'warn',
      detail: 'Camera or Mic blocked in browser permissions (gallery upload active)',
    };
  }
  if (opts.cameraPermission === 'granted' && opts.micPermission === 'granted') {
    return { status: 'pass', detail: 'Camera & Microphone permissions granted' };
  }
  return { status: 'pass', detail: 'Camera & Microphone API ready (prompts on record)' };
}

export function summarizeSystemChecks(checks: SystemCheckItem[]): {
  passedCount: number;
  totalCount: number;
  allHealthy: boolean;
  label: string;
} {
  const totalCount = checks.length;
  const passedCount = checks.filter((c) => c.status === 'pass').length;
  const hasFail = checks.some((c) => c.status === 'fail');
  const allHealthy = totalCount > 0 && passedCount === totalCount && !hasFail;
  const label = allHealthy
    ? 'All systems operational'
    : `${passedCount}/${totalCount} checks ready`;
  return { passedCount, totalCount, allHealthy, label };
}
