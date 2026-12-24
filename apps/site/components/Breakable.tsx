import { Fragment } from 'react';

/**
 * A technical name (yuh_last_signin, db:outbox) that may wrap on a narrow screen only after "_", ":", ".", "/" or "-",
 * never in the middle of a word. Copying it gives the plain name: <wbr> adds no characters.
 */
export function Breakable({ text }: { text: string }) {
  const parts = text.split(/(?<=[_:./-])/);
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {p}
          {i < parts.length - 1 ? <wbr /> : null}
        </Fragment>
      ))}
    </>
  );
}
