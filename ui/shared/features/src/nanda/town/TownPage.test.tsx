/**
 * The Town page (issue #12) against controlled API answers: the sidebar entry, the summary, the agents table (what each
 * one does, its status, the services it uses, whether it is new) and the services table (who uses each one), links to
 * the agent and MCP pages, an agent whose services could not be read, and the empty town.
 */
import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { renderApp } from '@nasiko/testing/renderApp'
import { server } from '@nasiko/testing/setup'
import { copy } from './copy'

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

const agent = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: id,
  owner_id: 'u1',
  status: 'running',
  created_at: daysAgo(400),
  updated_at: daysAgo(1),
  metadata: {},
  tags: [],
  skills: [],
  ...over,
})
const connector = (id: string, over: Record<string, unknown> = {}) => ({
  connector_id: id,
  name: id,
  is_active: true,
  created_at: daysAgo(400),
  is_owner: true,
  tool_count: 3,
  is_connected: true,
  ...over,
})

function serve(
  agents: object[],
  connectors: object[],
  uses: Record<string, object[] | 'error'>,
) {
  server.use(
    http.get('/api/agents', () => HttpResponse.json(agents)),
    http.get('/api/mcp/connectors', () =>
      HttpResponse.json({ data: { created_by_you: connectors, shared_with_you: [] } }),
    ),
    http.get('/api/mcp/agents/:agentId/connectors', ({ params }) => {
      const answer = uses[String(params.agentId)] ?? []
      if (answer === 'error') return HttpResponse.json({ error: 'boom' }, { status: 500 })
      return HttpResponse.json({ data: { connectors: answer } })
    }),
  )
}

const uses = (id: string, enabled = true) => ({ connector_id: id, name: id, enabled })

describe('Town page', () => {
  it('is in the sidebar and shows the landscape in two tables', async () => {
    serve(
      [
        agent('billing', {
          display_name: 'Billing bot',
          description: 'Reconciles invoices',
          created_at: daysAgo(2),
        }),
        agent('support', { status: 'parked', skills: [{ name: 'Answer tickets' }] }),
      ],
      [
        connector('stripe', { display_name: 'Stripe' }),
        connector('zendesk', { display_name: 'Zendesk', created_at: daysAgo(5) }),
        connector('unused', { display_name: 'Unused CRM', is_active: false }),
      ],
      { billing: [uses('stripe')], support: [uses('stripe'), uses('zendesk')] },
    )
    renderApp('/town')

    expect(await screen.findByRole('heading', { name: copy.title, level: 1 })).toBeInTheDocument()
    const nav = screen.getAllByRole('link', { name: copy.nav }).find((l) => l.getAttribute('href') === '/town')
    expect(nav).toBeDefined()

    expect(await screen.findByText(copy.summary(2, 1, 3, 1, 3))).toBeInTheDocument()

    const agents = screen.getByRole('table', { name: copy.agents.caption })
    const billing = within(agents).getByRole('row', { name: /Billing bot/ })
    expect(within(billing).getByText('Reconciles invoices')).toBeInTheDocument()
    expect(within(billing).getByText(copy.newBadge)).toBeInTheDocument()
    expect(within(billing).getByRole('link', { name: 'Billing bot' })).toHaveAttribute('href', '/agents/billing')
    expect(within(billing).getByRole('link', { name: 'Stripe' })).toHaveAttribute('href', '/mcp/stripe')
    const support = within(agents).getByRole('row', { name: /support/ })
    expect(within(support).getByText('Answer tickets')).toBeInTheDocument()
    expect(within(support).getByText('Parked')).toBeInTheDocument()
    expect(within(support).queryByText(copy.newBadge)).toBeNull()

    const services = screen.getByRole('table', { name: copy.services.caption })
    const stripe = within(services).getByRole('row', { name: /Stripe/ })
    expect(within(stripe).getByRole('link', { name: 'Billing bot' })).toBeInTheDocument()
    expect(within(stripe).getByRole('link', { name: 'support' })).toBeInTheDocument()
    const unused = within(services).getByRole('row', { name: /Unused CRM/ })
    expect(within(unused).getByText(copy.services.unused)).toBeInTheDocument()
    expect(within(unused).getByText(copy.services.inactive)).toBeInTheDocument()
  })

  it('says when an agent’s services could not be read, instead of showing none', async () => {
    serve([agent('flaky')], [connector('stripe')], { flaky: 'error' })
    renderApp('/town')
    const agents = await screen.findByRole('table', { name: copy.agents.caption })
    const flaky = within(agents).getByRole('row', { name: /flaky/ })
    expect(await within(flaky).findByText(copy.agents.servicesUnknown)).toBeInTheDocument()
  })

  it('says "None" for an agent that uses no services, and lists unknown dates as a dash', async () => {
    serve([agent('idle', { created_at: null })], [connector('stripe')], { idle: [uses('stripe', false)] })
    renderApp('/town')
    const agents = await screen.findByRole('table', { name: copy.agents.caption })
    const idle = within(agents).getByRole('row', { name: /idle/ })
    expect(await within(idle).findByText(copy.agents.noServices)).toBeInTheDocument()
    expect(within(idle).getByText(copy.unknownDate)).toBeInTheDocument()
  })

  it('says so when the town cannot be loaded', async () => {
    serve([], [], {})
    server.use(http.get('/api/agents', () => HttpResponse.json({ error: 'boom' }, { status: 500 })))
    renderApp('/town')
    expect(await screen.findByText(copy.error)).toBeInTheDocument()
  })

  it('shows an empty town with a way to add the first agent', async () => {
    serve([], [], {})
    renderApp('/town')
    expect(await screen.findByText(copy.empty.title)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: copy.empty.action })).toHaveAttribute('href', '/agents')
  })
})
