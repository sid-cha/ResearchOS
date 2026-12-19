"use server";
import { currentIdentity } from "@/services/current-identity";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { openPrivateResearch } from "@/services/private-research";

export async function changeOperation(form: FormData) {
    const action = form.get("operation"), id = form.get("id");
    const destination = action === "acknowledge" || action === "resolve" || action === "open-case" ? "/alerts" : "/monitoring";
    const done = (status: string): never => redirect(destination + "?" + new URLSearchParams({
        ...(destination === "/alerts" && typeof id === "string" ? { id } : {}),
        outcome: status,
    }));
    if (typeof id !== "string" || !id.length || id.length > 64 ||
        typeof action !== "string" || !["acknowledge", "resolve", "open-case", "schedule", "pause", "resume", "cancel-job"].includes(action)) {
        return done("invalid");
    }
    if ((await headers()).get("sec-fetch-site") === "cross-site") return done("forbidden");
    const access = await openPrivateResearch(await currentIdentity(), "research-operations", true);
    if (access.status !== "ok") return done(access.status);
    const body: Record<string, unknown> = { action, id };
    if (action === "schedule") body.intervalMinutes = Number(form.get("intervalMinutes"));
    if (action === "acknowledge" || action === "resolve") body.expectedRevision = Number(form.get("revision"));
    const result = await access.request(new URLSearchParams(), body);
    if (action === "open-case" && result.status === "ok") {
        const caseId = (result.body as { result?: { id?: string } }).result?.id;
        if (caseId && /^CASE-[a-f0-9-]{36}$/.test(caseId)) {
            redirect("/investigations?" + new URLSearchParams({ id: caseId, alert: id }));
        }
    }
    return done(result.status);
}
