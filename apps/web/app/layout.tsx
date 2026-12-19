import type { Metadata } from "next";
import "./globals.css";
import WorkspaceNavigation from "@/components/workspace-navigation";

export const dynamic = "force-dynamic";


export const metadata: Metadata = {
    title: "ResearchOS",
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
                <WorkspaceNavigation />
                <div id="workspace-content" tabIndex={-1}>{children}</div>
            </body>
        </html>
    );
}
