import { DurableObject } from "cloudflare:workers";
import { judgeNumber, publicReveal, revealTotal, type Entry, type NumberResult, type Reveal } from "./games/number";
import { clickCap, publicBoard, rankClicker, rankStopwatch, type Board, type RankedResult } from "./games/ranked";
import { cleanNick, nickOk, cleanConfig, durationMs } from "./games/rules";
import { MIN_GAP_MS, addStop, judgeDouble, publicDouble, stopsOf, type Double, type DoubleResult } from "./games/double";
import { judgeBout, publicRps, type Rps, type RpsResult } from "./games/rps";
import { encodePicks, judgeDraw, judgeLotto, publicStage, shownWinners, stageTotal, validPicks, type Stage, type StageResult } from "./games/stage";
import type { ClientMsg, Config, Role, ServerMsg, Status } from "./protocol";

export interface Env {
  ROOM: DurableObjectNamespace<GameRoom>;
  HOST_PIN: string;
  COOKIE_SECRET: string;
}

type Result = NumberResult | RankedResult | StageResult | RpsResult | DoubleResult;
type Shared = {
  counts: { playerCount: number; submitted: number };
  reveal: Reveal | null;
  stage: Stage | null;
  rps: Rps | null;
  double: Double | null;
  board: Board | null;
  ranks: Map<string, number>;
  winners: Set<string>;
};
type Attachment = { pid: string; role: Role; joined: boolean; joinedAt?: number };

/** Everything that must survive the object being evicted from memory. Written on every change. */
type State = {
  slug: string;
  status: Status;
  round: number;
  config: Config;
  startAt: number;
  endAt: number;
  /** Steps shown on stage. 가위 바위 보, DOUBLE STOP: bouts judged, which is also the number of the running bout. */
  revealIndex: number;
  /** When the latest lotto/draw step was pressed, or the latest 가위 바위 보 / DOUBLE STOP bout was judged. Missing in rooms saved before it existed. */
  revealAt?: number;
  /** Rounds used up before the last reset. */
  since?: number;
};

const MAX_PIN_FAILS = 5;
const LOCK_MS = 60_000;
const COUNTDOWN_MS = 3000;
const RESET_CLOSE_CODE = 4000;
const CLICK_GRACE_MS = 500; // the last 250ms batch is still on its way when the clicker round ends (slow phone networks included)
const MAX_FRAME = 512; // every legitimate message is far smaller
const LIVE_MS = 500;

/** Uniform integer in [0, n) from the platform CSPRNG, without modulo bias. */
function randomIndex(n: number) {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % n;
}

const freshState = (slug: string): State => ({
  slug,
  status: "LOBBY",
  round: 1,
  config: {},
  startAt: 0,
  endAt: 0,
  revealIndex: 0,
});

