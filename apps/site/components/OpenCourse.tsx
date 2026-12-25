'use client';

import { useEffect, useState } from 'react';

/** Open in YuhShi, keeping the teacher's own code when the reader came by their link (registers/learn.v1.json course.paid.ownLink). */
export function OpenCourse({ href }: { href: string }) {
  const [by, setBy] = useState('');
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('by');
    if (code && /^[a-z0-9]{4,20}$/i.test(code)) setBy(`&by=${code}`);
  }, []);
  return <a className="button primary" href={`${href}${by}`}>Open in YuhShi</a>;
}
