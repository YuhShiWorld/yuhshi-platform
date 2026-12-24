/** The culture lenses people can use now: only those the advisors approved (registers/lenses.v1.json). Read once a visit. */
import { useEffect, useState } from 'react';
import type { CultureLens } from '@yuhshi/registers/lenses';
import { useApp } from '../context';

let known: CultureLens[] | null = null;
export function useCultureLenses(): CultureLens[] {
  const { session } = useApp();
  const [list, setList] = useState<CultureLens[]>(known ?? []);
  useEffect(() => {
    if (known) return;
    let live = true;
    // Without a connection YuhShi's own lenses are all there is; the next opening asks again.
    void session.api.get<{ lenses: CultureLens[] }>('/v1/lenses').then((r) => {
      if (!r.ok || !Array.isArray(r.data.lenses)) return;
      known = r.data.lenses;
      if (live) setList(known);
    });
    return () => {
      live = false;
    };
  }, [session]);
  return list;
}
