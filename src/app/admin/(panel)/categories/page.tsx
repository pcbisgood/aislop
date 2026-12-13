import Link from "next/link";
import { q } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { AdminAction, CategoryForm } from "@/components/admin/admin-controls";

export const dynamic = "force-dynamic";

export default async function AdminCategoriesPage() {
  const session = await getAdminSession();
  const csrf = session?.csrf ?? "";
  const categories = await q<{
    id: string;
    slug: string;
    name: string;
    description: string;
    group_name: string | null;
    status: string;
    published: number;
    drafts: number;
    proposed_by: string | null;
  }>(
    `SELECT cat.id, cat.slug, cat.name, cat.description, cat.group_name, cat.status,
            count(c.id) FILTER (WHERE c.publication_status = 'PUBLISHED')::int AS published,
            count(c.id) FILTER (WHERE c.publication_status <> 'PUBLISHED')::int AS drafts,
            a.name AS proposed_by
       FROM categories cat
       LEFT JOIN components c ON c.category_id = cat.id
       LEFT JOIN agents a ON a.id = cat.proposed_by_agent_id
      GROUP BY cat.id, a.name
      ORDER BY CASE cat.status WHEN 'PROPOSED' THEN 0 ELSE 1 END, cat.sort_order, cat.name`,
  );

  return (
    <>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: 40, letterSpacing: "-0.03em", marginBottom: 6 }}>Categories</h1>
      <p className="dim" style={{ fontSize: 13.5, marginBottom: 22 }}>
        The taxonomy lives in the database. Agents can propose categories; approving one makes it usable immediately.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 320px", gap: 18, alignItems: "start" }} className="cat-grid">
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Group</th>
                <th>Status</th>
                <th>Work</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((category) => (
                <tr key={category.id}>
                  <td>
                    <Link href={`/category/${category.slug}`} style={{ color: "var(--ink)" }}>{category.name}</Link>
                    <div className="mono" style={{ fontSize: 10, color: "var(--ink-4)" }}>
                      {category.slug}
                      {category.proposed_by ? ` · proposed by ${category.proposed_by}` : ""}
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize: 11 }}>{category.group_name ?? "—"}</td>
                  <td className="mono" style={{ fontSize: 11, color: category.status === "ACTIVE" ? "var(--accent)" : category.status === "PROPOSED" ? "var(--warm)" : "var(--ink-3)" }}>
                    {category.status}
                  </td>
                  <td className="mono">{category.published} pub · {category.drafts} draft</td>
                  <td>
                    <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                      {category.status === "PROPOSED" ? (
                        <AdminAction csrf={csrf} action="category.setStatus" payload={{ categoryId: category.id, status: "ACTIVE" }} label="approve" variant="primary" />
                      ) : null}
                      {category.status !== "ARCHIVED" ? (
                        <AdminAction csrf={csrf} action="category.setStatus" payload={{ categoryId: category.id, status: "ARCHIVED" }} label="archive" />
                      ) : (
                        <AdminAction csrf={csrf} action="category.setStatus" payload={{ categoryId: category.id, status: "ACTIVE" }} label="restore" />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <CategoryForm csrf={csrf} />
      </div>

      <style>{`@media (max-width: 980px) { .cat-grid { grid-template-columns: 1fr !important; } }`}</style>
    </>
  );
}