/** One instance per game slug (plus "_auth", which only tracks PIN failures). */
export class GameRoom extends DurableObject<Env> {
  private sql: SqlStorage;
  private state: State;
  // ponytail: in-memory lockout, forgotten on eviction. Fine with a 6+ char PIN; move to SQLite if that changes.
  private pinFails = new Map<string, { n: number; until: number }>();
  private countTimer?: ReturnType<typeof setTimeout>;
  // Clicker totals for the running round. Written to SQLite once, when the round closes.
  private scores = new Map<string, number>();
  // True when this object was restarted in the middle of a clicker round: the totals above are gone.
  private lostScores: boolean;
  private liveTimer?: ReturnType<typeof setTimeout>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS players (pid TEXT PRIMARY KEY, nickname TEXT NOT NULL, joined_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS room (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS entries (round INTEGER NOT NULL, pid TEXT NOT NULL, value INTEGER NOT NULL,
        received_at INTEGER NOT NULL, PRIMARY KEY (round, pid));
      CREATE TABLE IF NOT EXISTS results (round INTEGER PRIMARY KEY, payload TEXT NOT NULL,
        void INTEGER NOT NULL DEFAULT 0, decided_at INTEGER NOT NULL);
    `);
    const row = this.sql.exec<{ value: string }>(`SELECT value FROM room WHERE key = 'state'`).toArray()[0];
    this.state = row ? JSON.parse(row.value) : freshState("");
    this.lostScores = this.state.slug === "clicker" && this.state.status === "PLAYING";
    // Phones ask "ping" to find out that a link died quietly; answered without waking this object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  loginAttempt(ip: string, pinOk: boolean): "ok" | "bad" | "locked" {
    const now = Date.now();
    const f = this.pinFails.get(ip) ?? { n: 0, until: 0 };
    if (f.until > now) return "locked";
    if (pinOk) {
      this.pinFails.delete(ip);
      return "ok";
    }
    f.n += 1;
    if (f.n >= MAX_PIN_FAILS) Object.assign(f, { n: 0, until: now + LOCK_MS });
    this.pinFails.set(ip, f);
    return "bad";
  }

  async fetch(req: Request): Promise<Response> {
    const pid = req.headers.get("x-pid");
    const role = req.headers.get("x-role") as Role | null;
    const slug = req.headers.get("x-slug");
    if (!pid || !role || !slug) return new Response("bad request", { status: 400 });
    if (this.state.slug !== slug) this.save({ slug });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [role]);
    server.serializeAttachment({ pid, role, joined: false } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const receivedAt = Date.now(); // the stopwatch is judged on this, before any other work
    let msg: ClientMsg | null = null;
    try {
      if (typeof raw === "string" && raw.length <= MAX_FRAME) msg = JSON.parse(raw);
    } catch {
      // handled below
    }
    if (!msg || typeof msg !== "object") return this.send(ws, { t: "error", code: "bad_message" });
    const att = ws.deserializeAttachment() as Attachment;
    // Alarms can fire a few ms late; never judge a message against a stale status.
    if (this.tick()) await this.armAlarm();

    if (msg.t === "join") {
      if (att.role === "guest") {
        const nickname = typeof msg.nickname === "string" ? cleanNick(msg.nickname) : "";
        if (!nickOk(nickname)) return this.send(ws, { t: "error", code: "nickname" });
        // A name can change only between rounds: never while it may be on the big screen.
        const renamable = this.state.status === "LOBBY" || this.state.status === "READY";
        this.sql.exec(
          `INSERT INTO players (pid, nickname, joined_at) VALUES (?, ?, ?)
           ON CONFLICT (pid) DO ${renamable ? "UPDATE SET nickname = excluded.nickname" : "NOTHING"}`,
          att.pid, nickname, Date.now(),
        );
        ws.serializeAttachment({ ...att, joined: true, joinedAt: att.joinedAt ?? receivedAt } satisfies Attachment);
      } else if (this.state.status === "PLAYING" && this.scores.size) {
        this.scheduleLive(); // a host screen opened mid-round should not sit at zero
      }
      this.send(ws, this.snapshot(att));
      this.scheduleCount();
      return;
    }

    if (msg.t === "clicks") {
      const s = this.state;
      if (att.role !== "guest" || !att.joined) return this.send(ws, { t: "error", code: "forbidden" });
      // Whoever walks in after the bell (the round stays open a moment longer for late batches) is not in this round.
      // Someone already on the board who reconnects right at the bell still gets their last batch in.
      if (s.slug !== "clicker" || s.status !== "PLAYING" || msg.round !== s.round || (att.joinedAt! >= s.endAt && !this.scores.has(att.pid))) {
        return this.send(ws, { t: "error", code: "bad_state" });
      }
      if (!Number.isInteger(msg.total) || msg.total < 0) return this.send(ws, { t: "error", code: "bad_pick" });
      // Never down, never faster than a hand can go, and nothing counted for the time after the bell.
      const credited = Math.min(msg.total, clickCap(Math.min(receivedAt, s.endAt) - s.startAt));
      this.scores.set(att.pid, Math.max(this.scores.get(att.pid) ?? 0, credited));
      this.scheduleLive();
      return; // no reply: 300 phones send four of these a second
    }

    if (msg.t === "pick" || msg.t === "stop" || msg.t === "picks") {
      const s = this.state;
      if (att.role !== "guest" || !att.joined) return this.send(ws, { t: "error", code: "forbidden" });
      const games = { pick: ["number", "rps"], stop: ["stopwatch", "double"], picks: ["lotto"] }[msg.t];
      if (!games.includes(s.slug) || s.status !== "PLAYING" || msg.round !== s.round) {
        return this.send(ws, { t: "error", code: "bad_state" });
      }
      if (msg.t === "pick" && s.slug === "rps") {
        if (msg.number !== 1 && msg.number !== 2 && msg.number !== 3) return this.send(ws, { t: "error", code: "bad_pick" });
        const bout = s.revealIndex;
        if (msg.bout !== bout) return this.send(ws, { t: "error", code: "bad_state" });
        // After the first bout only those who have won every bout so far may play.
        if (bout > 0 && !(this.result() as RpsResult | null)?.alive.includes(att.pid)) return this.send(ws, { t: "error", code: "bad_state" });
        // Swap this bout's base-4 digit: the hand may change until the bout closes.
        const unit = 4 ** bout;
        this.sql.exec(
          `INSERT INTO entries (round, pid, value, received_at) VALUES (?1, ?2, ?3 * ?4, ?5)
           ON CONFLICT (round, pid) DO UPDATE SET value = value - ((value / ?4) % 4) * ?4 + ?3 * ?4`,
          s.round, att.pid, msg.number, unit, receivedAt,
        );
        this.send(ws, this.snapshot(att));
        this.scheduleCount();
        return;
      }
      if (msg.t === "stop" && s.slug === "double") {
        const bout = s.revealIndex;
        if (msg.bout !== bout) return this.send(ws, { t: "error", code: "bad_state" });
        // A rematch is only for those tied for first.
        if (bout > 0 && !(this.result() as DoubleResult | null)?.alive.includes(att.pid)) return this.send(ws, { t: "error", code: "bad_state" });
        const row = this.sql.exec<{ value: number }>(`SELECT value FROM entries WHERE round = ? AND pid = ?`, s.round, att.pid).toArray()[0];
        const stops = stopsOf(row?.value, bout);
        if (stops.length >= 2) return this.send(ws, { t: "error", code: "already" });
        // The answer to this very stop got lost and the phone sent it again: say what is on record, take nothing new.
        if (Number.isInteger(msg.n) && msg.n! < stops.length) return this.send(ws, this.snapshot(att));
        // Timed on the server clock, like the stopwatch. No await between the read and the write: one stop at a time.
        const ms = Math.max(0, receivedAt - s.startAt);
        if (msg.n !== stops.length || (stops.length && ms - stops[0] * 10 < MIN_GAP_MS)) return this.send(ws, { t: "error", code: "bad_state" });
        const value = addStop(row?.value, bout, ms)!;
        this.sql.exec(
          `INSERT INTO entries (round, pid, value, received_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (round, pid) DO UPDATE SET value = ?3`,
          s.round, att.pid, value, receivedAt,
        );
        this.send(ws, this.snapshot(att));
        this.scheduleCount();
        return;
      }
      if (msg.t === "pick" && (!Number.isInteger(msg.number) || msg.number < 1 || msg.number > s.config.max!)) {
        return this.send(ws, { t: "error", code: "bad_pick" });
      }
      if (msg.t === "picks" && !validPicks(msg.numbers)) return this.send(ws, { t: "error", code: "bad_pick" });
      // Stopwatch: elapsed time on the server clock. The phone's own clock is never trusted.
      const value = msg.t === "pick" ? msg.number : msg.t === "picks" ? encodePicks(msg.numbers) : Math.max(0, receivedAt - s.startAt);
      // The primary key (round, pid) makes the first entry final, even from two tabs at once.
      const { rowsWritten } = this.sql.exec(
        `INSERT OR IGNORE INTO entries (round, pid, value, received_at) VALUES (?, ?, ?, ?)`,
        s.round, att.pid, value, receivedAt,
      );
      if (rowsWritten === 0) this.send(ws, { t: "error", code: "already" });
      // A snapshot's serverNow would equal the judged instant and give the hidden record away.
      if (msg.t === "stop") this.send(ws, { t: "recorded", round: s.round });
      else this.send(ws, this.snapshot(att));
      this.scheduleCount();
      return;
    }

    // Everything below is a host command. The role was fixed by the Worker when the socket was accepted.
    if (att.role !== "host") return this.send(ws, { t: "error", code: "forbidden" });
    if (!this.hostCommand(msg)) this.send(ws, { t: "error", code: "bad_state" });
    await this.armAlarm();
  }

  webSocketClose() {
    this.scheduleCount();
  }

  webSocketError() {
    this.scheduleCount();
  }

  async alarm() {
    this.tick();
    await this.armAlarm();
  }

  /** Applies a host command if the current status allows it. Returns false when it does not. */
  private hostCommand(msg: ClientMsg): boolean {
    const s = this.state;
    // A reset may come without a round (scripts), but one confirmed on a screen that is a round behind is refused.
    if (msg.t !== "join" && msg.round !== s.round && (msg.t !== "resetAll" || msg.round !== undefined)) return false;
    switch (msg.t) {
      case "configure":
        if (s.status !== "LOBBY" && s.status !== "READY") return false;
        this.save({ status: "READY", config: cleanConfig(s.slug, msg.config, this.playerCount()) });
        return true;
      case "start": {
        if (s.status !== "READY") return false;
        if (s.slug === "draw") {
          // No round to play: whoever has the page open at this instant is in the hat.
          const pids = [...this.joinedPids()];
          if (pids.length === 0) return false;
          const people = pids.map((pid) => ({ pid, nickname: this.nickname(pid) }));
          this.store(judgeDraw(people, s.config.count ?? 1, randomIndex));
          this.save({ status: "REVEAL", revealIndex: 0 });
          return true;
        }
        this.scores.clear();
        const startAt = Date.now() + COUNTDOWN_MS;
        this.save({ status: "COUNTDOWN", startAt, endAt: startAt + durationMs(s.slug, s.config) });
        // Clicker totals live in memory: a pending timer keeps this object from hibernating through a quiet round.
        if (s.slug === "clicker") setTimeout(() => {}, this.closeAt() - Date.now() + 1000);
        return true;
      }
      case "end":
        // Only the pick-and-wait games may be closed early. The stopwatch would cut off everyone still waiting for 10s,
        // and the clicker would drop taps that are still on their way.
        if (s.status !== "PLAYING" || (s.slug !== "number" && s.slug !== "lotto")) return false;
        this.finish();
        return true;
      case "replay":
        if (s.status !== "RESULT") return false;
        // A new draw is simply the next one; the winners already called on stage stay valid.
        if (s.slug !== "draw") this.sql.exec(`UPDATE results SET void = 1 WHERE round = ?`, s.round);
        this.save({ status: "READY", round: s.round + 1, startAt: 0, endAt: 0, revealIndex: 0 });
        return true;
      case "toLobby":
        if (s.status !== "READY" && s.status !== "RESULT") return false;
        // Leaving a finished round always opens a new one, so late messages for it are dropped.
        this.save({ status: "LOBBY", round: s.status === "RESULT" ? s.round + 1 : s.round, startAt: 0, endAt: 0, revealIndex: 0 });
        return true;
      case "revealNext": {
        if (s.status !== "REVEAL" || msg.index !== s.revealIndex) return false;
        if (s.slug === "rps" || s.slug === "double") {
          // The bout is already on stage; this press opens the next one.
          const startAt = Date.now() + COUNTDOWN_MS;
          this.save({ status: "COUNTDOWN", startAt, endAt: startAt + durationMs(s.slug, s.config) });
          return true;
        }
        const revealIndex = s.revealIndex + 1;
        // Showing the last step is what turns the round into RESULT. The winner was fixed when the round closed.
        const r = this.result() as NumberResult | StageResult;
        this.save({ revealIndex, revealAt: Date.now(), status: revealIndex >= ("kind" in r ? stageTotal(r) : revealTotal(r)) ? "RESULT" : "REVEAL" });
        return true;
      }
      case "resetAll":
        if (msg.confirm !== "RESET") return false;
        this.sql.exec(`DELETE FROM players; DELETE FROM entries; DELETE FROM results;`);
        this.scores.clear();
        // Rounds keep counting up: a phone that was offline through the reset must not mistake the new round 1 for the old one.
        this.save({ ...freshState(s.slug), round: s.round + 1, since: s.round });
        // Everyone reconnects and joins again from scratch.
        for (const ws of this.ctx.getWebSockets()) ws.close(RESET_CLOSE_CODE, "reset");
        return true;
      default:
        return false;
    }
  }

  /** Moves the round forward when its deadlines have passed. Safe to call any number of times. Returns whether it moved. */
  private tick() {
    const before = this.state.status;
    const now = Date.now();
    if (this.lostScores) {
      // Some phones would refill their totals and others would not: no fair result can come out of this round.
      // Open the next one with the same settings; the host presses start again.
      this.lostScores = false;
      if (this.state.status === "PLAYING") {
        this.save({ status: "READY", round: this.state.round + 1, startAt: 0, endAt: 0, revealIndex: 0 });
        return true;
      }
    }
    if (this.state.status === "COUNTDOWN" && now >= this.state.startAt) this.save({ status: "PLAYING" });
    if (this.state.status === "PLAYING" && now >= this.closeAt()) this.finish();
    return this.state.status !== before;
  }

  /** Closes the round and stores its result exactly once. Reveal buttons only show what was stored here. */
  private finish() {
    const { slug, round, config } = this.state;
    if (slug === "clicker") {
      // Everyone who was in the room before the bell is ranked; someone who never tapped has 0.
      for (const pid of this.joinedPids(this.state.endAt)) if (!this.scores.has(pid)) this.scores.set(pid, 0);
      const now = Date.now();
      for (const [pid, clicks] of this.scores) {
        this.sql.exec(`INSERT OR IGNORE INTO entries (round, pid, value, received_at) VALUES (?, ?, ?, ?)`, round, pid, clicks, now);
      }
      this.scores.clear();
    }
    const entries = this.sql
      .exec<Entry>(
        `SELECT e.pid, p.nickname, e.value FROM entries e JOIN players p ON p.pid = e.pid
         WHERE e.round = ? ORDER BY e.received_at, e.pid`,
        round,
      )
      .toArray();
    if (slug === "rps" || slug === "double") {
      const prev = this.result();
      const r = slug === "rps" ? judgeBout(prev as RpsResult | null, entries, randomIndex) : judgeDouble(prev as DoubleResult | null, entries, randomIndex);
      const judged = "hands" in r ? r.hands.length : r.bouts.length;
      // One row per game, rewritten after every bout. Only a PLAYING bout gets here, so each is judged once.
      this.sql.exec(
        `INSERT INTO results (round, payload, decided_at) VALUES (?1, ?2, ?3) ON CONFLICT (round) DO UPDATE SET payload = ?2, decided_at = ?3`,
        round, JSON.stringify(r), Date.now(),
      );
      // No new bout (nobody played) means nothing rolls on stage: leave the clock of the last one alone.
      const drew = judged > this.state.revealIndex;
      this.save({ status: r.done ? "RESULT" : "REVEAL", revealIndex: judged, ...(drew ? { revealAt: Date.now() } : {}) });
      return;
    }
    let payload: Result | Record<string, never> = {};
    if (slug === "number") payload = judgeNumber(entries, config.max!, randomIndex);
    if (slug === "lotto") payload = judgeLotto(entries, config.count ?? 1, randomIndex);
    if (slug === "stopwatch") payload = { ranked: rankStopwatch(entries, randomIndex), winners: [1] };
    if (slug === "clicker") payload = { ranked: rankClicker(entries, randomIndex), winners: config.ranks ?? [1] };
    this.store(payload);
    // Score games show the board at once; the others are revealed step by step, unless nobody submitted.
    const result = this.result();
    const steps = !result || "ranked" in result || "hands" in result || "bouts" in result ? 0 : "kind" in result ? stageTotal(result) : revealTotal(result);
    this.save({ status: steps ? "REVEAL" : "RESULT", revealIndex: 0 });
  }

  /** The first result stored for a round stands. */
  private store(payload: Result | Record<string, never>) {
    this.sql.exec(
      `INSERT OR IGNORE INTO results (round, payload, decided_at) VALUES (?, ?, ?)`,
      this.state.round, JSON.stringify(payload), Date.now(),
    );
  }

  private nickname(pid: string) {
    return this.sql.exec<{ nickname: string }>(`SELECT nickname FROM players WHERE pid = ?`, pid).toArray()[0]?.nickname ?? "";
  }

  /** The stored result of the current round. */
  private result(): Result | null {
    const row = this.sql
      .exec<{ payload: string }>(`SELECT payload FROM results WHERE round = ? AND void = 0`, this.state.round)
      .toArray()[0];
    const result = row ? JSON.parse(row.payload) : null;
    return result && ("how" in result || "ranked" in result || "kind" in result || "hands" in result || "bouts" in result) ? result : null;
  }

  /** When a PLAYING round closes. Screens stop at `endAt`; the clicker waits a moment longer for the last batch. */
  private closeAt() {
    return this.state.endAt + (this.state.slug === "clicker" ? CLICK_GRACE_MS : 0);
  }

  /** Keeps exactly one alarm pointed at the next deadline. */
  private async armAlarm() {
    const { status, startAt, endAt } = this.state;
    const at = status === "COUNTDOWN" ? startAt : status === "PLAYING" ? this.closeAt() : 0;
    if (at) await this.ctx.storage.setAlarm(at);
    else await this.ctx.storage.deleteAlarm();
  }

  /** Changes state, writes it to SQLite, and tells every screen. */
  private save(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.sql.exec(
      `INSERT INTO room (key, value) VALUES ('state', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      JSON.stringify(this.state),
    );
    // Compute the shared part once, not once per socket: 300 sockets would otherwise mean 90,000 attachment reads per change.
    const shared = this.shared();
    for (const ws of this.ctx.getWebSockets()) {
      this.send(ws, this.snapshot(ws.deserializeAttachment() as Attachment, shared));
    }
  }

  /** Everything a screen needs to draw itself after (re)connecting. */
  private snapshot({ pid, role }: Attachment, shared = this.shared()): ServerMsg {
    const { slug, status, round, config, startAt, endAt } = this.state;
    const me = this.sql
      .exec<{ nickname: string; entry: number | null }>(
        `SELECT p.nickname, e.value AS entry FROM players p
         LEFT JOIN entries e ON e.pid = p.pid AND e.round = ? WHERE p.pid = ?`,
        round, pid,
      )
      .toArray()[0];
    return {
      t: "sync", status, round, config, startAt, endAt,
      serverNow: Date.now(),
      roundNo: round - (this.state.since ?? 0),
      ...shared.counts,
      me: me && {
        nickname: me.nickname,
        // A stopwatch record stays secret, even from its owner, until the round is over.
        entry:
          status !== "PLAYING" ? me.entry
          : slug === "clicker" ? (this.scores.get(pid) ?? null) // lets a reconnecting phone carry on from here
          : slug === "stopwatch" && me.entry !== null ? -1
          : me.entry,
        rank: shared.ranks.get(pid) ?? null,
        won: shared.winners.has(pid),
      },
      reveal: shared.reveal,
      // The names the stage rolls through are other people's nicknames: phones have no use for them.
      stage: shared.stage && role !== "host" ? { ...shared.stage, pool: [] } : shared.stage,
      rps: shared.rps,
      double: shared.double,
      board: shared.board,
    };
  }

  private counts() {
    return { playerCount: this.playerCount(), submitted: this.submitted() };
  }

  /** The part of a snapshot that is the same for everyone. `ranks` and `winners` stay empty until the result is on stage. */
  private shared(): Shared {
    const { slug, status, revealIndex } = this.state;
    const out: Shared = { counts: this.counts(), reveal: null, stage: null, rps: null, double: null, board: null, ranks: new Map(), winners: new Set() };
    // The bout games keep their earlier bouts on screen while the next one is played.
    const result = status === "REVEAL" || status === "RESULT" || slug === "rps" || slug === "double" ? this.result() : null;
    if (result && "bouts" in result) {
      out.double = publicDouble(result, this.state.revealAt ?? 0);
      for (const pid of result.alive) out.ranks.set(pid, 1);
      if (result.winner) out.winners.add(result.winner.pid);
    } else if (result && "hands" in result) {
      out.rps = publicRps(result, this.state.revealAt ?? 0);
      if (result.winner) out.winners.add(result.winner.pid);
    } else if (result && "ranked" in result) {
      out.board = publicBoard(result.ranked, result.winners, slug === "clicker" ? 10 : 5);
      for (const r of result.ranked) {
        out.ranks.set(r.pid, r.rank);
        if (result.winners.includes(r.rank)) out.winners.add(r.pid);
      }
    } else if (result && "kind" in result) {
      out.stage = { ...publicStage(result, revealIndex), at: revealIndex ? (this.state.revealAt ?? 0) : 0 };
      for (const pid of shownWinners(result, revealIndex)) out.winners.add(pid);
    } else if (result) {
      out.reveal = publicReveal(result, revealIndex);
      if (out.reveal.done && result.winner) out.winners.add(result.winner.pid);
    }
    return out;
  }

  /** Distinct joined guests with an open connection (two tabs count once). */
  private joinedPids(before = Infinity) {
    const pids = new Set<string>();
    for (const ws of this.ctx.getWebSockets("guest")) {
      const att = ws.deserializeAttachment() as Attachment;
      if (att.joined && att.joinedAt! < before && ws.readyState === WebSocket.OPEN) pids.add(att.pid);
    }
    return pids;
  }

  private playerCount() {
    return this.joinedPids().size;
  }

  /** Clicker: the running top ten, to host screens only, at most twice a second. */
  private scheduleLive() {
    this.liveTimer ??= setTimeout(() => {
      this.liveTimer = undefined;
      if (this.state.status !== "PLAYING") return;
      let totalClicks = 0;
      for (const v of this.scores.values()) totalClicks += v;
      const top = [...this.scores].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([pid, value]) => ({
        nickname: this.nickname(pid),
        value,
      }));
      for (const ws of this.ctx.getWebSockets("host")) this.send(ws, { t: "live", top, totalClicks });
    }, LIVE_MS);
  }

  private submitted() {
    // DOUBLE STOP: both stops in for the running bout (see games/double.ts for the layout).
    if (this.state.slug === "double") {
      return this.sql.exec<{ n: number }>(
        `SELECT COUNT(*) AS n FROM entries WHERE round = ?1 AND value / 10000000000 = ?2 AND value % 100000 != 0`, this.state.round, this.state.revealIndex,
      ).one().n;
    }
    // 가위 바위 보: hands played in the running bout only.
    const unit = this.state.slug === "rps" ? 4 ** this.state.revealIndex : 0;
    return this.sql.exec<{ n: number }>(
      `SELECT COUNT(*) AS n FROM entries WHERE round = ?1 AND (?2 = 0 OR (value / ?2) % 4 != 0)`, this.state.round, unit,
    ).one().n;
  }

  /** Broadcast the head count at most once a second, however many people join at once. */
  private scheduleCount() {
    this.countTimer ??= setTimeout(() => {
      this.countTimer = undefined;
      const msg: ServerMsg = { t: "count", ...this.counts() };
      for (const ws of this.ctx.getWebSockets()) this.send(ws, msg);
    }, 1000);
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // socket already gone; the close handler updates the count
    }
  }
}
