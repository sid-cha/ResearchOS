import { workspaceGroups } from "@/services/workspaces";
import { workstationLink } from "@/services/market-lab";

export default function Home() {
    return <main className="mx-auto max-w-6xl px-4 sm:px-6 py-8">
        <h1 className="text-3xl font-semibold tracking-tight">Research workspace</h1>
        <div className="workspace-overview">
            {workspaceGroups.map(group => <section className="workspace-card" id={group.id} key={group.id}>
                <h2 className="text-xl font-semibold">{group.name}</h2>
                <p className="mt-2 text-sm">{group.description}</p>
                <ul className="workspace-links">
                    {group.links.map(item => {
                        const href = item.workstation ? workstationLink(item.path) : item.path;
                        return <li key={item.path}>{href ?
                            <a href={href}>{item.label} <span aria-hidden="true">→</span></a> :
                            <span className="workspace-unavailable">{item.label} <small>Workstation not configured</small></span>}</li>;
                    })}
                </ul>
            </section>)}
        </div>
    </main>;
}
