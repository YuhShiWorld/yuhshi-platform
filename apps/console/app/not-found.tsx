import Link from 'next/link';

export const metadata = { robots: { index: false, follow: false } };

/** No dead ends (L16): a wrong address inside the console always leads back to Connections. */
export default function NotFound() {
  return (
    <main className="gate">
      <h1>This page is not here</h1>
      <p className="muted">The address may be old or mistyped.</p>
      <Link className="button primary" href="/">
        Back to Connections
      </Link>
    </main>
  );
}
