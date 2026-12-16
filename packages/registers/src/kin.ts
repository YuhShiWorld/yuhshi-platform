// YuhKin (MVP2; owner 2026-12-16; registers/kin.v1.json): worldwide interest groups, distinct from YuhSpace.
import kinRegister from '../../../registers/kin.v1.json';
import meetRegister from '../../../registers/meet.v1.json';

export const kin = kinRegister;

/** The interests every YuhKin core group stands for, in YuhInterests' order. */
export const kinInterests: readonly string[] = meetRegister.interests.map((i) => i.id);

/** The core group of an interest: one per interest, the same id everywhere. */
export const coreKinId = (interest: string) => `kin_${interest}`;

/** The YuhEvents topics shown in an interest's group. */
export function kinEventTopics(interest: string): readonly string[] {
  return (kinRegister.eventTopics as Record<string, string[]>)[interest] ?? [];
}
