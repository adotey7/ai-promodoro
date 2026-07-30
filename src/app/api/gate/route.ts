// POST /api/gate — spec 006 F1. Exchanges a Turnstile token for an httpOnly
// `ap_gate` pass cookie. Stateless: nothing is stored server-side (D2).

import { cookies } from "next/headers";
import {
  extractClientIp,
  gateConfig,
  GATE_COOKIE,
  GATE_MAX_AGE_S,
  signGatePass,
  verifyTurnstile,
} from "@/lib/guard";

export async function POST(req: Request) {
  const config = gateConfig();
  if (!config) return Response.json({ error: "gate_not_configured" }, { status: 503 });

  let body: { token?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  const token = typeof body.token === "string" ? body.token : "";
  if (!token || token.length > 4096) return Response.json({ error: "bad_request" }, { status: 400 });

  const ok = await verifyTurnstile(token, config.secretKey, extractClientIp(req));
  if (!ok) return Response.json({ error: "ai_gate_failed" }, { status: 403 });

  const jar = await cookies();
  jar.set(GATE_COOKIE, signGatePass(Date.now(), config.secretKey), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: GATE_MAX_AGE_S,
    secure: process.env.NODE_ENV === "production",
  });
  return Response.json({ ok: true });
}
