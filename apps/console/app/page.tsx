import { Console } from '../components/Console';

// Never cached anywhere: Next.js then sends Cache-Control: no-store for this staff page.
export const dynamic = 'force-dynamic';

export default function Page() {
  return <Console />;
}
