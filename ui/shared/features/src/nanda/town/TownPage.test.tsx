/**
 * The Town page (issue #12) against controlled API answers: the sidebar entry, the summary, the agents table (what each
 * one does, its status, the services it uses, whether it is new) and the services table (who uses each one, its kind),
 * reads that are pending or failed, a coding harness that is never queried, a missing catalog, and the empty town.
 */
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { renderApp } from '@nasiko/testing/renderApp'
import { recordRequests, server } from '@nasiko/testing/setup'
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
  provider_type: 'mcp_server',
  is_active: true,
  created_at: daysAgo(400),
  is_owner: true,
  tool_count: 3,
  is_connected: true,
  ...over,
})
/** One `my-connections` row: a connector enabled on the agent, with the viewer's standing. */
const uses = (id: string, over: Record<string, unknown> = {}) => ({
  connector_id: id,
  name: id,
  status: 'ready',
  ...over,
})

type Reads = Record<string, object[] | 'error' | 'never'>

function serve(agents: object[], connectors: object[] | 'error', reads: Reads) {
  server.use(
    http.get('/api/agents', () => HttpResponse.json(agents)),
    http.get('/api/mcp/connectors', () =>
      connectors === 'error'
        ? HttpResponse.json({ error: 'boom' }, { status: 500 })
        : HttpResponse.json({ data: { created_by_you: connectors, shared_with_you: [] } }),
    ),
    http.get('/api/mcp/agents/:agentId/my-connections', async ({ params }) => {
      const answer = reads[String(params.agentId)] ?? []
      if (answer === 'never') await delay('infinite')
      if (answer === 'error') return HttpResponse.json({ error: 'boom' }, { status: 500 })
      return HttpResponse.json({ data: { connectors: answer } })
    }),
  )
}

const agentsTable = () => screen.findByRole('table', { name: copy.agents.caption })
const servicesTable = () => screen.findByRole('table', { name: copy.services.caption })
const rowOf = (table: HTMLElement, name: RegExp) => within(table).getByRole('row', { name })

