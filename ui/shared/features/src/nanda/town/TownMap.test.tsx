/**
 * The Town map (issue #12, slice 1b) through the real app: the default view, every building drawn and named, a road
 * per link with its ends marked, New flags, idle agents and unused services marked, the legend, the scroll region, and
 * the switch to the table view, kept in the URL.
 */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { renderApp } from '@nasiko/testing/renderApp'
import { server } from '@nasiko/testing/setup'
import { copy } from './copy'

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

function serveTown(pending = false) {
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
  const uses = (id: string) => ({ connector_id: id, name: id, status: 'ready' })
  const reads: Record<string, object[]> = {
    billing: [uses('stripe'), uses('zendesk')],
    support: [uses('zendesk')],
  }
  server.use(
    http.get('/api/agents', () =>
      HttpResponse.json([
        agent('billing', { display_name: 'Billing bot', created_at: daysAgo(2) }),
        agent('support', { status: 'parked' }),
        agent('coder', { is_coding_agent: true }),
      ]),
    ),
    http.get('/api/mcp/connectors', () =>
      HttpResponse.json({
        data: {
          created_by_you: [
            connector('stripe', { display_name: 'Stripe' }),
            connector('zendesk', { display_name: 'Zendesk' }),
            connector('workspace', { display_name: 'Workspace', provider_type: 'system' }),
            connector('crm', { display_name: 'Unused CRM' }),
          ],
          shared_with_you: [],
        },
      }),
    ),
    http.get('/api/mcp/agents/:agentId/my-connections', async ({ params }) => {
      if (pending) await delay('infinite')
      return HttpResponse.json({ data: { connectors: reads[String(params.agentId)] ?? [] } })
    }),
  )
}

const map = () => screen.findByRole('img', { name: copy.map.label(2, 1, 4, 3) })

describe('Town map', () => {
  it('is the default view, and draws every agent and service with a road per link', async () => {
    serveTown()
    renderApp('/town')
    expect(await screen.findByRole('tab', { name: copy.views.map })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    const drawing = await map()
    for (const name of ['Billing bot', 'support', 'Stripe', 'Zendesk', 'Workspace'])
      expect(within(drawing).getByText(name)).toBeInTheDocument()
    expect(drawing.querySelectorAll('[data-road]')).toHaveLength(3)
    // Each road's two ends are marked on top, so one running behind a building still shows where it lands.
    expect(drawing.querySelectorAll('[data-road-end]')).toHaveLength(6)
    expect(drawing.querySelectorAll('[data-new]')).toHaveLength(1)
    expect(drawing.querySelector('[data-building="agent:billing"]')).toHaveAttribute(
      'data-tone',
      'running',
    )
    expect(drawing.querySelector('[data-building="agent:support"]')).toHaveAttribute(
      'data-tone',
      'idle',
    )
    expect(drawing.querySelector('[data-building="service:workspace"]')).toHaveAttribute(
      'data-tone',
      'always-on',
    )
    expect(drawing.querySelector('[data-building="service:crm"]')).toHaveAttribute('data-unused')
    expect(drawing.querySelector('[data-building="service:stripe"]')).not.toHaveAttribute(
      'data-unused',
    )
    expect(screen.getByRole('region', { name: copy.map.region }).contains(drawing)).toBe(true)
  })

  it('never marks a service unused while agents are still being read', async () => {
    serveTown(true)
    renderApp('/town')
    // No read has answered, so no roads yet: the name counts 0.
    const drawing = await screen.findByRole('img', { name: copy.map.label(2, 1, 4, 0) })
    expect(drawing.querySelector('[data-building="service:crm"]')).toBeInTheDocument()
    expect(drawing.querySelectorAll('[data-unused]')).toHaveLength(0)
  })

  it('gathers coding harnesses into one building with their count', async () => {
    serveTown()
    renderApp('/town')
    const drawing = await map()
    expect(within(drawing).getByText(copy.map.harnesses(1))).toBeInTheDocument()
    expect(drawing.querySelector('[data-building="harnesses"]')).toHaveAttribute(
      'data-tone',
      'harness',
    )
    expect(within(drawing).queryByText('coder')).toBeNull()
  })

  it('has a legend that names every kind of building and mark', async () => {
    serveTown()
    renderApp('/town')
    await map()
    const legend = screen.getByRole('list', { name: copy.legend.label })
    for (const entry of Object.values(copy.legend.items))
      expect(within(legend).getByText(entry)).toBeInTheDocument()
  })

  it('switches views in the URL without adding history, and falls back to the map', async () => {
    serveTown()
    const { router } = renderApp('/town')
    await map()
    const before = router.history.length
    await userEvent.click(screen.getByRole('tab', { name: copy.views.table }))
    expect(await screen.findByRole('table', { name: copy.agents.caption })).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.search).toEqual({ view: 'table' }))
    // The map's panel leaves after its exit transition (Base UI), a tick after the tables arrive.
    await waitFor(() =>
      expect(screen.queryByRole('img', { name: copy.map.label(2, 1, 4, 3) })).toBeNull(),
    )
    await userEvent.click(screen.getByRole('tab', { name: copy.views.map }))
    await waitFor(() => expect(router.state.location.search).toEqual({}))
    expect(router.history.length).toBe(before)
  })

  it('opens on the map when the link names an unknown view', async () => {
    serveTown()
    renderApp('/town?view=bogus')
    expect(await map()).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: copy.views.map })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })
})
