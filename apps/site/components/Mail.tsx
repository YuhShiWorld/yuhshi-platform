import { Fragment } from 'react';
import { mailbox } from '../lib/company';

/** One of the company's addresses, from the contacts register; nothing while its mailbox isn't in use. */
export function Mail({ id, subject, button = false, children }: { id: string; subject?: string; button?: boolean; children?: string }) {
  const to = mailbox(id);
  if (!to) return null;
  const url = `mailto:${to}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`;
  return <a href={url} {...(button ? { className: 'button primary' } : {})}>{children ?? to.split(/(?<=@)/).map((x) => <Fragment key={x}>{x}<wbr /></Fragment>)}</a>;
}