describe('Town page', () => {
  it('is in the sidebar and shows who uses what, from each agent’s own list', async () => {
    serve(
      [
        agent('billing', {
          display_name: 'Billing bot',
          description: 'Reconciles invoices',
          created_at: daysAgo(2),
        }),
        agent('support', { status: 'parked', skills: [{ name: 'Answer tickets' }] }),
        agent('coder', { is_coding_agent: true }),
        agent('quiet'),
      ],
      [
        connector('stripe', { display_name: 'Stripe' }),
        connector('zendesk', { display_name: 'Zendesk', created_at: daysAgo(5) }),
        connector('unused', { display_name: 'Unused CRM' }),
        connector('workspace', { display_name: 'Workspace', provider_type: 'system' }),
      ],
      {
        billing: [uses('stripe'), uses('workspace', { provider_type: 'system' })],
        support: [
          uses('stripe', { status: 'needs_connection' }),
          uses('zendesk'),
          uses('gmail', { provider_type: 'composio', display_name: 'Gmail' }),
          uses('crm', { display_name: 'Private CRM', status: 'not_shared' }),
        ],
        quiet: [uses('workspace', { provider_type: 'system' })],
      },
    )
    const requests = recordRequests()
    renderApp('/town?view=table')

    expect(await screen.findByRole('heading', { name: copy.title, level: 1 })).toBeInTheDocument()
    const nav = screen
      .getAllByRole('link', { name: copy.nav })
      .find((l) => l.getAttribute('href') === '/town')
    expect(nav).toBeDefined()
    expect(await screen.findByText(copy.summary(4, 1, 6, 1, 5))).toBeInTheDocument()

    const agents = await agentsTable()
    const billing = rowOf(agents, /Billing bot/)
    expect(within(billing).getByRole('rowheader')).toHaveTextContent('Billing bot')
    expect(within(billing).getByText('Reconciles invoices')).toBeInTheDocument()
    expect(within(billing).getByText(copy.newBadge)).toBeInTheDocument()
    expect(within(billing).getByRole('link', { name: 'Billing bot' })).toHaveAttribute(
      'href',
      '/agents/billing',
    )
    expect(within(billing).getByRole('link', { name: 'Stripe' })).toHaveAttribute(
      'href',
      '/mcp/stripe',
    )
    expect(within(billing).queryByText('Workspace')).toBeNull()
    const support = rowOf(agents, /support/)
    expect(within(support).getByText('Answer tickets')).toBeInTheDocument()
    expect(within(support).getByText('Parked')).toBeInTheDocument()
    expect(within(support).getByText('Gmail')).toBeInTheDocument()
    expect(within(support).getByText('Private CRM')).toBeInTheDocument()
    expect(within(support).queryByText(copy.newBadge)).toBeNull()
    expect(within(rowOf(agents, /coder/)).getByText(copy.agents.harness)).toBeInTheDocument()
    expect(within(rowOf(agents, /quiet/)).getByText(copy.agents.onlyAlwaysOn)).toBeInTheDocument()

    const services = await servicesTable()
    const stripe = rowOf(services, /Stripe/)
    expect(within(stripe).getByRole('link', { name: 'Billing bot' })).toBeInTheDocument()
    expect(within(stripe).getByRole('link', { name: 'support' })).toBeInTheDocument()
    expect(within(stripe).getByText(copy.kind.server)).toBeInTheDocument()
    expect(
      within(rowOf(services, /Unused CRM/)).getByText(copy.services.unused),
    ).toBeInTheDocument()
    const workspace = rowOf(services, /Workspace/)
    expect(within(workspace).getByText(copy.services.everyAgent)).toBeInTheDocument()
    expect(within(workspace).getByRole('link', { name: 'Workspace' })).toHaveAttribute(
      'href',
      '/mcp/workspace',
    )
    expect(within(rowOf(services, /Gmail/)).getByText(copy.kind.app)).toBeInTheDocument()
    const crm = rowOf(services, /Private CRM/)
    expect(within(crm).getByText(copy.services.notShared)).toBeInTheDocument()
    expect(within(crm).queryByRole('link', { name: 'Private CRM' })).toBeNull()
    expect(within(rowOf(services, /Zendesk/)).getByText(copy.newBadge)).toBeInTheDocument()

    const read = requests.urls
      .map((u) => u.pathname)
      .filter((p) => p.startsWith('/api/mcp/agents/'))
    requests.stop()
    expect(new Set(read)).toEqual(
      new Set(['billing', 'support', 'quiet'].map((id) => `/api/mcp/agents/${id}/my-connections`)),
    )
  })

  it('never calls a service unused while an agent is still being read', async () => {
    serve([agent('slow')], [connector('stripe', { display_name: 'Stripe' })], { slow: 'never' })
    renderApp('/town?view=table')
    const services = await servicesTable()
    expect(
      within(rowOf(services, /Stripe/)).getByText(copy.services.usedByPending),
    ).toBeInTheDocument()
    expect(within(services).queryByText(copy.services.unused)).toBeNull()
    expect(
      within(rowOf(await agentsTable(), /slow/)).getByText(copy.agents.servicesLoading),
    ).toBeInTheDocument()
    expect(screen.getByText(copy.progress.pending(1))).toBeInTheDocument()
  })

  it('says when an agent’s services could not be read, and does not call its services unused', async () => {
    serve([agent('flaky')], [connector('stripe', { display_name: 'Stripe' })], { flaky: 'error' })
    renderApp('/town?view=table')
    const agents = await agentsTable()
    expect(
      await within(rowOf(agents, /flaky/)).findByText(copy.agents.servicesUnknown),
    ).toBeInTheDocument()
    const services = await servicesTable()
    expect(
      within(rowOf(services, /Stripe/)).getByText(copy.services.usedByFailed),
    ).toBeInTheDocument()
    expect(within(services).queryByText(copy.services.unused)).toBeNull()
    expect(screen.getByText(copy.progress.failed(1))).toBeInTheDocument()

    serve([agent('flaky')], [connector('stripe', { display_name: 'Stripe' })], {
      flaky: [uses('stripe')],
    })
    await userEvent.click(screen.getByRole('button', { name: copy.retry }))
    expect(
      await within(rowOf(await agentsTable(), /flaky/)).findByRole('link', { name: 'Stripe' }),
    ).toBeInTheDocument()
    expect(screen.queryByText(copy.progress.failed(1))).toBeNull()
  })

  it('says "None" for an agent that uses no services, and an unknown date as such', async () => {
    serve([agent('idle', { created_at: null })], [connector('stripe')], { idle: [] })
    renderApp('/town?view=table')
    const idle = rowOf(await agentsTable(), /idle/)
    expect(await within(idle).findByText(copy.agents.noServices)).toBeInTheDocument()
    expect(within(idle).getByText(copy.unknownDateLabel)).toBeInTheDocument()
  })

  it('still shows the agents when the MCP catalog cannot be read', async () => {
    serve([agent('billing')], 'error', { billing: [uses('stripe', { display_name: 'Stripe' })] })
    renderApp('/town?view=table')
    expect(await screen.findByText(copy.catalogMissing.title)).toBeInTheDocument()
    const services = await servicesTable()
    const stripe = rowOf(services, /Stripe/)
    expect(await within(stripe).findByRole('link', { name: 'billing' })).toBeInTheDocument()
    expect(within(stripe).queryByText(copy.services.notShared)).toBeNull()
  })

  it('says so when the agents cannot be loaded, and tries again on request', async () => {
    serve([], [], {})
    server.use(http.get('/api/agents', () => HttpResponse.json({ error: 'boom' }, { status: 500 })))
    renderApp('/town?view=table')
    expect(await screen.findByText(copy.error)).toBeInTheDocument()

    serve([agent('back')], [], { back: [] })
    await userEvent.click(screen.getByRole('button', { name: copy.retry }))
    expect(within(await agentsTable()).getByRole('row', { name: /back/ })).toBeInTheDocument()
  })

  it('shows an empty town with a way to add the first agent', async () => {
    serve([], [], {})
    renderApp('/town?view=table')
    expect(await screen.findByText(copy.empty.title)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: copy.empty.action })).toHaveAttribute('href', '/agents')
  })
})
