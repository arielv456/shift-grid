// The phone's piece and the desktop's piece of one place on the page: both are rendered and CSS
// shows the one that fits, so a resize never re-mounts a listener. The hidden one is out of the
// accessibility tree (display: none).
import type { ReactNode } from 'react';
import styles from './byScreen.module.css';

export function ByScreen({ phone, desktop }: { phone: ReactNode; desktop: ReactNode }): ReactNode {
  return (
    <>
      <div className={styles.desktopOnly}>{desktop}</div>
      <div className={styles.mobileOnly}>{phone}</div>
    </>
  );
}
