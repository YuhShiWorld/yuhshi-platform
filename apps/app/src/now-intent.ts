/**
 * Live direct start (owner, 2026-12-10): Meet someone now in the ＋ Create Live sheet starts matching straight away.
 * The sheet leaves a one-shot request here; the YuhNow screen takes it once it knows the person may start (age
 * checked, YuhNow open in their country, introduction seen). The server still decides whether matching may start.
 */
let pending = false;

export function askToStartNow(): void {
  pending = true;
}

/** True once per request; clears it either way so an old tap never starts a later visit. */
export function takeStartNow(): boolean {
  const asked = pending;
  pending = false;
  return asked;
}
