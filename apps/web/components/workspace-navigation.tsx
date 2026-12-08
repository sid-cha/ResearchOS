"use client";

import { usePathname } from "next/navigation";

const workspaces = [
    { name: "Research desk", links: [["Investigations", "/investigations"], ["Evidence", "/evidence"], ["Research runs", "/research-runs"]] },
    { name: "Markets & quant", links: [["MarketLab", "/market-lab"], ["Saved studies", "/saved-studies"]] },
    { name: "Operations", links: [["Research records", "/research-records"], ["Alerts", "/alerts"], ["Monitoring", "/monitoring"]] },
];

export default function WorkspaceNavigation({ external }: { external: [string, string][] }) {
    const pathname = usePathname();
    return <header className="workspace-shell">
        <a href="#workspace-content" className="workspace-skip">Skip to workspace</a>
        <a href="/" className="workspace-brand">ResearchOS</a>
        <nav aria-label="Workspaces" className="workspace-navigation">
            {[...workspaces, ...(external.length ? [{ name: "Company & events", links: external }] : [])].map(group => <section key={group.name} aria-label={group.name}>
                <p>{group.name}</p>
                <ul>{group.links.map(([label, href]) => <li key={href}>
                    <a href={href} aria-current={pathname === href ? "page" : undefined}>{label}</a>
                </li>)}</ul>
            </section>)}
        </nav>
    </header>;
}
