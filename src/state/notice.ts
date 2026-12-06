/**
 * The on-screen notice the shell shows when a notification cannot be shown by the system (no
 * permission, no support). Kept apart from src/state/notify.ts so the entry carries only this
 * signal, not the alerts code (track 1A; docs/design/r4/CONTRATOS.md).
 */
import { signal } from '@preact/signals';

export interface ScreenNotice {
  title: string;
  body: string;
  at: number;
}

export const screenNotice = signal<ScreenNotice | null>(null);
