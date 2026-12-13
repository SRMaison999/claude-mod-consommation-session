import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const PANNEAU = {
  plugin: 'consommation-session',
  component: 'Pane',
  requestId: 'consommation-session',
  props: {
    title: 'Consommation de la session',
    isFocused: false,
    bodyColumns: 48,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

function preparer(on: On) {
  mock.clock(on, { now: Date.UTC(2026, 11, 13, 9, 5) })
  on('command.register', () => ({ value: { command: 'consommation' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', (_, e) => {
    const texte = e.tool === 'Read' ? 'x'.repeat(4000) : 'y'.repeat(400)
    return { result: {}, text: texte }
  })
}

test('le classement, le total et le dépliage', async ($, on) => {
  preparer(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: 'C:/projet/gros-fichier.md' })
  await $.tool.call({ tool: 'Read', file_path: 'C:/projet/gros-fichier.md' })
  await $.tool.call({ tool: 'Bash', command: 'dotnet test' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANNEAU, surface })
    expect((await ui.find({ type: 'Text', text: /viennent de la lecture de fichiers/ }))?.text).toMatch(/^9\d % /)
    // Le classement est masqué jusqu'au clic sur l'anneau.
    expect(await ui.find({ type: 'Text', text: /Commandes du terminal/ })).toBeFalsy()
    await ui.press({ key: 'anneau' })
    expect(await ui.find({ type: 'Text', text: /Commandes du terminal/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /gros-fichier\.md/ })).toBeFalsy()
    expect((await ui.find({ type: 'Text', text: /^Ce mode/ }))?.text).toBe('Ce mode : 0 token')

    await ui.press({ key: 'lecture' })
    expect(await ui.find({ type: 'Text', text: /gros-fichier\.md/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /2 appels/ })).toBeTruthy()
    await ui.press({ key: 'lecture' })
    await ui.press({ key: 'anneau' })
    expect(await ui.find({ type: 'Text', text: /Commandes du terminal/ })).toBeFalsy()
    await ui.unmount()
  }
})

test("l'historique déjà dans le contexte est repris au chargement", async ($, on) => {
  preparer(on)
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      rateLimits: [],
      context: {
        window: 400000,
        tokens: 180000,
        percent: 45,
        breakdown: {
          categories: [],
          totalTokens: 180000,
          maxTokens: 400000,
          rawMaxTokens: 400000,
          autocompactSource: 'auto',
          percentage: 45,
          gridRows: [],
          model: 'opus',
          memoryFiles: [],
          mcpTools: [],
          agents: [],
          autoCompactThreshold: 367000,
          isAutoCompactEnabled: true,
          apiUsage: null,
          messageBreakdown: {
            toolCallTokens: 0,
            toolResultTokens: 0,
            attachmentTokens: 0,
            assistantMessageTokens: 0,
            userMessageTokens: 0,
            redirectedContextTokens: 0,
            unattributedTokens: 0,
            toolCallsByType: [{ name: 'Read', callTokens: 1000, resultTokens: 59000 }],
            attachmentsByType: [],
          },
        },
      },
    },
  }))
  await $.tool.call({ tool: 'Bash', command: 'dotnet build' })

  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /viennent de/ }))?.text).toMatch(/^100 % viennent de la lecture/)
  expect((await ui.find({ type: 'Text', text: /^Compactage/ }))).toBeTruthy()
  expect((await ui.find({ type: 'Text', text: /^Auto \(400 k\)$/ }))).toBeTruthy()
  expect((await ui.find({ type: 'Text', text: /^tokens depuis \d\d:\d\d$/ }))).toBeTruthy()
  await ui.press({ key: 'anneau' })
  expect(await ui.find({ type: 'Text', text: /Commandes du terminal/ })).toBeTruthy()
  await ui.press({ key: 'lecture' })
  expect(await ui.find({ type: 'Text', text: /^avant le suivi$/ })).toBeTruthy()
  await ui.unmount()
})

test('la limite de compactage se règle depuis le panneau', async ($, on) => {
  preparer(on)
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      rateLimits: [],
      context: {
        window: 400000,
        tokens: 1000,
        percent: 0,
        breakdown: {
          categories: [],
          totalTokens: 1000,
          maxTokens: 400000,
          rawMaxTokens: 400000,
          autocompactSource: 'settings',
          percentage: 0,
          gridRows: [],
          model: 'opus',
          memoryFiles: [],
          mcpTools: [],
          agents: [],
          isAutoCompactEnabled: true,
          apiUsage: null,
        },
      },
    },
  }))
  on('command.list', () => ({ value: [{ name: 'autocompact', description: '' }] }) as never)
  let lance: string | undefined
  on('command.run', (_, e) => {
    if (e.command === 'autocompact') lance = e.args
    return { text: '' }
  })

  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  const select = await ui.find({ type: 'Select' })
  const props = select?.props as { options?: { label?: string }[]; value?: string } | undefined
  expect(props?.value).toBe('400000')
  expect((props?.options ?? []).map(o => o.label)).toEqual([
    'Auto (400 k)',
    '100 k',
    '150 k',
    '200 k',
    '300 k',
    '400 k',
  ])
  await $.ui.select({ plugin: 'consommation-session', key: 'compactage', value: '200000' })
  expect(lance).toBe('200000')
  await ui.unmount()
})

test('rien encore', async ($, on) => {
  preparer(on)
  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Aucun appel d'outil/ })).toBeTruthy()
  expect((await ui.find({ type: 'Text', text: /^0$/ }))?.text).toBe('0')
  await ui.unmount()
})
