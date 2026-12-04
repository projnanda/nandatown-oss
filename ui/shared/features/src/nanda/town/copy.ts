/**
 * Every user-facing Town string (issue #12). Imports only `tuning.ts`: the edition's nav entry reads `copy.nav`, so
 * this file lands in the shell's entry chunk and must stay light.
 */
import { NEW_WITHIN_DAYS } from './tuning'

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** An agent handling a request right now; said once, everywhere. */
const ACTIVE_NOW = 'Active now'

export const copy = {
  nav: 'Town',
  activeNow: ACTIVE_NOW,
  title: 'Town',
  description:
    'Your agent landscape: what runs as agents, which services they use, and what’s new.',
  /** "4 agents (1 new) · 6 services (1 new) · 5 connections" */
  summary: (
    agents: number,
    newAgents: number,
    services: number,
    newServices: number,
    links: number,
  ) =>
    `${count(agents, 'agent', 'agents')} (${newAgents} new) · ${count(services, 'service', 'services')} (${newServices} new) · ${count(links, 'connection', 'connections')}`,
  progress: {
    pending: (n: number) => `Still checking what ${count(n, 'agent uses', 'agents use')}…`,
    failed: (n: number) => `Couldn’t read what ${count(n, 'agent uses', 'agents use')}.`,
  },
  newBadge: 'New',
  /** Read after the badge by screen readers; sighted users get it as the badge's tooltip. */
  newHint: `added in the last ${NEW_WITHIN_DAYS} days`,
  unknownDate: '—',
  unknownDateLabel: 'Unknown',
  loading: 'Loading the town',
  error: 'Couldn’t load the town’s agents.',
  retry: 'Try again',
  catalogMissing: {
    title: 'Couldn’t read the MCP catalog',
    body: 'The services below are the ones agents use. Their dates, and services no agent uses, appear once the catalog loads.',
  },
  kind: {
    server: 'MCP server',
    app: 'App',
    'always-on': 'Always on',
  },
  views: {
    label: 'How to show the town',
    map: 'Map',
    table: 'Table',
  },
  map: {
    /** The drawing's name; the Table view holds the details. */
    label: (agents: number, harnesses: number, services: number, roads: number) =>
      `Town map: ${count(agents, 'agent', 'agents')}${harnesses ? ` and ${count(harnesses, 'coding harness', 'coding harnesses')}` : ''} on the left, ${count(services, 'service', 'services')} on the right, ${count(roads, 'road', 'roads')} between them`,
    /** The one building that stands for every coding harness. */
    harnesses: (n: number) => count(n, 'coding harness', 'coding harnesses'),
    agents: 'Agents',
    services: 'Services',
    /** The scrolling box around the drawing (it scrolls sideways on narrow screens). */
    region: 'Town map',
    help: 'Select a building to see what it connects to. Arrow keys move between buildings; Escape clears the selection.',
  },
  /** What each building says when it is focused: what it is, then what it connects. */
  names: {
    agent: (label: string, status: string, isNew: boolean, active: boolean, uses: string) =>
      [
        label,
        'agent',
        status.toLowerCase(),
        ...(isNew ? ['new'] : []),
        ...(active ? [ACTIVE_NOW.toLowerCase()] : []),
        uses,
      ].join(', '),
    service: (label: string, kind: string, isNew: boolean, usedBy: string) =>
      [label, kind, ...(isNew ? ['new'] : []), usedBy].join(', '),
    harnesses: (n: number) =>
      `${count(n, 'coding harness', 'coding harnesses')}, their own MCP setup`,
    kind: { server: 'MCP server', app: 'app', 'always-on': 'always on' },
    uses: (n: number) => (n ? `uses ${count(n, 'service', 'services')}` : 'uses no services'),
    usesPending: 'services not read yet',
    usesFailed: 'services could not be read',
    usedBy: (n: number) => `used by ${count(n, 'agent', 'agents')}`,
    usedBySoFar: (n: number) => `used by ${count(n, 'agent', 'agents')} so far, still checking`,
    usedByAtLeast: (n: number) => `used by at least ${count(n, 'agent', 'agents')}`,
    usedByEvery: 'used by every deployed agent',
    usedByNone: 'no agent uses it yet',
    usedByUnknown: 'users not known yet',
  },
  details: {
    label: 'Selected building',
    nothing: 'Nothing selected',
    uses: 'Uses',
    usedBy: 'Used by',
    added: 'Added',
    agent: 'Agent',
    harnesses: (n: number) =>
      `${n === 1 ? 'This coding harness brings' : `These ${n} coding harnesses bring`} their own MCP setup, so they use no gateway services. The Table view lists each one.`,
  },
  legend: {
    label: 'Map key',
    /** The flows list holds the viewer's own requests, so traffic is only theirs. */
    traffic: {
      moving: 'Moving dots: the agent is handling a request you started',
      still: 'Dots: the agent is handling a request you started',
    },
    pause: 'Pause traffic',
    items: {
      running: 'Agent, running',
      idle: 'Agent, not running',
      harness: 'Coding harness',
      server: 'MCP server',
      app: 'App',
      alwaysOn: 'Always on, for every deployed agent',
      road: 'Road: the agent uses the service; a dot marks where it lands',
      unused: 'Faint, dashed roof: no agent uses it yet',
      flag: `Flag: new in the last ${NEW_WITHIN_DAYS} days`,
    },
  },
  agents: {
    heading: 'Agents',
    caption: 'Agents: what runs as an agent, and the services each one uses',
    columns: {
      agent: 'Agent',
      does: 'What it does',
      status: 'Status',
      services: 'Services it uses',
      added: 'Added',
    },
    noDescription: 'No description yet',
    noServices: 'None',
    onlyAlwaysOn: 'Only the always-on services',
    servicesLoading: 'Checking…',
    servicesUnknown: 'Couldn’t read its services',
    harness: 'Its own MCP setup (a coding harness)',
  },
  services: {
    heading: 'Services',
    caption: 'Services: the MCP servers and apps agents use, and the agents that use each one',
    columns: { service: 'Service', usedBy: 'Used by', added: 'Added' },
    unused: 'No agent uses it yet',
    usedByPending: 'None found yet, still checking',
    usedByFailed: 'None found, but some agents couldn’t be read',
    everyAgent: 'Every deployed agent (always on)',
    notShared: 'Not shared with you',
  },
  empty: {
    title: 'No agents or services yet',
    hint: 'Deploy an agent or connect an MCP server, and it appears here.',
    action: 'Go to Agents',
  },
}
