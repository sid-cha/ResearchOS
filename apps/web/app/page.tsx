export default function Home() {
    return (
        <main className="flex min-h-screen flex-col items-center justify-between p-24">
            <div className="z-10 max-w-5xl w-full items-center justify-between font-mono text-sm lg:flex">
                <p className="fixed left-0 top-0 flex w-full justify-center border-b border-gray-300 bg-gradient-to-b from-zinc-200 pb-6 pt-8 backdrop-blur-2xl dark:border-neutral-800 dark:bg-zinc-800/30 dark:from-inherit lg:static lg:w-auto  lg:rounded-xl lg:border lg:bg-gray-200 lg:p-4 lg:dark:bg-zinc-800/30">
                    ResearchOS
                </p>
                <a href="/saved-studies" className="mt-10 inline-block underline underline-offset-4 lg:mt-0">Saved studies</a>
                <a href="/investigations" className="inline-block underline underline-offset-4">Investigations</a>
                <a href="/evidence" className="inline-block underline underline-offset-4">Evidence</a>
                <a href="/research-records" className="inline-block underline underline-offset-4">Research records</a>
                <a href="/research-runs" className="inline-block underline underline-offset-4">Research runs</a>
            </div>
        </main>
    );
}
