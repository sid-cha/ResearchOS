export type WorkspaceLink = { label: string; path: string; workstation?: true };
export const workspaceGroups: { id: string; name: string; description: string; links: WorkspaceLink[] }[] = [
    { id: "markets", name: "Markets", description: "Market overview, live quotes, screening and watchlists.", links: [
        {label:"Market overview",path:"/market-hub.html#overview",workstation:true},
        {label:"Universal Screener",path:"/#research/screener",workstation:true},
        {label:"Watchlists",path:"/market-hub.html#watchlists",workstation:true},
        {label:"Live terminal",path:"/#monitor",workstation:true},
    ]},
    { id: "companies", name: "Company Explorer", description: "Price, financial metrics, filings and corporate developments.", links: [
        {label:"Company search & charts",path:"/market-hub.html#dashboard",workstation:true},
        {label:"Financials",path:"/market-hub.html#financials",workstation:true},
        {label:"Filings",path:"/#research/filings",workstation:true},
        {label:"Corporate news",path:"/corporate-precursor.html",workstation:true},
    ]},
    { id: "intelligence", name: "Intelligence", description: "Global events, economic releases, historical crises and climate intelligence.", links: [
        {label:"Global radar",path:"/event-portal.html#global-feed",workstation:true},
        {label:"Crisis & historical atlas",path:"/#research/crisis",workstation:true},
        {label:"Climate signals",path:"/climate-numeric.html",workstation:true},
        {label:"Commodity disruptions",path:"/commodity.html",workstation:true},
        {label:"Economic transmission",path:"/transmission-lab.html",workstation:true},
    ]},
    { id: "research", name: "Research", description: "Investigate evidence and compare reproducible quantitative studies.", links: [
        {label:"AI Research Desk",path:"/agent-desk.html",workstation:true},
        {label:"Investigations",path:"/investigations"},
        {label:"Evidence",path:"/evidence"},
        {label:"Research runs",path:"/research-runs"},
        {label:"MarketLab",path:"/market-lab"},
        {label:"Quant Lab",path:"/quant-lab.html",workstation:true},
        {label:"Portfolio analytics",path:"/quant-lab.html#allocation",workstation:true},
        {label:"Saved studies",path:"/saved-studies"},
    ]},
    { id: "operations", name: "Operations", description: "Manage alerts, monitoring and source diagnostics.", links: [
        {label:"Data Operations",path:"/source-control.html",workstation:true},
        {label:"Research records",path:"/research-records"},
        {label:"Alerts",path:"/alerts"},
        {label:"Monitoring",path:"/monitoring"},
    ]},
];
