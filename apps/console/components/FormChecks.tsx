'use client';

import { useEffect } from 'react';
import { watchForms } from '@yuhshi/registers/form-checks';

/** Every form on every page says under each box what still has to be put right (rule "before-sending"). Shows nothing itself. */
export function FormChecks() {
  useEffect(() => watchForms(document), []);
  return null;
}
