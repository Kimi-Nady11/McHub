import type { ServerBackendAdapter } from './ServerBackendAdapter';
import { DesktopAdapter } from './DesktopAdapter';
import { WebTestAdapter } from './WebTestAdapter';

let singleton: ServerBackendAdapter | null = null;

export function getBackend(): ServerBackendAdapter {
  if (singleton) return singleton;
  const hasElectron = typeof window !== 'undefined' && Boolean((window as unknown as { electronAPI?: { isElectron?: boolean } }).electronAPI?.isElectron);
  singleton = hasElectron ? new DesktopAdapter() : new WebTestAdapter();
  return singleton;
}
