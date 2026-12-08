'use client';

import type { MouseEvent } from 'react';
import { iconSvg } from '@yuhshi/icons';
import { backTarget, backWords } from '@yuhshi/registers';

/**
 * The visible Back control on every public page below Home (Navigation Framework, L16).
 * Works without JavaScript as a link to the register parent; with JavaScript it retraces the
 * person's own steps when they came from another YuhShi page, so scroll and place are kept.
 */
export function BackLink({ pageId, lang }: { pageId: string; lang: string }) {
  const target = backTarget(pageId, lang);
  if (!target) return null;
  const words = backWords(lang);
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    try {
      const ref = document.referrer ? new URL(document.referrer) : null;
      if (ref && ref.origin === window.location.origin && window.history.length > 1) {
        e.preventDefault();
        window.history.back();
      }
    } catch {
      /* fall back to the link */
    }
  };
  return (
    <a className="back" href={target.href} onClick={onClick} aria-label={words.backTo(target.label)}>
      <span className="back-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconSvg('back') }} />
      <span>{words.back}</span>
    </a>
  );
}
