"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentIdentity } from "@/services/current-identity";
import { openPrivateResearch } from "@/services/private-research";
export async function recordPortfolio(form: FormData) {
    if ((await headers()).get("sec-fetch-site") === "cross-site") redirect("/portfolio?outcome=forbidden");
    const access = await openPrivateResearch(await currentIdentity(), "portfolio", true);
    if (access.status !== "ok") redirect("/portfolio?outcome=" + access.status);
    const date = form.get("date"), type = form.get("type"), id = form.get("id");
    const expectedRevision = Number(form.get("revision"));
    const transaction = type === "DEPOSIT" || type === "WITHDRAW" ? {date,type,amountCents:Number(form.get("amountCents"))} :
        {date,type,symbol:form.get("symbol"),shares:Number(form.get("shares")),priceCents:Number(form.get("priceCents")),feeCents:Number(form.get("feeCents"))};
    const result = await access.request(new URLSearchParams(),{id,expectedRevision,transaction});
    redirect("/portfolio?outcome=" + result.status);
}
