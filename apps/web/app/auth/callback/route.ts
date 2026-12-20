import { NextRequest, NextResponse } from "next/server";
import { completeIdentity, cookieOptions, identityConfig, sessionCookie, transactionCookie } from "@/services/oidc";
import { provisionConfiguredProfile } from "@/services/user-profile";
export async function GET(request: NextRequest) {
    let response: NextResponse;
    try {
        const config = identityConfig(), params = request.nextUrl.searchParams;
        if (params.getAll("code").length !== 1 || params.getAll("state").length !== 1 || params.has("error")) throw Error("Invalid callback");
        const result = await completeIdentity(config, request.cookies.get(transactionCookie)?.value ?? "", params.get("code")!, params.get("state")!);
        await provisionConfiguredProfile(result.principal);
        response = NextResponse.redirect(new URL("/account", config.app));
        response.cookies.set(sessionCookie, result.session, { ...cookieOptions, maxAge: result.seconds });
    } catch {
        response = NextResponse.json({ error: "Sign-in could not be completed. Restart the sign-in flow." }, { status: 400 });
    }
    response.cookies.set(transactionCookie, "", { ...cookieOptions, maxAge: 0 });
    response.headers.set("Cache-Control", "no-store"); return response;
}
