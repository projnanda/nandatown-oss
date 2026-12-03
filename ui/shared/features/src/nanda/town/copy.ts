/** Every user-facing Town string (issue #12). */
import { NEW_WITHIN_DAYS } from './model'

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export const copy = {
  nav: 'Town',
  title: 'Town',
  description: 'Your agent landscape: what runs as agents, which services they use, and what’s new.',
  /** "2 agents (1 new) · 3 services (1 new) · 3 connections" */
  summary: (agents: number, newAgents: number, services: number, newServices: number, links: number) =>
    `${count(agents, 'agent', 'agents')} (${newAgents} new) · ${count(services, 'service', 'services')} (${newServices} new) · ${count(links, 'connection', 'connections')}`,
  newBadge: 'New',
  newHint: `Added in the last ${NEW_WITHIN_DAYS} days`,
  loading: 'Loading the town',
  error: 'Couldn’t load the town. Try again in a moment.',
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
    servicesLoading: 'Loading…',
    servicesUnknown: 'Couldn’t read its services',
  },
  services: {
    heading: 'Services',
    caption: 'Services: the MCP connectors agents can use, and the agents that use each one',
    columns: { service: 'Service', usedBy: 'Used by', status: 'Status', added: 'Added' },
    unused: 'No agent uses it yet',
    active: 'Active',
    inactive: 'Inactive',
    unknown: 'Not in your catalog',
  },
  unknownDate: '—',
  empty: {
    title: 'No agents or services yet',
    hint: 'Deploy an agent or connect an MCP server, and it appears here.',
    action: 'Go to Agents',
  },
}
