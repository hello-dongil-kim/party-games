import type { ComponentType } from "react";
import type { ClientMsg } from "../../../src/protocol";
import type { Live, Sync } from "../lib/socket";
import { ClickerGuest, ClickerHost } from "./clicker/screens";
import { DoubleGuest, DoubleHost } from "./double/screens";
import { DrawGuest, DrawHost } from "./draw/screens";
import { LottoGuest, LottoHost } from "./lotto/screens";
import { NumberGuest } from "./number/Guest";
import { NumberHost } from "./number/Host";
import { RpsGuest, RpsHost } from "./rps/screens";
import { StopwatchGuest, StopwatchHost } from "./stopwatch/screens";

export type StageProps = { sync: Sync; send: (m: ClientMsg) => void; up: boolean; error?: string; live?: Live };

/** Per-game screens, keyed by slug. A game without an entry only gets the shared lobby and status line. */
export const screens: Record<string, { Guest: ComponentType<StageProps>; Host: ComponentType<StageProps> } | undefined> = {
  clicker: { Guest: ClickerGuest, Host: ClickerHost },
  double: { Guest: DoubleGuest, Host: DoubleHost },
  draw: { Guest: DrawGuest, Host: DrawHost },
  lotto: { Guest: LottoGuest, Host: LottoHost },
  number: { Guest: NumberGuest, Host: NumberHost },
  rps: { Guest: RpsGuest, Host: RpsHost },
  stopwatch: { Guest: StopwatchGuest, Host: StopwatchHost },
};
