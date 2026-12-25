import { createElement, Fragment } from 'react';
import { Platform } from 'react-native';

/**
 * A yuhshi.com link as words people can choose and copy by hand. It breaks only after a slash, and in a
 * username after a full stop or underscore (rule 13), and on the web
 * the break is the browser's own mark, never an invisible letter: a copied invisible letter would make a dead link.
 * Goes inside a selectable `Text`.
 */
export function LinkWords({ link }: { link: string }) {
  const words = link.replace(/^https:\/\//, '');
  if (Platform.OS !== 'web') return words;
  return (words.match(/[^/]*\/|[^/]+$/g) ?? []).flatMap((part) => (part.startsWith('@') ? (part.match(/[^._]*[._]|[^._]+$/g) ?? [part]) : [part])).map((part, i) => <Fragment key={i}>{i ? createElement('wbr') : null}{part}</Fragment>);
}
