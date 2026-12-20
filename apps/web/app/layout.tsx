import type { Metadata } from "next";
import "./globals.css";
import {workspaceGroups} from "@/services/workspaces";
import {workstationLink} from "@/services/market-lab";
import WorkspaceNavigation from "@/components/workspace-navigation";

export const dynamic = "force-dynamic";


export const metadata: Metadata = {
    title: "TradeScope | Market Pulse",
    description: "Financial Research Operating System",
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en">
            <body>
                <div className="workspace-frame"><WorkspaceNavigation groups={workspaceGroups.map(g=>({...g,links:g.links.map(l=>({...l,href:l.workstation?workstationLink(l.path):l.path}))}))}/>
                <div id="workspace-content" tabIndex={-1}>{children}</div></div>
            </body>
        </html>
    );
}
