import { NextRequest, NextResponse } from "next/server";
import { beginIdentity, cookieOptions, identityConfig, transactionCookie } from "@/services/oidc";
export async function GET(request: NextRequest) {
    try {
        const config = identityConfig();
        const result = await beginIdentity(config, request.nextUrl.searchParams.get("register") === "1");
        const response = NextResponse.redirect(result.url);
        response.cookies.set(transactionCookie, result.cookie, { ...cookieOptions, maxAge: 600 });
        response.headers.set("Cache-Control", "no-store"); return response;
    } catch { return NextResponse.json({ error: "Identity provider is not configured or registration is disabled." }, { status: 503, headers: { "Cache-Control": "no-store" } }); }
}
