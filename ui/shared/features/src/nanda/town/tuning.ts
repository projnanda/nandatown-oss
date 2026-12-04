/**
 * The Town's numbers. Dependency-free on purpose: the edition's nav entry reads the Town's copy, which reads this, so
 * nothing here may pull the MCP feature (or anything else) into the shell's entry chunk.
 */

/** Added within this many days, an agent or a service counts as new. */
export const NEW_WITHIN_DAYS = 30

/** A creation date at most this far ahead of the browser's clock is skew, and counts as new; further ahead, not. */
export const FUTURE_SKEW_MS = 86_400_000

/** At most this many per-agent service reads in flight, like the MCP tab's tool reads (`TOOL_READ_CONCURRENCY`). */
export const TOWN_READ_CONCURRENCY = 4

/** How often the map asks which agents are handling a request right now (running flows). */
export const ACTIVE_POLL_MS = 10_000

/** One page of running flows is plenty to say which agents are busy; the Flows page has the full list. */
export const RUNNING_FLOWS_LIMIT = 100

/** One lap of a road for a traffic dot, in seconds. */
export const TRAFFIC_LAP_S = 2.4

/** At most this many roads carry moving dots; the rest hold still dots, so a busy town stays light to draw. */
export const MAX_MOVING_ROADS = 40

/** How far a selection on the map draws back what it does not connect to (opacity). Names stay readable. */
export const DRAWN_BACK = { building: 0.3, road: 0.12, name: 0.6 } as const
