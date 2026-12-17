// Single source of truth for the game list. Home, routing and the Worker all read this.
// A slug may not be "host": that path is the host's own entrance.
/** `color` is the plane the game's screens are painted in. */
export type Game = { slug: string; title: string; blurb: string; group: "party"; realtime: boolean; color: "red" | "blue" | "yellow" };

export const planes = { red: "plane-red", blue: "plane-blue", yellow: "plane-yellow" };

export const games: Game[] = [
  { slug: "stopwatch", title: "PERFECT 10", blurb: "10.00초 맞히기", group: "party", realtime: true, color: "blue" },
  { slug: "double", title: "DOUBLE STOP", blurb: "두 번 멈춰 끝자리 곱하기", group: "party", realtime: true, color: "red" },
  { slug: "clicker", title: "TAP RUSH", blurb: "누구보다 많이 누르기", group: "party", realtime: true, color: "yellow" },
  { slug: "number", title: "ONE & ONLY", blurb: "나만 고른 가장 작은 숫자", group: "party", realtime: true, color: "blue" },
  { slug: "rps", title: "R.P.S.", blurb: "가위바위보로 살아남기", group: "party", realtime: true, color: "red" },
  { slug: "lotto", title: "LIVE LOTTO", blurb: "행운의 숫자 6개 맞히기", group: "party", realtime: true, color: "yellow" },
  { slug: "draw", title: "GOOD LUCK", blurb: "행운의 주인공 뽑기", group: "party", realtime: true, color: "blue" },
];

export const groupTitles: Record<Game["group"], string> = { party: "파티 게임" };
