import { NextRequest, NextResponse } from "next/server";
import { cookieOptions, identityConfig, sessionCookie, transactionCookie } from "@/services/oidc";
export async function POST(request: NextRequest) {
    try {
        const config = identityConfig();
        if (request.headers.get("origin") !== config.app.origin) return NextResponse.json({ error: "Origin required" }, { status: 403 });
        const response = NextResponse.redirect(new URL("/account", config.app), 303);
        for (const name of [sessionCookie, transactionCookie]) response.cookies.set(name, "", { ...cookieOptions, maxAge: 0 });
        response.headers.set("Cache-Control", "no-store"); return response;
    } catch { return NextResponse.json({ error: "Identity unavailable" }, { status: 503 }); }
}
