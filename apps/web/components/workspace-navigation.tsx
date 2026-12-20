"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { WorkspaceLink } from "@/services/workspaces";

type Group = {id:string;name:string;links:(WorkspaceLink & {href:string|null})[]};
const marks:Record<string,string>={markets:"↗",intelligence:"◎",research:"✳",investigations:"▤",quant:"⌁",portfolio:"◫",operations:"⚙"};
export default function WorkspaceNavigation({groups}:{groups:Group[]}) {
    const pathname = usePathname();
    const activeGroup=groups.find(g=>g.links.some(l=>!l.workstation&&(l.path===pathname||(l.path.startsWith("/company/")&&pathname.startsWith("/company/")))))?.id;
    const [mobileOpen,setMobileOpen]=useState(false);
    const [choice,setChoice]=useState<{path:string;group:string|null}>({path:pathname,group:activeGroup??null});
    const expanded=choice.path===pathname?choice.group:activeGroup??null;
    return <aside className="workspace-shell">
        <a href="#workspace-content" className="workspace-skip">Skip to workspace</a>
        <Link href="/" className="workspace-brand"><span className="brand-mark" aria-hidden="true">∿</span><span>TradeScope<small>RESEARCH TERMINAL</small></span></Link>
        <button type="button" className="workspace-menu-toggle" aria-expanded={mobileOpen} aria-controls="workspace-nav" onClick={()=>setMobileOpen(!mobileOpen)}>Workspaces <span aria-hidden="true">{mobileOpen?"−":"+"}</span></button>
        <nav id="workspace-nav" aria-label="Workspaces" className={"workspace-navigation"+(mobileOpen?" is-open":"")}>
            <Link href="/" className="workspace-pulse-link" aria-current={pathname==="/"?"page":undefined}><span aria-hidden="true">◈</span> Market Pulse</Link>
            {groups.map(group => {
                const open=expanded===group.id;
                return <div key={group.id} className="workspace-nav-group">
                    <button type="button" className="workspace-group-toggle" data-active={activeGroup===group.id} aria-expanded={open} aria-controls={"nav-"+group.id} onClick={()=>setChoice({path:pathname,group:open?null:group.id})}>
                        <span aria-hidden="true" className="workspace-nav-mark">{marks[group.id]}</span><span>{group.name}</span><span aria-hidden="true" className="workspace-chevron">{open?"−":"+"}</span>
                    </button>
                    <div id={"nav-"+group.id} hidden={!open} className="workspace-child-links">
                        {group.links.map(l=>l.href?<Link href={l.href} key={l.path} prefetch={false} onClick={()=>setMobileOpen(false)} aria-current={!l.workstation&&(l.path===pathname||(l.path.startsWith("/company/")&&pathname.startsWith("/company/")))?"page":undefined}>{l.label}</Link>:<span key={l.path} title="Local workstation not configured">{l.label}<small>Offline</small></span>)}
                    </div>
                </div>
            })}
        </nav>
        <Link href="/account" className="workspace-account" aria-current={pathname==="/account"?"page":undefined}>Account & access <span aria-hidden="true">↗</span></Link>
    </aside>;
}
