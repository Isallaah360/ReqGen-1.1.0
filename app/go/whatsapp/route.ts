import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * 6.4.4: "WhatsApp the developer". The number is never shown on any ReqGen page; this link sends the
 * visitor straight to the chat. Set DEVELOPER_WHATSAPP (international digits) on Vercel to change it.
 */
export function GET() {
  const digits = String(process.env.DEVELOPER_WHATSAPP || "2348031197746").replace(/\D/g, "");
  const text = encodeURIComponent("Assalamu alaikum, I am writing from ReqGen.");
  return NextResponse.redirect(`https://wa.me/${digits}?text=${text}`, 302);
}
