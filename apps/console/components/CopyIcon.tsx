'use client';
/** Copying in the Console: YuhShi's own copy icon, never a word button (rule "show-hide"). It turns into a tick when done. */
import { useEffect, useRef, useState } from 'react';
import { iconSvg } from '@yuhshi/icons';
import { promptMs } from '@yuhshi/tokens';

const plain = (name: 'copy' | 'check') => iconSvg(name).replace(/ role="img" aria-label="[^"]*"/, '').replace(/<title>.*?<\/title>/, '');

export function CopyIcon({ label, value, onCopied, onCant }: { label: string; value: string; onCopied: () => void; onCant: () => void }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return onCant();
    }
    setDone(true);
    onCopied();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), promptMs);
  };
  return <button type="button" className={`copy-icon${done ? ' done' : ''}`} aria-label={label} title={label} onClick={() => void copy()} dangerouslySetInnerHTML={{ __html: plain(done ? 'check' : 'copy') }} />;
}
