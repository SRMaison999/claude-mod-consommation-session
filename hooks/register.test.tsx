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

// Un projet Windows : un .csproj qui ouvre une fenêtre, sous src/.
function projetWindows(on: On, lances: string[][], compilation = { exitCode: 0, stdout: '  Demo.App -> C:\\proj\\src\\Demo.App\\bin\\Debug\\Demo.App.dll\n' }) {
  const magasin = new Map<string, unknown>()
  const fichiers: Record<string, string> = {
    'C:/proj/src/Demo.App/Demo.App.csproj': '<Project><PropertyGroup><OutputType>WinExe</OutputType></PropertyGroup></Project>',
    'C:/proj/tests/Demo.Tests/Demo.Tests.csproj': '<Project><PropertyGroup><OutputType>WinExe</OutputType></PropertyGroup></Project>',
  }
  const dossiers: Record<string, [string, 'file' | 'dir'][]> = {
    'C:/proj': [['src', 'dir'], ['tests', 'dir'], ['bin', 'dir']],
    'C:/proj/src': [['Demo.App', 'dir']],
    'C:/proj/src/Demo.App': [['Demo.App.csproj', 'file']],
    'C:/proj/tests': [['Demo.Tests', 'dir']],
    'C:/proj/tests/Demo.Tests': [['Demo.Tests.csproj', 'file']],
  }
  on('fs.read', (_, e) => {
    const texte = fichiers[e.path.replace(/\\/g, '/')]
    if (texte === undefined) throw new Error('ENOENT')
    return { value: texte }
  })
  on('fs.list', (_, e) => ({
    value: (dossiers[e.path.replace(/\\/g, '/')] ?? []).map(([name, kind]) => ({ name, kind, isLink: false })) as never,
  }))
  on('fs.exists', (_, e) => ({ value: e.path.endsWith('.exe') }))
  on('store.get', (_, e) => ({ value: magasin.get(e.key) }))
  on('store.set', (_, e) => {
    magasin.set(e.key, e.value)
    return { value: undefined }
  })
  on('process.run', (_, e) => {
    lances.push([...e.argv])
    const r = e.argv[0] === 'dotnet' ? compilation : { exitCode: 0, stdout: '' }
    return { value: { ...r, stderr: '' } as never }
  })
}

