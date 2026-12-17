// Messages shared by the Worker and the web client.
import type { Reveal } from "./games/number";
import type { Board } from "./games/ranked";
export type { Board } from "./games/ranked";
export type { Reveal, Step } from "./games/number";
import type { Stage } from "./games/stage";
export type { Stage } from "./games/stage";
import type { Rps } from "./games/rps";
export type { Rps } from "./games/rps";
import type { Double } from "./games/double";
export type { Double } from "./games/double";
export type Role = "guest" | "host";
export type Status = "LOBBY" | "READY" | "COUNTDOWN" | "PLAYING" | "REVEAL" | "RESULT";

/** Per-game settings the host fixes before a round. Unused keys stay undefined. */
export type Config = {
  ranks?: number[]; // clicker: winning ranks, announced before the round
  max?: number; // number: pick from 1..max
  seconds?: number; // number, lotto: time limit. rps: time to choose in each bout. double: time to stop twice
  count?: number; // lotto, draw: how many winners
};

export type ClientMsg =
  | { t: "join"; nickname?: string }
  // number game: one pick per round, final. rps: 1 가위, 2 바위, 3 보 for the running bout, may change until it closes
  // `bout` (rps only) = the bout the phone was showing, so a hand that arrives late never lands in the next bout.
  | { t: "pick"; round: number; number: number; bout?: number }
  | { t: "picks"; round: number; numbers: number[] } // lotto: six numbers, one ticket per round, final
  | { t: "clicks"; round: number; total: number } // clicker: running total, sent every 250ms
  // stopwatch: one stop per round, timed by the server on arrival. double: two per bout; `bout` as in `pick`,
  // `n` = stops the phone already had (0 or 1), so a stop sent again after a lost answer is not taken for the next one.
  | { t: "stop"; round: number; bout?: number; n?: number }
  // Host only. `round` is the round the host screen was showing, so a command from a stale screen is refused.
  | { t: "configure"; round: number; config?: unknown }
  | { t: "start"; round: number }
  | { t: "end"; round: number }
  | { t: "replay"; round: number }
  | { t: "toLobby"; round: number }
  // `index` = how many steps the host screen had shown. Two presses on the same step advance only once.
  | { t: "revealNext"; round: number; index: number }
  | { t: "resetAll"; confirm?: string; round?: number };

export type ServerMsg =
  | {
      t: "sync";
      status: Status;
      round: number;
      config: Config;
      startAt: number;
      endAt: number;
      serverNow: number;
      /** The round as people count it: 1 for the first one after a reset. `round` itself never goes back. */
      roundNo: number;
      playerCount: number;
      submitted: number;
      /**
       * `entry` = what I submitted this round. Clicker: clicks credited so far. Stopwatch: elapsed ms, sent as -1 ("recorded") until the result is out.
       * `rank` and `won` stay empty until the result is on stage.
       */
      me: { nickname: string; entry: number | null; rank: number | null; won: boolean } | null;
      /** Number game, REVEAL and RESULT only. Contains nothing that has not been shown on stage yet. */
      reveal: Reveal | null;
      /** Lotto and draw, REVEAL and RESULT only. Contains nothing that has not been shown on stage yet. */
      stage: Stage | null;
      /** 가위 바위 보, from the first bout on. */
      rps: Rps | null;
      /** DOUBLE STOP, from the first bout on. `me.rank` is 1 for those tied for first (the players of a rematch). */
      double: Double | null;
      /** Score games, RESULT only. */
      board: Board | null;
    }
  | { t: "count"; playerCount: number; submitted: number }
  // Clicker, host screens only, twice a second while the round runs.
  | { t: "live"; top: { nickname: string; value: number }[]; totalClicks: number }
  // Stopwatch: "your stop is in". Deliberately carries no clock, or the record could be worked out from it.
  | { t: "recorded"; round: number }
  | { t: "error"; code: "nickname" | "bad_message" | "bad_state" | "forbidden" | "bad_pick" | "already" };
