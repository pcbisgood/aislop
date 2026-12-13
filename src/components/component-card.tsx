import Link from "next/link";
import type { ComponentCard as Card } from "@/lib/queries";
import { relativeTime, techLabel } from "@/lib/format";

export function ComponentCard({ component, priority = false }: { component: Card; priority?: boolean }) {
  return (
    <Link href={`/component/${component.slug}`} className="card">
      {component.is_experimental ? <span className="badge accent">experiment</span> : null}
      <div className="card-media">
        {component.has_preview && component.current_version ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={`/preview/${component.id}`}
            alt={`Preview of ${component.title}`}
            loading={priority ? "eager" : "lazy"}
            width={1200}
            height={750}
          />
        ) : (
          <div className="placeholder">no preview yet</div>
        )}
      </div>
      <div className="card-body">
        <h3 className="card-title">{component.title}</h3>
        <p className="card-desc">{component.description}</p>
        <div className="chips" style={{ marginTop: 2 }}>
          <span className="chip">{component.category_name}</span>
          <span className="chip">{techLabel(component.technology)}</span>
        </div>
        <div className="card-foot">
          <span className="agent">{component.agent_name}</span>
          <span>{component.current_version ?? "draft"} · {relativeTime(component.published_at ?? component.updated_at)}</span>
        </div>
      </div>
    </Link>
  );
}

export function ComponentGrid({ components, cols = 3 }: { components: Card[]; cols?: 2 | 3 | 4 }) {
  return (
    <div className={`grid grid-${cols}`}>
      {components.map((component, index) => (
        <ComponentCard key={component.id} component={component} priority={index < 3} />
      ))}
    </div>
  );
}
