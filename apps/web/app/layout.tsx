import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { workstationLink } from "@/services/market-lab";
import WorkspaceNavigation from "@/components/workspace-navigation";

export const dynamic = "force-dynamic";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
    title: "ResearchOS",
    description: "Financial Research Operating System",
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    const external: [string, string][] = [];
    for (const [name, route] of [["Company research", "/#research/company"], ["Events", "/event-portal.html"], ["Data status", "/source-control.html"]]) {
        const href = workstationLink(route);
        if (href) external.push([name, href]);
    }
    return (
        <html lang="en">
            <body className={inter.className}>
                <WorkspaceNavigation external={external} />
                <div id="workspace-content" tabIndex={-1}>{children}</div>
            </body>
        </html>
    );
}
