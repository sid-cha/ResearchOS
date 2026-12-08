const workspaces = [
    { title: "Investigations", href: "/investigations", text: "Open a case and follow its evidence through each saved revision." },
    { title: "MarketLab", href: "/market-lab", text: "Replay order books, run hypothetical executions, and compare quant studies." },
    { title: "Alerts", href: "/alerts", text: "Review trigger evidence and turn an alert into an investigation." },
    { title: "Monitoring", href: "/monitoring", text: "Schedule saved screens and see which jobs need attention." },
];

export default function Home() {
    return <main className="mx-auto max-w-5xl px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Research workspace</h1>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {workspaces.map(item => <li className="rounded border border-gray-500 p-4" key={item.href}>
                <a className="font-semibold underline underline-offset-4" href={item.href}>{item.title}</a>
                <p className="mt-2 text-sm">{item.text}</p>
            </li>)}
        </ul>
    </main>;
}
