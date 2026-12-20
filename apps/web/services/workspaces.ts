export type WorkspaceLink = { label: string; path: string; workstation?: true };
export const workspaceGroups: { id: string; name: string; description: string; links: WorkspaceLink[] }[] = [
    { id: "markets", name: "Markets", description: "Market overview, live quotes, screening and watchlists.", links: [
        {label:"Market overview",path:"/market-hub.html#overview",workstation:true},
        {label:"Universal Screener",path:"/#research/screener",workstation:true},
        {label:"Watchlists",path:"/market-hub.html#watchlists",workstation:true},
        {label:"Live terminal",path:"/#monitor",workstation:true},

        {label:"Company Explorer",path:"/company/AAPL"},
        {label:"Financials",path:"/market-hub.html#financials",workstation:true},
        {label:"Filings",path:"/#research/filings",workstation:true},
        {label:"Corporate news",path:"/corporate-precursor.html",workstation:true},
    ]},
    { id: "intelligence", name: "Intelligence", description: "Global events, economic releases, historical crises and climate intelligence.", links: [
        {label:"Global event radar",path:"/event-portal.html#global-feed",workstation:true},
        {label:"Crisis & historical atlas",path:"/#research/crisis",workstation:true},
        {label:"Climate signals",path:"/climate-numeric.html",workstation:true},
        {label:"Commodity disruptions",path:"/commodity.html",workstation:true},
        {label:"Event impact & transmission",path:"/transmission-lab.html",workstation:true},
        {label:"Exposure & causal graph",path:"/dynamic-exposure.html",workstation:true},
        {label:"Precursor monitoring",path:"/mechanism-radar.html",workstation:true},
    ]},
    { id: "research", name: "AI Research", description: "Evidence-backed agent research and review.", links: [
        {label:"AI Research Desk",path:"/agent-desk.html",workstation:true},
        {label:"Anti-Agent validation",path:"/agent-validation.html",workstation:true},
        {label:"Research runs",path:"/research-runs"},
    ]},
    { id:"investigations",name:"Investigations",description:"Cases, evidence and research records.",links:[
        {label:"Investigations",path:"/investigations"},
        {label:"Evidence",path:"/evidence"},
        {label:"Research records",path:"/research-records"},
    ]},
    { id:"quant",name:"Quant Lab",description:"Replay and quantitative experiments.",links:[
        {label:"MarketLab",path:"/market-lab"},
        {label:"Quant Lab",path:"/quant-lab.html",workstation:true},
        {label:"Saved studies",path:"/saved-studies"},
    ]},
    { id:"portfolio",name:"Portfolio",description:"Positions, transactions, allocation and risk.",links:[
        {label:"Personal portfolio",path:"/portfolio"},
        {label:"Portfolio analytics",path:"/market-hub.html#portfolio",workstation:true},
    ]},
    { id: "operations", name: "Data Operations", description: "Manage alerts, monitoring and source diagnostics.", links: [
        {label:"Data Operations",path:"/source-control.html",workstation:true},
        {label:"Alerts",path:"/alerts"},
        {label:"Monitoring",path:"/monitoring"},
    ]},
];
