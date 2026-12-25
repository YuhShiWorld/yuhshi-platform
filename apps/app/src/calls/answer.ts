/** A call answered or declined on its alert (NOTICE; apps/api/src/modules/ring.ts): `IncomingCalls` takes it from here. */
import { useEffect } from 'react';

let take: ((id: string) => void) | null = null;
let left: string | null = null;
/** Answer was pressed on the alert: that call is answered as soon as YuhShi stands. */
export function answerCall(id: string): void {
  if (take) take(id);
  else left = id;
}
export function useAnswer(f: (id: string) => void): void {
  useEffect(() => {
    take = f;
    if (left) {
      const id = left;
      left = null;
      f(id);
    }
    return () => {
      take = null;
    };
  }, [f]);
}
/** A YuhGo between two, or a G-YuhGo's room. */
export const isRoom = (id: string): boolean => id.startsWith('rom_');
export const declinePath = (id: string): string => (isRoom(id) ? `/v1/go/rooms/${encodeURIComponent(id)}/decline` : `/v1/now/calls/${encodeURIComponent(id)}/decline`);
