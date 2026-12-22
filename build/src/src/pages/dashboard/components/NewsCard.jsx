import { useEffect, useState } from "react";
import Button from "components/ui/Button";
import { loadNews } from "../newsApi";
import { NEWSLETTER_URL, isNewsVisible, readDismissedNews, dismissNews } from "../news";

/**
 * "News from AVADO": the one item AVADO currently has for box owners, until
 * the owner closes it with "Got it". Renders nothing while it loads and
 * nothing when there is no item for this box, so Home never waits on it or
 * breaks because of it.
 *
 * The title and body come from the network and are rendered as plain text.
 *
 * @param {object} stats getStats, for items meant only for some boxes
 */
export default function NewsCard({ stats, loadImpl = loadNews }) {
  const [item, setItem] = useState(null);
  const [dismissed, setDismissed] = useState(readDismissedNews);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => loadImpl())
      .then(news => {
        if (!cancelled) setItem(news || null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loadImpl]);

  if (!isNewsVisible(item, { stats, dismissed })) return null;

  const onDismiss = () => {
    dismissNews(item.id);
    setDismissed(readDismissedNews().concat(item.id));
  };

  return (
    <section aria-labelledby="news-label" className="flex flex-col gap-2 border-t border-border pt-5 text-sm">
      <p id="news-label" className="mb-0 text-[0.8125rem] text-fg-muted">News from AVADO</p>
      <h2 className="mb-0 break-words text-base font-semibold leading-snug text-fg">{item.title}</h2>
      <p className="mb-0 whitespace-pre-line break-words text-fg-muted">{item.body}</p>
      {item.link && (
        <a href={item.link.url} target="_blank" rel="noopener noreferrer" className="self-start font-semibold text-accent hover:underline">
          {item.link.label}
        </a>
      )}
      <Button size="sm" variant="secondary" className="mt-2 self-start" onClick={onDismiss}>
        Got it
      </Button>
      <a href={NEWSLETTER_URL} target="_blank" rel="noopener noreferrer" className="mt-1 self-start text-[0.8125rem] text-fg-muted hover:text-fg hover:underline">
        Get important AVADO news by email
      </a>
    </section>
  );
}
