import type { ReactNode } from 'react';
import { LockKeyhole } from 'lucide-react';

/** The one locked-feature banner: lock icon and reason on a single line. */
export function StudioLockNote({ children, status = false }: { children: ReactNode; status?: boolean }) {
  return <p className="studio-navigation-lock-note" role={status ? 'status' : undefined}><LockKeyhole size={16} aria-hidden="true" /><span>{children}</span></p>;
}
