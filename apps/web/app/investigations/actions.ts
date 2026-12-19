"use server";
import { currentIdentity } from "@/services/current-identity";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isCaseId } from "@/services/investigations";
import { openPrivateResearch } from "@/services/private-research";

export async function editInvestigation(form: FormData) {
    const id = form.get("id"), revision = form.get("expectedRevision"), action = form.get("operation");
    if (typeof id !== "string" || !isCaseId(id)) redirect("/investigations");
    const destination = "/investigations?" + new URLSearchParams({ id });
    if (typeof revision !== "string" || !/^[1-9][0-9]{0,14}$/.test(revision) ||
        (action !== "update" && action !== "note" && action !== "evidence")) redirect(destination + "&edit=invalid");
    const requestHeaders = await headers();
    if (requestHeaders.get("sec-fetch-site") === "cross-site") redirect(destination + "&edit=forbidden");
    const access = await openPrivateResearch(await currentIdentity(), "investigation-edit");
    if (access.status !== "ok") redirect(destination + "&edit=" + access.status);
    const fields = action === "update" ? ["status", "priority", "summary"] :
        action === "note" ? ["body"] : ["label", "url"];
    const input: Record<string, unknown> = { action, expectedRevision: Number(revision) };
    for (const field of fields) {
        const value = form.get(field);
        if (typeof value !== "string") redirect(destination + "&edit=invalid");
        input[field] = value;
    }
    const result = await access.request(new URLSearchParams({ id }), input);
    redirect(destination + "&edit=" + result.status);
}
