"use client";

import { usePathname } from "next/navigation";
import { workspaceGroups } from "@/services/workspaces";

export default function WorkspaceNavigation() {
    const pathname = usePathname();
    return <header className="workspace-shell">
        <a href="#workspace-content" className="workspace-skip">Skip to workspace</a>
        <a href="/" className="workspace-brand">TradeScope</a>
        <nav aria-label="Workspaces" className="workspace-navigation">
            {workspaceGroups.map(group => {
                const active = group.links.some(link => !link.workstation && link.path === pathname);
                return <a key={group.id} href={"/#" + group.id} aria-current={active ? "location" : undefined}>{group.name}</a>;
            })}
        </nav>
    </header>;
}