test("le bloc Application en cours : détection, modifications repliées, ouverture", async ($, on) => {
  preparer(on)
  const lances: string[][] = []
  projetWindows(on, lances)
  await $.session.start({ cwd: 'C:/proj', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Edit', file_path: 'C:/proj/src/Demo.App/Vue.cs', old_string: 'a', new_string: 'b' })
  await $.tool.call({ tool: 'Write', file_path: 'C:/proj/docs/GUIDE.md', content: 'x' })
  await $.tool.call({ tool: 'Edit', file_path: 'C:/proj/src/Demo.App/Vue.cs', old_string: 'b', new_string: 'c' })
  // Hors du projet : pas une modification de l'application.
  await $.tool.call({ tool: 'Write', file_path: 'C:/ailleurs/note.md', content: 'x' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANNEAU, surface })
    expect(await ui.find({ type: 'Text', text: /^Application en cours$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /^▸ Demo\.App$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /^Application Windows$/ })).toBeTruthy()
    // Replié par défaut : le détail et le bouton n'apparaissent qu'au clic sur le nom.
    expect(await ui.find({ type: 'Text', text: /^Arrêtée$/ })).toBeFalsy()
    await ui.press({ key: 'appli' })
    expect(await ui.find({ type: 'Text', text: /^Arrêtée$/ })).toBeTruthy()
    expect((await ui.find({ type: 'Text', text: /Dernières modifications$/ }))?.text).toBe('▸ Dernières modifications')
    // Un fichier modifié deux fois ne compte qu'une fois.
    expect(await ui.find({ type: 'Text', text: /^2$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /^Vue\.cs$/ })).toBeFalsy()
    await ui.press({ key: 'modifs' })
    expect(await ui.find({ type: 'Text', text: /^Vue\.cs$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /^GUIDE\.md$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /note\.md/ })).toBeFalsy()
    await ui.press({ key: 'modifs' })
    await ui.press({ key: 'appli' })
    expect(await ui.find({ type: 'Text', text: /^Consommation$/ })).toBeTruthy()
    await ui.unmount()
  }

  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  await ui.press({ key: 'appli' })
  await ui.press({ key: 'ouvrir' })
  const build = lances.find(a => a[0] === 'dotnet')
  expect(build?.[2]).toBe('C:/proj/src/Demo.App/Demo.App.csproj')
  // L'exécutable compilé, lancé dans sa propre fenêtre par « start ».
  expect(lances.find(a => a[0] === 'cmd')).toEqual(['cmd', '/c', 'start', '', 'C:\\proj\\src\\Demo.App\\bin\\Debug\\Demo.App.exe'])
  expect((await ui.find({ type: 'Text', text: /^Ouvrir l'application$/ }))).toBeTruthy()
  await ui.unmount()
})

test("la compilation échoue : le message le dit, rien n'est lancé", async ($, on) => {
  preparer(on)
  const lances: string[][] = []
  projetWindows(on, lances, { exitCode: 1, stdout: 'Vue.cs(3,1): error CS1002: ; attendu' })
  let message: string | undefined
  on('ui.toast', (_, e) => {
    message = e.text
    return { value: undefined } as never
  })
  await $.session.start({ cwd: 'C:/proj', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  await ui.press({ key: 'appli' })
  await ui.press({ key: 'ouvrir' })
  expect(message).toMatch(/^Compilation échouée : .*error CS1002/)
  expect(lances.find(a => a[0] === 'cmd')).toBeUndefined()
  await ui.unmount()
})

test("un projet sans application : pas de bloc Application en cours", async ($, on) => {
  preparer(on)
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  on('fs.list', () => ({ value: [] }))
  on('fs.exists', () => ({ value: false }))
  on('store.get', () => ({ value: undefined }))
  await $.session.start({ cwd: 'C:/notes', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Application en cours/ })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /Ouvrir l'application/ })).toBeFalsy()
  await ui.unmount()
})

test("les options de lancement se règlent dans le panneau et passent au programme", async ($, on) => {
  preparer(on)
  const lances: string[][] = []
  projetWindows(on, lances)
  await $.session.start({ cwd: 'C:/proj', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  await ui.press({ key: 'appli' })
  expect(await ui.find({ type: 'Text', text: /^aucune$/ })).toBeTruthy()
  await ui.press({ key: 'modifier-options' })
  await $.ui.input({ plugin: 'consommation-session', key: 'options', text: '  --simulate --name "Poste 2" ' })
  expect(await ui.find({ type: 'Text', text: /^--simulate --name "Poste 2"$/ })).toBeTruthy()
  await ui.press({ key: 'ouvrir' })
  expect(lances.find(a => a[0] === 'cmd')).toEqual([
    'cmd', '/c', 'start', '', 'C:\\proj\\src\\Demo.App\\bin\\Debug\\Demo.App.exe', '--simulate', '--name', 'Poste 2',
  ])
  await ui.unmount()
})

test("le panneau dessiné avant le début de la session détecte quand même l'application", async ($, on) => {
  preparer(on)
  projetWindows(on, [])
  on('session.cwd', () => ({ value: 'C:/proj' }))
  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^Application en cours$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^▸ Demo\.App$/ })).toBeTruthy()
  await ui.unmount()
})

test('une commande longue est affichée en entier', async ($, on) => {
  preparer(on)
  const longue = 'sed -n 80,200p tests/MonAppli.UiTests/ReglagesRapidesTests.cs && grep -n "Theme" src/MonAppli/Vues/VuePrincipale.cs'
  await $.tool.call({ tool: 'Bash', command: longue })
  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  await ui.press({ key: 'anneau' })
  await ui.press({ key: 'terminal' })
  const texte = await ui.find({ type: 'Text', text: longue })
  expect(texte?.text).toBe(longue)
  expect((texte?.props as { wrap?: string } | undefined)?.wrap).toBe('wrap')
  await ui.unmount()
})


function sansApplication(on: On) {
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  on('fs.list', () => ({ value: [] }))
  on('fs.exists', () => ({ value: false }))
  on('store.get', () => ({ value: undefined }))
}

test('le bloc Projet : ordinateur, dépôt GitHub, branche fusionnée, fichiers non enregistrés', async ($, on) => {
  preparer(on)
  sansApplication(on)
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: false } }) as never)
  on('env.get', (_, e) => ({ value: e.name === 'COMPUTERNAME' ? 'BUREAU-01' : undefined }))
  on('session.repo', () => ({
    value: { root: 'C:/Dev/projet', remote: 'https://github.com/exemple/mon-depot.git', internal: false, name: 'mon-depot', id: 'x' },
  }) as never)
  const lances: string[][] = []
  on('process.run', (_, e) => {
    lances.push([...e.argv])
    const a = e.argv.join(' ')
    const stdout = a.startsWith('git rev-parse --abbrev-ref')
      ? 'claude/vue-course\n'
      : a.startsWith('git symbolic-ref')
        ? 'origin/main\n'
        : a.startsWith('git status')
          ? ' M a.cs\n?? b.cs\n'
          : a.startsWith('gh pr list')
            ? '[{"number":42,"state":"MERGED"}]'
            : ''
    return { value: { exitCode: 0, stdout, stderr: '' } as never }
  })
  await $.session.start({ cwd: 'C:/Dev/projet', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^BUREAU-01$/ })).toBeFalsy()
  await ui.press({ key: 'projet' })
  for (const texte of [/^Projet$/, /^▾ projet$/, /^cet ordinateur$/, /^BUREAU-01$/, /^exemple\/mon-depot$/,
    /^claude\/vue-course$/, /^Fusionnée \(PR 42\)$/, /^2 fichiers$/]) {
    expect((await ui.find({ type: 'Text', text: texte }))?.text).toMatch(texte)
  }
  expect((await ui.find({ type: 'Markdown' }))?.props).toMatchObject({ text: '[C:/Dev/projet](<file:///C:/Dev/projet>)' })
  await ui.unmount()
})

test("le bloc Projet sans dépôt : « aucun dépôt », pas de branche", async ($, on) => {
  preparer(on)
  sansApplication(on)
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }) as never)
  on('session.repo', () => ({ value: null }))
  await $.session.start({ cwd: '/home/notes', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^dans le cloud$/ })).toBeTruthy()
  await ui.press({ key: 'projet' })
  expect(await ui.find({ type: 'Text', text: /^aucun dépôt$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Branche$/ })).toBeFalsy()
  await ui.unmount()
})

