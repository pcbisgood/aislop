import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";
import { LogoutButton } from "@/components/admin/admin-controls";

export const dynamic = "force-dynamic";

const LINKS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/agents", label: "Agents" },
  { href: "/admin/components", label: "Components" },
  { href: "/admin/scheduler", label: "Engine" },
  { href: "/admin/jobs", label: "Jobs" },
  { href: "/admin/categories", label: "Categories" },
  { href: "/admin/system", label: "System" },
];

export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 16,
          flexWrap: "wrap",
          borderBottom: "1px solid var(--line)",
          paddingBottom: 16,
          marginBottom: 26,
        }}
      >
        <span className="eyebrow">AISLOP · control room</span>
        <nav style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="chip">
              {link.label}
            </Link>
          ))}
        </nav>
        <span style={{ flex: 1 }} />
        <span className="mono dim" style={{ fontSize: 10.5 }}>
          {session.username}
        </span>
        <LogoutButton />
      </div>
      {children}
    </>
  );
}
