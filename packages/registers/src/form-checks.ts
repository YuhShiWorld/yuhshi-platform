/// <reference lib="dom" />
// Before a form is sent (rule "before-sending"), for every ordinary web form on yuhshi.com and in the Console at once: the
// browser finds what isn't right yet, and YuhShi says it under the box, in the same words everywhere, instead of the browser's
// own bubble that is gone after a moment. A form needs only its ordinary `required`, `type` and limits. Without scripts the
// browser's own checks do it.

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Wrong = Pick<ValidityState, 'valueMissing' | 'typeMismatch' | 'tooShort' | 'tooLong' | 'patternMismatch' | 'rangeUnderflow' | 'rangeOverflow' | 'stepMismatch' | 'badInput'>;

/** What to do about one box, in one short sentence. */
export function fixFor(kind: string, wrong: Partial<Wrong>, of: { min?: string; max?: string; minLength?: number; length?: number; title?: string } = {}): string {
  if (wrong.valueMissing) return kind === 'checkbox' ? 'Tick this to go on.' : kind === 'select' || kind === 'radio' ? 'Choose one.' : kind === 'date' || kind === 'datetime-local' ? 'Choose a date.' : kind === 'email' ? 'Write your email address.' : kind === 'file' ? 'Choose a file.' : 'Fill this in.';
  if (wrong.typeMismatch) return kind === 'email' ? 'Write the whole address, like amara@example.com.' : 'Write the whole web address, starting with https://';
  if (wrong.tooShort) return `Write at least ${of.minLength} letters. There are ${of.length} now.`;
  if (wrong.tooLong) return 'Make this a little shorter.';
  if (wrong.patternMismatch) return of.title || 'Check how this is written.';
  if (wrong.rangeUnderflow) return kind === 'number' ? `Write ${of.min} or more.` : 'Choose a later one.';
  if (wrong.rangeOverflow) return kind === 'number' ? `Write ${of.max} or less.` : 'Choose an earlier one.';
  if (wrong.badInput || wrong.stepMismatch) return kind === 'number' ? 'Write a number.' : 'Check how this is written.';
  return 'Check this.';
}

const kindOf = (f: Field) => (f.tagName === 'SELECT' ? 'select' : f.tagName === 'TEXTAREA' ? 'text' : (f as HTMLInputElement).type);
let made = 0;

/** Starts it on a page. Returns how to stop it. */
export function watchForms(doc: Document): () => void {
  const notes = new Map<Field, HTMLElement>();
  let first: Field | null = null;

  const clear = (f: Field) => {
    const note = notes.get(f);
    if (!note) return;
    notes.delete(f);
    const left = (f.getAttribute('aria-describedby') ?? '').split(' ').filter((x) => x && x !== note.id).join(' ');
    if (left) f.setAttribute('aria-describedby', left);
    else f.removeAttribute('aria-describedby');
    f.removeAttribute('aria-invalid');
    note.remove();
  };

  const onInvalid = (e: Event) => {
    const f = e.target as Field;
    if (!f.form) return;
    e.preventDefault();
    clear(f);
    const note = doc.createElement('p');
    note.className = 'error form-need';
    note.id = `need-${++made}`;
    const input = f as HTMLInputElement;
    note.textContent = fixFor(kindOf(f), f.validity, { min: input.min, max: input.max, minLength: input.minLength, length: f.value.length, title: f.title });
    // Under the box's own field, or under the line of a tick box.
    const place = f.closest('label') ?? (f.closest('.field') ? null : f);
    if (place) place.after(note);
    else f.closest('.field')!.append(note);
    f.setAttribute('aria-invalid', 'true');
    f.setAttribute('aria-describedby', [f.getAttribute('aria-describedby'), note.id].filter(Boolean).join(' '));
    notes.set(f, note);
    // The person is taken to the first one, once, and hears what to do.
    if (!first) {
      first = f;
      // After the browser has looked at every box: it asks them one at a time.
      setTimeout(() => {
        first?.scrollIntoView({ block: 'center' });
        first?.focus({ preventScroll: true });
        first = null;
      }, 0);
    }
  };
  // The note goes as soon as the box is right.
  const onChange = (e: Event) => {
    const f = e.target as Field;
    if (notes.has(f) && f.validity.valid) clear(f);
  };

  doc.addEventListener('invalid', onInvalid, true);
  doc.addEventListener('input', onChange, true);
  doc.addEventListener('change', onChange, true);
  return () => {
    doc.removeEventListener('invalid', onInvalid, true);
    doc.removeEventListener('input', onChange, true);
    doc.removeEventListener('change', onChange, true);
    for (const f of [...notes.keys()]) clear(f);
  };
}
