import { Buffer } from 'buffer';

const globalScope = globalThis as typeof globalThis & { Buffer?: typeof Buffer };
if (!globalScope.Buffer) {
  globalScope.Buffer = Buffer;
}
if (typeof window !== 'undefined') {
  const winScope = window as Window & { Buffer?: typeof Buffer };
  if (!winScope.Buffer) {
    winScope.Buffer = Buffer;
  }
}
