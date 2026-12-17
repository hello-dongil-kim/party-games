import { games, groupTitles, planes, type Game } from "../games/registry";

/** One emoji per card, picked to stand out on its plane (blue, red, yellow in turn). */
const marks: Record<string, string> = { stopwatch: "⏱️", double: "👇", clicker: "🚀", number: "🦄", rps: "✌️", lotto: "🎱", draw: "🍀" };

/** The game list. `host` = the same list behind the PIN, leading to each game's host screen. */
export function Home({ host }: { host?: boolean }) {
  const groups = Object.keys(groupTitles) as Game["group"][];
  return (
    <main className="mx-auto max-w-xl px-5 pb-10">
      <header className="-mx-5 flex items-center gap-3 border-b-2 border-ink px-5 py-6">
        <span className="size-5 rounded-full bg-red" />
        <span className="size-5 bg-yellow" />
        <span className="size-5 bg-blue [clip-path:polygon(50%_0,100%_100%,0_100%)]" />
        <h1 className="ml-1 text-2xl font-extrabold tracking-[0.14em]">{host ? "PLAY.HOST" : "PLAY"}</h1>
      </header>
      {groups.map((group) => (
        <section key={group} className="mt-8">
          <ul className="space-y-5" aria-label={groupTitles[group]}>
            {games
              .filter((g) => g.group === group && (!host || g.realtime))
              .map((g) => (
                <li key={g.slug}>
                  <a
                    href={host ? `/host/${g.slug}` : `/${g.slug}`}
                    className={`flex items-center gap-4 border-2 border-ink p-5 shadow-[6px_6px_0_#111] transition-[transform,box-shadow] duration-75 active:translate-x-1.5 active:translate-y-1.5 active:shadow-none ${planes[g.color]}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-2xl font-extrabold">{g.title}</span>
                      <span className="mt-1 block whitespace-nowrap text-[min(1rem,4.2vw)]">{g.blurb}</span>
                    </span>
                    <span aria-hidden className="shrink-0 text-5xl leading-none">{marks[g.slug]}</span>
                  </a>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
