import { createElement, Fragment } from 'react';
import { Platform } from 'react-native';

/**
 * A yuhshi.com link as words people can choose and copy by hand. It breaks only after a slash (rule 13), and on the web
 * the break is the browser's own mark, never an invisible letter: a copied invisible letter would make a dead link.
 * Goes inside a selectable `Text`.
 */
export function LinkWords({ link }: { link: string }) {
  const words = link.replace(/^https:\/\//, '');
  if (Platform.OS !== 'web') return words;
  return (words.match(/[^/]*\/|[^/]+$/g) ?? []).map((part, i) => <Fragment key={i}>{i ? createElement('wbr') : null}{part}</Fragment>);
}
