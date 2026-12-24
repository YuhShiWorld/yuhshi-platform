'use client';

import { useId, useState } from 'react';
import { CountryFlag, loadFlagsSoon } from './CountryFlag';

/** Whose prices to show. It is sent when the button is pressed, and works without scripts. */
export function PriceCountry({ countries, chosen }: { countries: Array<{ code: string; name: string }>; chosen: string | null }) {
  const id = useId();
  const [code, setCode] = useState(chosen ?? '');
  return (
    <>
      <div className="field">
        <label htmlFor={id}>Your country</label>
        <div className={code ? 'select-flag chosen' : 'select-flag'}>
          {code ? <CountryFlag code={code} /> : null}
          <select id={id} name="country" value={code} onPointerDown={loadFlagsSoon} onFocus={loadFlagsSoon} onChange={(e) => setCode(e.currentTarget.value)}>
            <option value="">Not chosen</option>
            {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <button type="submit" className="primary">Show prices</button>
    </>
  );
}
