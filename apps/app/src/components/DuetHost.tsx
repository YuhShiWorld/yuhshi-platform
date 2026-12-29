/** Listens for a YuhDuet to record; the recorder is a part (DuetRecorder.tsx). */
import { Suspense, useEffect, useState } from 'react';
import { onDuet } from '../duet-bus';
import { part } from '../part';

const Recorder = part('DuetRecorder.Recorder', () => import('./DuetRecorder').then((m) => m.Recorder), { over: true });

export function DuetHost() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => onDuet(setId), []);
  return id ? <Suspense fallback={null}><Recorder key={id} id={id} onClose={() => setId(null)} /></Suspense> : null;
}
