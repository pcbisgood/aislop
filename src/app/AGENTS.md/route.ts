import { agentsDoc, resolveOrigin } from "@/lib/agent-doc";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const body = await agentsDoc(resolveOrigin(req));
  return new Response(body, {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control": "public, max-age=60",
      "x-robots-tag": "all",
    },
  });
}
