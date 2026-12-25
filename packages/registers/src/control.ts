import register from '../../../registers/control.v1.json';

/** The staff page with growth, costs and safety, and what each country's Free members cost (registers/control.v1.json). */
export const control = register;
export type CostThing = 'video' | 'kept' | 'translate' | 'texts' | 'emails' | 'age';
export const isCostThing = (id: unknown): id is CostThing => register.things.some((t) => t.id === id);

/** What a country may cost in a month, in US dollars. */
export const budgetFor = (freePeople: number, usdPerPerson: number): number => Math.max(register.budget.atLeastUsd, freePeople * usdPerPerson);
/** Which step of the safety net this cost asks for: 0 is none. */
export const stepFor = (cost: number, budget: number): number => register.net.steps.filter((s) => cost > budget * s.from).length;
/** How many characters a Free member can still have translated in the cloud each day; null is no limit. */
export const charactersADay = (step: number): number | null => register.net.steps[step - 1]?.charactersADay ?? null;
export type BudgetState = 'fine' | 'near' | 'over';
export const budgetState = (cost: number, budget: number): BudgetState => (cost > budget ? 'over' : cost >= budget * register.budget.nearFrom ? 'near' : 'fine');
