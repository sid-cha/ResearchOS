export function workstationLink(path: string) {
    try {
        const origin = new URL(process.env.RESEARCHOS_TRADESCOPE_ORIGIN ?? "");
        if (origin.username || origin.password || origin.href !== new URL("/", origin).href) return null;
        if (origin.protocol !== "https:" &&
            !(origin.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(origin.hostname))) return null;
        return new URL(path, origin).href;
    } catch { return null; }
}

export async function loadReplay(input: { sequence: string; side: string; quantity: string; fee: string }) {
    const { sequence, side, quantity, fee } = input;
    const valid = (value: string, min: number, max: number) =>
        /^(0|[1-9][0-9]{0,9})$/.test(value) && Number(value) >= min && Number(value) <= max;
    if (!valid(sequence, 1, 1000000000) || !["buy", "sell"].includes(side) ||
        !valid(quantity, 1, 1000000) || !valid(fee, 0, 10000)) return null;
    const endpoint = workstationLink("/api/research/mbo/replay?" + new URLSearchParams({ sequence, side, quantity, feeBps: fee }));
    if (!endpoint) return null;
    try {
        const response = await fetch(endpoint, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000) });
        if (!response.ok) return null;
        const report = await response.json();
        if (report?.schemaVersion !== 1 || report.datasetId !== "synthetic-mbo-v1" || !report.book || !report.metrics) return null;
        return report as {
            datasetId: string; schemaVersion: number; sha256: string; engine: string;
            book: { sequence: number; bids: { priceTicks: number; quantity: number }[]; asks: { priceTicks: number; quantity: number }[] };
            metrics: { quoteStatus: string; spreadTicks: number | null };
            simulation?: { filledQuantity: number; feeTicks: number };
        };
    } catch { return null; }
}
