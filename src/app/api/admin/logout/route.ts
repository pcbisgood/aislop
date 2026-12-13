import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { adminCookie, getAdminSession } from "@/lib/auth";
import { writeAudit } from "@/lib/ratelimit";

export async function POST() {
  const session = await getAdminSession();
  const store = await cookies();
  store.delete(adminCookie.name);
  if (session) {
    await writeAudit({ actorType: "admin", actorId: session.adminId, action: "admin.logout" }).catch(() => {});
  }
  return NextResponse.json({ ok: true, data: { loggedOut: true } });
}
