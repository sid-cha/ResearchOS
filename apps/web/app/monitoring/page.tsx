import { headers } from "next/headers";
import { openPrivateResearch } from "@/services/private-research";
import { changeOperation } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Monitoring | ResearchOS" };

type Schedule = { id: string; enabled: boolean; next_run_at: string; interval_minutes: number;
    payload: { screen: { name: string; revision: number }; symbols: string[] } };
type Job = { id: string; status: string; kind: string; attempts: number; available_at: string; last_error?: string };
type Screen = { id: string; name: string; revision: number };

const field = "rounded border border-gray-500 bg-transparent p-2";
const button = "rounded border border-current px-3 py-2 text-sm";
const outcomes: Record<string, string> = {
    ok: "Monitoring updated.", invalid: "Check the screen and interval.", forbidden: "This account cannot change schedules.",
    unavailable: "Monitoring change unavailable.", missing: "The schedule or job is unavailable.", conflict: "Refresh and try again.",
};

export default async function MonitoringPage({ searchParams: pendingSearchParams }: { searchParams: Promise<{ outcome?: string }> }) {
    const searchParams = await pendingSearchParams;
    const assertion = (await headers()).get("x-researchos-identity");
    const [access, catalog, writer] = await Promise.all([
        openPrivateResearch(assertion, "research-operations"),
        openPrivateResearch(assertion, "research-records"),
        openPrivateResearch(assertion, "research-operations", true),
    ]);
    const [response, screensResponse] = await Promise.all([
        access.status === "ok" ? access.request(new URLSearchParams()) : access,
        catalog.status === "ok" ? catalog.request(new URLSearchParams({ type: "screens" })) : catalog,
    ]);
    const data = response.status === "ok" ? response.body as { schedules: Schedule[]; runs: Job[] } : undefined;
    const screens = screensResponse.status === "ok" ? (screensResponse.body as { rows: Screen[] }).rows : [];
    const outcome = searchParams.outcome ?? "";
    return <main className="mx-auto max-w-5xl px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Monitoring</h1>
        {Object.hasOwn(outcomes, outcome) && <p className="mt-3" role="status">{outcomes[outcome]}</p>}
        {!data ? <p className="mt-3">{access.status === "sign-in" ? "Sign in to view monitoring." : "Monitoring is unavailable for this workspace."}</p> : <>
            {writer.status === "ok" && screens.length > 0 && <form action={changeOperation} className="my-5 flex flex-wrap items-end gap-3">
                <input type="hidden" name="operation" value="schedule" />
                <label className="grid gap-1 text-sm">Saved screen
                    <select className={field} name="id" required>
                        {screens.map(screen => <option key={screen.id} value={screen.id}>{screen.name} · r{screen.revision}</option>)}
                    </select>
                </label>
                <label className="grid gap-1 text-sm">Interval (minutes)
                    <input className={field} type="number" name="intervalMinutes" defaultValue={30} min={5} max={1440} required />
                </label>
                <button className={button}>Schedule</button>
            </form>}
            <section className="my-6">
                <h2 className="text-xl font-semibold">Schedules</h2>
                {data.schedules.length ? <ul className="mt-2 divide-y divide-gray-500">
                    {data.schedules.map(schedule => <li className="flex flex-wrap items-center justify-between gap-3 py-3" key={schedule.id}>
                        <div>
                            <p className="font-medium">{schedule.payload.screen.name} · r{schedule.payload.screen.revision}</p>
                            <p className="text-sm">{schedule.payload.symbols.join(", ")} · {schedule.interval_minutes} min · {schedule.enabled ? "Next " + schedule.next_run_at : "Paused"}</p>
                        </div>
                        {writer.status === "ok" && <form action={changeOperation}>
                            <input type="hidden" name="id" value={schedule.id} />
                            <input type="hidden" name="operation" value={schedule.enabled ? "pause" : "resume"} />
                            <button className={button}>{schedule.enabled ? "Pause" : "Resume"}</button>
                        </form>}
                    </li>)}
                </ul> : <p className="mt-2">No schedules yet.</p>}
            </section>
            <section>
                <h2 className="text-xl font-semibold">Recent jobs</h2>
                {data.runs.length ? <ul className="mt-2 divide-y divide-gray-500">
                    {data.runs.map(job => <li className="py-3" key={job.id}>
                        <p>{job.kind.replaceAll("-", " ")} · {job.status} · {job.attempts} attempts</p>
                        <p className="text-sm">{job.last_error?.replaceAll("-", " ") ?? job.available_at}</p>
                        {writer.status === "ok" && ["queued", "running"].includes(job.status) && <form action={changeOperation} className="mt-2">
                            <input type="hidden" name="id" value={job.id} />
                            <input type="hidden" name="operation" value="cancel-job" />
                            <button className={button}>Cancel job</button>
                        </form>}
                    </li>)}
                </ul> : <p className="mt-2">No recent jobs.</p>}
            </section>
        </>}
    </main>;
}
