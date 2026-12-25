import { trail } from '@yuhshi/registers';

/** The breadcrumb trail from the breadcrumb register (search visibility framework, section 2). */
export function Breadcrumbs({ pageId, lang, inside }: { pageId: string; lang: string; /** The name of the one thing inside the page. */ inside?: string }) {
  const crumbs = [...trail(pageId, lang), ...(inside ? [{ id: 'inside', label: inside, href: '' }] : [])];
  return (
    <nav aria-label="Breadcrumb" className="crumbs">
      <ol>
        {crumbs.map((c, i) => (
          <li key={c.id}>{i < crumbs.length - 1 ? <a href={c.href}>{c.label}</a> : <span aria-current="page"><bdi>{c.label}</bdi></span>}</li>
        ))}
      </ol>
    </nav>
  );
}