test("la session démarre dans un dossier d'attente puis passe au projet : le panneau suit", async ($, on) => {
  preparer(on)
  projetWindows(on, [])
  let dossier = 'C:/Users/moi/.claude/spares/spare-x'
  on('session.root', () => ({ value: dossier }))
  await $.session.start({ cwd: dossier, surface: 'desktop', isInteractive: true })
  dossier = 'C:/proj'
  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^▸ Demo\.App$/ })).toBeTruthy()
  await ui.press({ key: 'projet' })
  expect((await ui.find({ type: 'Markdown' }))?.props).toMatchObject({ text: '[C:/proj](<file:///C:/proj>)' })
  expect(await ui.find({ type: 'Text', text: /spare/ })).toBeFalsy()
  await ui.unmount()
})

test("les noms coupés par l'ancienne version sont réunis sur une ligne qui le dit", async ($, on) => {
  preparer(on)
  // Un nom de 40 caractères finissant par « … » : la forme exacte des noms coupés d'avant.
  const coupe = 'cd C:/Users/moi/.claude/mods/consommati…'
  expect(coupe.length).toBe(40)
  await $.tool.call({ tool: 'Bash', command: coupe })
  await $.tool.call({ tool: 'Bash', command: 'git status' })
  const ui = await $.ui.mount({ ...PANNEAU, surface: 'desktop' })
  await ui.press({ key: 'anneau' })
  await ui.press({ key: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /…$/ })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /^noms enregistrés coupés par une ancienne version$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^git status$/ })).toBeTruthy()
  await ui.unmount()
})

test('/consommation ferme puis rouvre le panneau, et dit si ça a marché', async ($, on) => {
  mock.clock(on, { now: Date.UTC(2026, 11, 13, 9, 5) })
  on('command.register', () => ({ value: { command: 'consommation' } }))
  const actes: string[] = []
  let place = true
  on('ui.close', () => {
    actes.push('close')
    return { value: undefined } as never
  })
  on('ui.open', () => {
    actes.push('open')
    return { value: place ? { isPlaced: true } : { isPlaced: false, reason: 'pas de place' } } as never
  })
  const ok = await $.command.run({ command: 'consommation', args: '' } as never)
  expect(actes).toEqual(['close', 'open'])
  expect((ok as { text?: string }).text).toMatch(/^Panneau Consommation de la session ouvert\./)
  place = false
  const echec = await $.command.run({ command: 'consommation', args: '' } as never)
  expect((echec as { text?: string }).text).toMatch(/^Le panneau Consommation de la session n'a pas pu s'afficher \(pas de place\)\./)
})
