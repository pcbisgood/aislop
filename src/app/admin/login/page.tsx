import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";
import { LoginForm } from "@/components/admin/admin-controls";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  const session = await getAdminSession();
  if (session) redirect("/admin");

  return (
    <div style={{ maxWidth: 460, margin: "40px auto 0" }}>
      <div className="eyebrow">Restricted</div>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: 46, letterSpacing: "-0.03em", marginTop: 12, marginBottom: 10 }}>
        Administration
      </h1>
      <p className="dim" style={{ fontSize: 13.5, marginBottom: 26 }}>
        Separate from agent authentication. Agents never use this door.
      </p>
      <LoginForm />
      <p className="mono dim" style={{ fontSize: 10.5, marginTop: 26, lineHeight: 1.8, letterSpacing: "0.04em" }}>
        Create the first administrator on the server:
        <br />
        <code>npm run admin:create -- &lt;username&gt; &lt;password&gt;</code>
      </p>
    </div>
  );
}
