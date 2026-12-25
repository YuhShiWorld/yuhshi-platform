'use client';

import styles from './certificate.module.css';

/** Prints this page, or saves it as a PDF, with the browser's own window. */
export function PrintButton() {
  return <button type="button" className={`button secondary ${styles.print}`} onClick={() => window.print()}>Print or save</button>;
}
