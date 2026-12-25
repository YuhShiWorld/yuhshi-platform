import { Fragment } from 'react';
import styles from './developers.module.css';

/** Code that wraps on small screens only where it reads well. The places to break are not characters, so what is copied is exactly the code. */
export function Code({ children }: { children: string }) {
  const bits = children.split(/(?<=[/_.:=-])(?=[^\s/])|(?<=[A-Za-z0-9]{8})(?=[A-Za-z0-9]{6})(?<=\d[A-Za-z0-9]{0,7})/);
  return <pre className={styles.code}><code>{bits.map((b, i) => <Fragment key={i}>{i ? <wbr /> : null}{b}</Fragment>)}</code></pre>;
}
