/**
 * The Town map (issue #12, slice 1b) through the real app: the default view, every building drawn and named, a road
 * per link with its ends marked, New flags, idle agents and unused services marked, the legend, the scroll region, and
 * the switch to the table view, kept in the URL.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { renderApp } from '@nasiko/testing/renderApp'
import { server } from '@nasiko/testing/setup'
import { copy } from './copy'
import { ACTIVE_POLL_MS } from './tuning'

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

function serveTown(pending = false, drop: readonly string[] = [], running: readonly string[] = []) {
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
      HttpResponse.json(
        [
          agent('billing', { display_name: 'Billing bot', created_at: daysAgo(2) }),
          agent('support', { status: 'parked' }),
          agent('coder', { is_coding_agent: true }),
        ].filter((a) => !drop.includes(a.id)),
      ),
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
    // Running flows: the agents handling a request right now are their root agents.
    http.get('/api/flows', ({ request }) => {
      const status = new URL(request.url).searchParams.get('status')
      const data = running.map((id, k) => ({
        flow_id: `flow-${k}`,
        root_agent_id: id,
        status: 'running',
        created_at: daysAgo(0),
      }))
      return HttpResponse.json({
        data: !status || status === 'running' ? data : [],
        total: data.length,
      })
    }),
    http.get('/api/mcp/agents/:agentId/my-connections', async ({ params }) => {
      if (pending) await delay('infinite')
      return HttpResponse.json({ data: { connectors: reads[String(params.agentId)] ?? [] } })
    }),
  )
}

const map = () => screen.findByRole('group', { name: copy.map.label(2, 1, 4, 3) })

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
    const drawing = await screen.findByRole('group', { name: copy.map.label(2, 1, 4, 0) })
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
    expect(within(legend).getByText(copy.legend.traffic.moving)).toBeInTheDocument()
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
      expect(screen.queryByRole('group', { name: copy.map.label(2, 1, 4, 3) })).toBeNull(),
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

  it('names every building as a button that says what it is and what it connects', async () => {
    serveTown()
    renderApp('/town')
    const drawing = await map()
    for (const name of [
      'Billing bot, agent, running, new, uses 2 services',
      'support, agent, parked, uses 1 service',
      '1 coding harness, their own MCP setup',
      'Stripe, MCP server, used by 1 agent',
      'Zendesk, MCP server, used by 2 agents',
      'Workspace, always on, used by every deployed agent',
      'Unused CRM, MCP server, no agent uses it yet',
    ])
      expect(within(drawing).getByRole('button', { name })).toBeInTheDocument()
    expect(drawing).toHaveAccessibleDescription(copy.map.help)
  })

  it('selects a building: lights its roads, dims the rest, and describes it below', async () => {
    serveTown()
    renderApp('/town')
    const drawing = await map()
    const billing = within(drawing).getByRole('button', { name: /^Billing bot,/ })
    await userEvent.click(billing)
    expect(billing).toHaveAttribute('aria-pressed', 'true')
    const lit = [...drawing.querySelectorAll('[data-road][data-lit]')].map((r) =>
      r.getAttribute('data-road'),
    )
    expect(lit).toEqual(['billing->stripe', 'billing->zendesk'])
    expect(drawing.querySelector('[data-building="agent:support"]')).toHaveAttribute('data-dimmed')
    expect(drawing.querySelector('[data-building="service:stripe"]')).not.toHaveAttribute(
      'data-dimmed',
    )

    const details = screen.getByRole('region', { name: copy.details.label })
    expect(within(details).getByRole('heading', { name: 'Billing bot' })).toBeInTheDocument()
    expect(within(details).getByRole('link', { name: 'Billing bot' })).toHaveAttribute(
      'href',
      '/agents/billing',
    )
    expect(within(details).getByRole('link', { name: 'Stripe' })).toHaveAttribute(
      'href',
      '/mcp/stripe',
    )
    expect(within(details).getByRole('link', { name: 'Zendesk' })).toBeInTheDocument()

    await userEvent.click(billing)
    expect(billing).toHaveAttribute('aria-pressed', 'false')
    expect(drawing.querySelectorAll('[data-dimmed]')).toHaveLength(0)
    expect(within(details).getByText(copy.map.help)).toBeInTheDocument()
  })

  it('describes a service and the agents that use it', async () => {
    serveTown()
    renderApp('/town')
    const drawing = await map()
    await userEvent.click(within(drawing).getByRole('button', { name: /^Zendesk,/ }))
    const details = screen.getByRole('region', { name: copy.details.label })
    expect(within(details).getByRole('heading', { name: 'Zendesk' })).toBeInTheDocument()
    expect(within(details).getByRole('link', { name: 'Billing bot' })).toHaveAttribute(
      'href',
      '/agents/billing',
    )
    expect(within(details).getByRole('link', { name: 'support' })).toBeInTheDocument()
    const lit = [...drawing.querySelectorAll('[data-road][data-lit]')].map((r) =>
      r.getAttribute('data-road'),
    )
    expect(lit).toEqual(['billing->zendesk', 'support->zendesk'])
  })

  it('explains the coding harnesses when their building is selected', async () => {
    serveTown()
    renderApp('/town')
    const drawing = await map()
    await userEvent.click(within(drawing).getByRole('button', { name: /coding harness/ }))
    const details = screen.getByRole('region', { name: copy.details.label })
    expect(within(details).getByText(copy.details.harnesses(1))).toBeInTheDocument()
  })

  it('is one tab stop: Tab enters and leaves, arrows follow the screen, Enter and Space select', async () => {
    serveTown()
    renderApp('/town')
    const drawing = await map()
    const buttons = within(drawing).getAllByRole('button')
    expect(buttons.filter((b) => b.getAttribute('tabindex') === '0')).toHaveLength(1)
    const first = within(drawing).getByRole('button', { name: /^Billing bot,/ })
    expect(first).toHaveAttribute('tabindex', '0')

    // From the Map tab, Tab reaches the map's one tab stop (the tab panel may take one on the way).
    act(() => screen.getByRole('tab', { name: copy.views.map }).focus())
    for (let presses = 0; presses < 2 && !drawing.contains(document.activeElement); presses += 1)
      await userEvent.tab()
    expect(first).toHaveFocus()

    // support stands down-left of Billing bot: the only building to its left.
    await userEvent.keyboard('{ArrowLeft}')
    const support = within(drawing).getByRole('button', { name: /^support,/ })
    expect(support).toHaveFocus()
    expect(support).toHaveAttribute('tabindex', '0')
    expect(first).toHaveAttribute('tabindex', '-1')
    await userEvent.keyboard('{Enter}')
    expect(support).toHaveAttribute('aria-pressed', 'true')
    await userEvent.keyboard(' ')
    expect(support).toHaveAttribute('aria-pressed', 'false')

    // Keys with a modifier belong to the browser (Alt+Left is Back).
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}')
    expect(support).toHaveFocus()

    await userEvent.keyboard('{End}')
    const zendesk = within(drawing).getByRole('button', { name: /^Zendesk,/ })
    expect(zendesk).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard('{Escape}')
    expect(within(drawing).queryAllByRole('button', { pressed: true })).toHaveLength(0)
    await userEvent.keyboard('{Home}')
    expect(first).toHaveFocus()

    await userEvent.tab()
    expect(drawing.contains(document.activeElement)).toBe(false)
  })

  it('selects the building a name belongs to when the name is clicked', async () => {
    serveTown()
    renderApp('/town')
    const drawing = await map()
    await userEvent.click(within(drawing).getByText('Billing bot'))
    const billing = within(drawing).getByRole('button', { name: /^Billing bot,/ })
    expect(billing).toHaveAttribute('aria-pressed', 'true')
    // Focus follows, so the arrow keys carry on from there.
    expect(billing).toHaveFocus()
  })

  it('reads each building once: drawn names and captions are hidden, the card is not live', async () => {
    serveTown()
    renderApp('/town')
    const drawing = await map()
    expect(within(drawing).getByText('Billing bot').closest('g')).toHaveAttribute(
      'aria-hidden',
      'true',
    )
    expect(within(drawing).getByText(copy.map.agents).closest('g')).toHaveAttribute(
      'aria-hidden',
      'true',
    )
    expect(screen.getByRole('region', { name: copy.details.label })).not.toHaveAttribute(
      'aria-live',
    )
  })

  it('keeps the agents an always-on service serves bright, and the service for each agent', async () => {
    serveTown()
    renderApp('/town')
    const drawing = await map()
    await userEvent.click(within(drawing).getByRole('button', { name: /^Workspace,/ }))
    expect(drawing.querySelector('[data-building="agent:billing"]')).not.toHaveAttribute(
      'data-dimmed',
    )
    expect(drawing.querySelector('[data-building="agent:support"]')).not.toHaveAttribute(
      'data-dimmed',
    )
    expect(drawing.querySelector('[data-building="harnesses"]')).toHaveAttribute('data-dimmed')

    await userEvent.click(within(drawing).getByRole('button', { name: /^Billing bot,/ }))
    expect(drawing.querySelector('[data-building="service:workspace"]')).not.toHaveAttribute(
      'data-dimmed',
    )
  })

  it('keeps keyboard focus in the map when the focused building goes away', async () => {
    serveTown()
    const { queryClient } = renderApp('/town')
    const drawing = await map()
    act(() =>
      within(drawing)
        .getByRole('button', { name: /^support,/ })
        .focus(),
    )
    serveTown(false, ['support'])
    await act(() => queryClient.invalidateQueries())
    await waitFor(() =>
      expect(within(drawing).queryByRole('button', { name: /^support,/ })).toBeNull(),
    )
    expect(drawing.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).toHaveAttribute('role', 'button')
  })

  it('leaves focus where the user moved it when the map redraws', async () => {
    serveTown()
    const { queryClient } = renderApp('/town')
    const drawing = await map()
    act(() =>
      within(drawing)
        .getByRole('button', { name: /^support,/ })
        .focus(),
    )
    const tableTab = screen.getByRole('tab', { name: copy.views.table })
    act(() => tableTab.focus())
    serveTown(false, ['support'])
    await act(() => queryClient.invalidateQueries())
    await waitFor(() =>
      expect(within(drawing).queryByRole('button', { name: /^support,/ })).toBeNull(),
    )
    expect(tableTab).toHaveFocus()
  })

  it('says a service is used by "at least" its users when some reads failed', async () => {
    serveTown()
    server.use(
      http.get('/api/mcp/agents/support/my-connections', () =>
        HttpResponse.json({ error: 'boom' }, { status: 500 }),
      ),
    )
    renderApp('/town')
    // support's read fails, so its road to Zendesk is unknown: 2 roads, not 3.
    const drawing = await screen.findByRole('group', { name: copy.map.label(2, 1, 4, 2) })
    expect(
      await within(drawing).findByRole('button', {
        name: 'Zendesk, MCP server, used by at least 1 agent',
      }),
    ).toBeInTheDocument()
  })

  it('tells a screen reader when nothing is selected', async () => {
    serveTown()
    renderApp('/town')
    await map()
    const details = screen.getByRole('region', { name: copy.details.label })
    expect(within(details).getByText(copy.details.nothing)).toBeInTheDocument()
  })

  it('runs traffic along the roads of an agent handling a request right now', async () => {
    serveTown(false, [], ['billing'])
    renderApp('/town')
    const drawing = await map()
    const billing = await within(drawing).findByRole('button', {
      name: 'Billing bot, agent, running, new, active now, uses 2 services',
    })
    const traffic = [...drawing.querySelectorAll('[data-traffic]')].map((t) =>
      t.getAttribute('data-traffic'),
    )
    expect(traffic.toSorted()).toEqual(['billing->stripe', 'billing->zendesk'])
    // Two dots per road, both already on it: the second starts half a lap along, never parked at the corner.
    const motions = [...drawing.querySelectorAll('animateMotion')]
    expect(motions).toHaveLength(4)
    for (const m of motions) expect(m.getAttribute('begin')).toMatch(/^(0s|-[\d.]+s)$/)
    // The agent itself is marked busy, roads or not.
    expect(drawing.querySelector('[data-busy="agent:billing"]')).toBeInTheDocument()

    await userEvent.click(billing)
    const details = screen.getByRole('region', { name: copy.details.label })
    expect(within(details).getByText(copy.activeNow, { exact: false })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: copy.views.table }))
    const agents = await screen.findByRole('table', { name: copy.agents.caption })
    expect(
      within(within(agents).getByRole('row', { name: /Billing bot/ })).getByText(copy.activeNow, {
        exact: false,
      }),
    ).toBeInTheDocument()
  })

  it('holds the traffic still, at each road’s middle, when motion is reduced', async () => {
    vi.stubGlobal(
      'matchMedia',
      (query: string) =>
        ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
          onchange: null,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
        }) as unknown as MediaQueryList,
    )
    try {
      serveTown(false, [], ['billing'])
      renderApp('/town')
      const drawing = await map()
      await waitFor(() => expect(drawing.querySelectorAll('[data-traffic]')).toHaveLength(2))
      expect(drawing.querySelectorAll('animateMotion')).toHaveLength(0)
      const at = (selector: string) => {
        const el = drawing.querySelector(selector)
        return [Number(el?.getAttribute('cx')), Number(el?.getAttribute('cy'))]
      }
      for (const road of ['billing->stripe', 'billing->zendesk']) {
        const [fx = 0, fy = 0] = at(`[data-road-end="${road}:from"]`)
        const [tx = 0, ty = 0] = at(`[data-road-end="${road}:to"]`)
        const [dx = 0, dy = 0] = at(`[data-traffic="${road}"] circle`)
        expect(dx).toBeCloseTo((fx + tx) / 2, 1)
        expect(dy).toBeCloseTo((fy + ty) / 2, 1)
      }
      const legend = screen.getByRole('list', { name: copy.legend.label })
      expect(within(legend).getByText(copy.legend.traffic.still)).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('pauses the traffic on request (WCAG 2.2.2), and starts it again', async () => {
    serveTown(false, [], ['billing'])
    renderApp('/town')
    const drawing = await map()
    await waitFor(() => expect(drawing.querySelectorAll('animateMotion')).toHaveLength(4))
    const pause = screen.getByRole('button', { name: copy.legend.pause })
    expect(pause).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(pause)
    expect(pause).toHaveAttribute('aria-pressed', 'true')
    expect(drawing.querySelectorAll('animateMotion')).toHaveLength(0)
    expect(drawing.querySelectorAll('[data-traffic] circle[cx]')).toHaveLength(2)
    await userEvent.click(pause)
    expect(drawing.querySelectorAll('animateMotion')).toHaveLength(4)
  })

  it('asks again every few seconds, and stops the traffic when the request ends', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      serveTown(false, [], ['billing'])
      renderApp('/town')
      const drawing = await map()
      await waitFor(() => expect(drawing.querySelectorAll('[data-traffic]')).toHaveLength(2))
      serveTown(false, [], [])
      await act(() => vi.advanceTimersByTimeAsync(ACTIVE_POLL_MS))
      await waitFor(() => expect(drawing.querySelectorAll('[data-traffic]')).toHaveLength(0))
      expect(
        within(drawing)
          .getByRole('button', { name: /^Billing bot,/ })
          .getAttribute('aria-label'),
      ).not.toContain('active now')
    } finally {
      vi.useRealTimers()
    }
  })
})
