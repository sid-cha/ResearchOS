import { currentIdentity } from "@/services/current-identity";
import { identityConfig } from "@/services/oidc";
export default async function AccountPage() {
    const assertion = await currentIdentity();
    let configured = false, register = false;
    try { register = identityConfig().registration; configured = true; } catch { /* disabled */ }
    return <main className="mx-auto max-w-xl px-4 py-8">
        <h1 className="text-3xl font-semibold">Account</h1>
        {assertion ? <><p className="my-4">Local session present. Research and portfolio access also require assigned workspace permissions.</p><form method="post" action="/auth/logout"><button className="rounded border px-4 py-2">Sign out</button></form></> :
            configured ? <div className="my-4 flex flex-wrap gap-4"><a className="underline" href="/auth/login">Sign in</a>{register && <a className="underline" href="/auth/login?register=1">Create account</a>}</div> :
                <p className="my-4">Sign-in is unavailable until an identity provider is configured.</p>}
    </main>;
}
