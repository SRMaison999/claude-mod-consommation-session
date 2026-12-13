import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Categorie, Conso } from '../types'

const PANNEAU = 'consommation-session'
const TITRE = 'Consommation de la session'

const vide: Conso = { amorce: false, depuis: null, total: 0, mode: 0, categories: {} }
// Changer l'étiquette quand la forme de Conso change : l'ancienne valeur est alors ignorée.
const conso = atom({ plugin: 'consommation-session', key: 'conso' } as const, vide, {
  shape: 'conso-2',
})
const AVANT = 'avant le suivi'
// Le classement sous l'anneau : masqué par défaut, un clic sur l'anneau l'affiche.
const classement = atom({ plugin: 'consommation-session', key: 'classement' } as const, false)
const ouvertes = atom({ plugin: 'consommation-session', key: 'ouvertes' } as const, [] as string[])

const CATEGORIES = [
  { id: 'lecture', nom: 'Lecture de fichiers', phrase: 'de la lecture de fichiers', couleur: '#7F77DD' },
  { id: 'terminal', nom: 'Commandes du terminal', phrase: 'des commandes du terminal', couleur: '#1D9E75' },
  { id: 'recherche', nom: 'Recherche', phrase: 'de la recherche', couleur: '#D85A30' },
  { id: 'navigateur', nom: 'Navigateur', phrase: 'du navigateur', couleur: '#378ADD' },
  { id: 'edition', nom: 'Édition', phrase: "de l'édition", couleur: '#D4537E' },
  { id: 'autres', nom: 'Autres outils', phrase: 'des autres outils', couleur: '#888780' },
] as const

const LIGNES_DETAIL = 4
const HEURES_MAX = 8

function categorieDe(outil: string): string {
  if (outil === 'Read' || outil === 'NotebookRead') return 'lecture'
  if (outil === 'Bash' || outil === 'PowerShell' || outil === 'Monitor') return 'terminal'
  if (outil === 'Grep' || outil === 'Glob' || outil === 'WebSearch' || outil === 'ToolSearch') return 'recherche'
  if (outil === 'Edit' || outil === 'Write' || outil === 'NotebookEdit' || outil === 'MultiEdit') return 'edition'
  if (outil === 'WebFetch' || /^mcp__(Claude_Browser|claude-in-chrome)__/.test(outil)) return 'navigateur'
  return 'autres'
}

function court(texte: string, max: number): string {
  const ligne = (texte.split(/\r?\n/)[0] ?? '').trim()
  return ligne.length > max ? ligne.slice(0, max - 1) + '…' : ligne
}

function nomOutil(outil: string): string {
  const morceaux = outil.split('__')
  return morceaux.length >= 3 ? morceaux.slice(2).join('__') : outil
}

function fichier(chemin: string): string {
  const morceaux = chemin.split(/[\\/]/).filter(Boolean)
  return morceaux[morceaux.length - 1] ?? chemin
}

function cibleDe(outil: string, args: Record<string, unknown>): string {
  const texte = (k: string) => (typeof args[k] === 'string' ? (args[k] as string) : undefined)
  const chemin = texte('file_path') ?? texte('notebook_path')
  if (chemin) return fichier(chemin)
  const commande = texte('command')
  if (commande) return court(commande, 40)
  const motif = texte('pattern')
  if (motif) {
    const ou = texte('path')
    return court(ou ? `${motif} dans ${fichier(ou)}` : motif, 40)
  }
  const requete = texte('query') ?? texte('url')
  if (requete) return court(requete, 40)
  const action = texte('action')
  if (action) return `${nomOutil(outil)} : ${action}`
  return nomOutil(outil)
}

// Environ 4 caractères par token : c'est une estimation, pas un comptage.
function estimer(texte: string): number {
  return Math.ceil(texte.length / 4)
}

function nombre(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

function enK(n: number): string {
  if (n < 1000) return String(Math.round(n))
  const k = n / 1000
  return (k >= 100 ? String(Math.round(k)) : k.toFixed(1).replace('.', ',').replace(',0', '')) + ' k'
}

function heure(ms: number): string {
  const d = new Date(ms)
  const deux = (v: number) => String(v).padStart(2, '0')
  return `${deux(d.getHours())}:${deux(d.getMinutes())}`
}

function pourcent(part: number, tout: number): number {
  return tout > 0 ? Math.round((part / tout) * 100) : 0
}

function anneau(parts: { valeur: number; couleur: string }[]): string {
  const total = parts.reduce((s, p) => s + p.valeur, 0)
  const r = 15.915
  let deja = 0
  const arcs = parts
    .filter(p => p.valeur > 0)
    .map(p => {
      const longueur = (p.valeur / total) * 100
      const arc = `<circle cx="21" cy="21" r="${r}" fill="none" stroke="${p.couleur}" stroke-width="7" stroke-dasharray="${longueur} ${100 - longueur}" stroke-dashoffset="${25 - deja}"/>`
      deja += longueur
      return arc
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 42 42" width="76" height="76"><circle cx="21" cy="21" r="${r}" fill="none" stroke="#88878033" stroke-width="7"/>${arcs}</svg>`
}

// Au premier événement suivi, reprendre ce que les outils ont déjà fait entrer dans le contexte
// (estimation de /context) : le mode peut être chargé en cours de session.
async function amorcer($: EngineInterface): Promise<void> {
  if ((await read($, conso)).amorce) return
  const reprises: Record<string, Categorie> = {}
  try {
    const usage = await $.session.usage({ breakdown: 'summary' })
    for (const t of usage.context.breakdown?.messageBreakdown?.toolCallsByType ?? []) {
      const tokens = t.callTokens + t.resultTokens
      if (tokens <= 0) continue
      const cat = categorieDe(t.name)
      const k = reprises[cat] ?? { tokens: 0, appels: 0, cibles: {} }
      const avant = k.cibles[AVANT] ?? { tokens: 0, appels: 0, heures: [] }
      reprises[cat] = {
        ...k,
        tokens: k.tokens + tokens,
        cibles: { ...k.cibles, [AVANT]: { ...avant, tokens: avant.tokens + tokens } },
      }
    }
  } catch {
    // Sans répartition du contexte, le suivi part de zéro.
  }
  const depuis = Object.keys(reprises).length > 0 ? await $.clock.now() : null
  await update($, conso, c => (c.amorce ? c : { ...c, amorce: true, depuis, categories: reprises }))
}

let amorcage: Promise<void> | undefined

function pret($: EngineInterface): Promise<void> {
  amorcage ??= amorcer($).catch(() => undefined)
  return amorcage
}

export const register: Register = on => {
  amorcage = undefined

  on('session.start', async ($, e, next) => {
    void pret($)
    await $.command.register({
      name: 'consommation',
      description: 'Ouvre le panneau Consommation de la session',
    })
    void $.ui.open({ id: PANNEAU, title: TITRE })

    return next(e)
  })

  on('command.run', { command: 'consommation' }, async $ => {
    await $.ui.open({ id: PANNEAU, title: TITRE })

    return { text: 'Panneau Consommation de la session ouvert.' }
  })

  // Total exact : l'usage que l'API rapporte pour chaque réponse, sous-agents compris.
  on('turn.step', async function* ($, e, next) {
    await pret($)
    const reponse = yield* next(e)
    const u = reponse.usage
    if (u) {
      const tokens =
        u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
      await update($, conso, c => ({ ...c, total: c.total + tokens }))
    }

    return reponse
  })

  // Répartition estimée : la taille de ce que chaque appel d'outil fait entrer dans la conversation.
  on('tool.call', async ($, e, next) => {
    await pret($)
    const resultat = await next(e)
    try {
      const { tool, tool_use_id, agentId, requestMeta, ...args } = e as unknown as Record<string, unknown>
      void tool_use_id
      void agentId
      void requestMeta
      const outil = String(tool)
      const sortie = 'deny' in resultat && resultat.deny !== undefined
        ? resultat.deny
        : typeof resultat.text === 'string'
          ? resultat.text
          : JSON.stringify(resultat.result ?? '')
      const tokens = estimer(JSON.stringify(args)) + estimer(sortie ?? '')
      const cat = categorieDe(outil)
      const cible = cibleDe(outil, args)
      const maintenant = await $.clock.now()
      await update($, conso, c => {
        const ancienne: Categorie = c.categories[cat] ?? { tokens: 0, appels: 0, cibles: {} }
        const avant = ancienne.cibles[cible] ?? { tokens: 0, appels: 0, heures: [] }
        return {
          ...c,
          categories: {
            ...c.categories,
            [cat]: {
              tokens: ancienne.tokens + tokens,
              appels: ancienne.appels + 1,
              cibles: {
                ...ancienne.cibles,
                [cible]: {
                  tokens: avant.tokens + tokens,
                  appels: avant.appels + 1,
                  heures: [...avant.heures, maintenant].slice(-HEURES_MAX),
                },
              },
            },
          },
        }
      })
    } catch {
      // Un appel qu'on ne sait pas mesurer ne doit jamais gêner l'outil.
    }

    return resultat
  })

  on('ui.render', { component: 'Pane', requestId: PANNEAU }, async ($, e) => {
    const elements = $.ui.resolve(e)
    const { Box, Text, Button, Select } = elements
    // Le terminal ne dessine pas de SVG : l'anneau n'y apparaît pas.
    const Svg = 'Svg' in elements ? elements.Svg : undefined
    const c = await read($, conso)
    const deplies = await read($, ouvertes)
    const montre = await read($, classement)
    const usage = await $.session.usage({ breakdown: 'summary' }).catch(() => undefined)

    const lignes = CATEGORIES.map(k => ({ ...k, donnees: c.categories[k.id] }))
      .filter(k => k.donnees && k.donnees.tokens > 0)
      .sort((a, b) => b.donnees!.tokens - a.donnees!.tokens)
    const totalOutils = lignes.reduce((s, k) => s + k.donnees!.tokens, 0)
    const premiere = lignes[0]

    // Bloc Contexte, comme la jauge de contexte de l'application.
    const bd = usage?.context.breakdown
    const fenetre = bd?.rawMaxTokens ?? usage?.context.window ?? 0
    const utilises = bd?.totalTokens ?? usage?.context.tokens ?? 0
    const pct = bd?.percentage ?? usage?.context.percent ?? pourcent(utilises, fenetre)
    // Comme l'application : la fenêtre de compactage, « Auto » quand personne ne l'a réglée.
    const auto = bd?.autocompactSource === 'auto' || bd?.autocompactSource === 'model-default'
    const compactage = !bd
      ? undefined
      : !bd.isAutoCompactEnabled
        ? 'Désactivé'
        : `${auto ? 'Auto' : 'Personnalisé'} (${enK(bd.rawMaxTokens)})`

    // La fenêtre de compactage se règle par la commande /autocompact (« auto » ou un nombre de tokens),
    // lancée comme si la personne la tapait.
    const aAutocompact = (await $.command.list().catch(() => [])).some(k => k.name === 'autocompact')
    const fenetreModele = usage?.context.window ?? fenetre
    const actuelle = auto ? 'auto' : String(bd?.rawMaxTokens ?? '')
    const valeurs = [
      'auto',
      ...[100000, 150000, 200000, 300000, 400000, 600000, 800000, 1000000]
        .filter(n => n <= fenetreModele)
        .map(String),
    ]
    if (actuelle && !valeurs.includes(actuelle)) valeurs.push(actuelle)
    const choix = valeurs.map(v => ({
      value: v,
      label: v === 'auto' ? `Auto (${enK(fenetreModele)})` : enK(Number(v)),
    }))
    const reglable = aAutocompact && bd !== undefined && bd.isAutoCompactEnabled

    const chiffres = (tokens: number, part: number, attenue?: boolean) => (
      <Box flexDirection="row" flexShrink={0} gap={1}>
        <Text dimColor={attenue} wrap="clip">
          ≈ {nombre(tokens)}
        </Text>
        <Box width={5} flexShrink={0} justifyContent="flex-end">
          <Text dimColor={attenue} wrap="clip">
            {part} %
          </Text>
        </Box>
      </Box>
    )

    const contexte = usage && (
      <Box flexDirection="column" marginBottom={1}>
        <Text dimColor>Contexte</Text>
        <Box flexDirection="row" justifyContent="space-between">
          <Text>{pct} % utilisé</Text>
          <Text dimColor>
            {enK(utilises)} / {enK(fenetre)}
          </Text>
        </Box>
        {reglable ? (
          <Select
            key="compactage"
            label="Compactage automatique à"
            options={choix}
            value={actuelle}
            onSelect={async valeur => {
              await $.command.run({ command: 'autocompact', args: valeur }).catch((err: unknown) => {
                $.ui.toast(`Compactage non modifié : ${String(err)}`)
              })
            }}
          />
        ) : (
          compactage && (
            <Box flexDirection="row" justifyContent="space-between" gap={1}>
              <Text dimColor wrap="truncate-end">
                Compactage automatique à
              </Text>
              <Box flexShrink={0}>
                <Text dimColor wrap="clip">
                  {compactage}
                </Text>
              </Box>
            </Box>
          )
        )}
      </Box>
    )

    const total = (
      <Box flexDirection="row" alignItems="center" gap={2} marginBottom={1}>
        {lignes.length > 0 && (
          <Button
            key="anneau"
            plain
            label={montre ? 'Masquer le classement' : 'Afficher le classement'}
            onPress={() => update($, classement, v => !v)}
          >
            {Svg ? (
              <Svg
                source={anneau(lignes.map(k => ({ valeur: k.donnees!.tokens, couleur: k.couleur })))}
                alt="Répartition des tokens par catégorie d'outils"
                width={76}
                height={76}
              />
            ) : (
              <Text dimColor>{montre ? '▾ Classement' : '▸ Classement'}</Text>
            )}
          </Button>
        )}
        <Box flexDirection="column">
          <Text dimColor>Total</Text>
          <Text bold size="title">
            {nombre(c.total)}
          </Text>
          <Text dimColor>tokens{c.depuis !== null ? ` depuis ${heure(c.depuis)}` : ''}</Text>
        </Box>
      </Box>
    )

    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column">
          <Text bold>{nombre(c.total)} tokens</Text>
          {premiere && (
            <Text dimColor>
              {pourcent(premiere.donnees!.tokens, totalOutils)} % : {premiere.nom.toLowerCase()}
            </Text>
          )}
        </Box>
      )
    }

    const basculer = (id: string) =>
      update($, ouvertes, l => (l.includes(id) ? l.filter(x => x !== id) : [...l, id]))

    return (
      <Box flexDirection="column">
        {contexte}
        {total}
        {lignes.length === 0 && <Text dimColor>Aucun appel d'outil pour l'instant.</Text>}
        {montre && lignes.map(k => {
          const d = k.donnees!
          const ouverte = deplies.includes(k.id)
          const cibles = Object.entries(d.cibles).sort((a, b) => b[1].tokens - a[1].tokens)
          const visibles = cibles.slice(0, LIGNES_DETAIL)
          const reste = cibles.slice(LIGNES_DETAIL)
          const resteTokens = reste.reduce((s, [, v]) => s + v.tokens, 0)
          const part = pourcent(d.tokens, totalOutils)
          return (
            <Box flexDirection="column" marginTop={0}>
              <Box flexDirection="row" gap={1}>
                <Box flexGrow={1} flexShrink={1} minWidth={0}>
                  <Button key={k.id} plain label={k.nom} onPress={() => basculer(k.id)}>
                    <Text color={k.couleur}>● </Text>
                    <Text wrap="truncate-end">
                      {ouverte ? '▾' : '▸'} {k.nom}
                    </Text>
                  </Button>
                </Box>
                {chiffres(d.tokens, part)}
              </Box>
              {ouverte && (
                <Box flexDirection="column" paddingLeft={3}>
                  <Text dimColor>
                    ≈ {nombre(d.tokens)} tokens, {d.appels} appel{d.appels > 1 ? 's' : ''}
                  </Text>
                  {visibles.map(([nom, v]) => {
                    const cachees = v.appels - v.heures.length
                    return (
                      <Box flexDirection="column">
                        <Box flexDirection="row" gap={1}>
                          <Box flexGrow={1} flexShrink={1} minWidth={0}>
                            <Text wrap="truncate-end">{nom}</Text>
                          </Box>
                          {chiffres(v.tokens, pourcent(v.tokens, d.tokens))}
                        </Box>
                        {v.heures.length > 0 && (
                          <Text dimColor size="caption">
                            {v.heures.map(heure).join(' · ')}
                            {cachees > 0 ? ` + ${cachees}` : ''}
                          </Text>
                        )}
                      </Box>
                    )
                  })}
                  {reste.length > 0 && (
                    <Box flexDirection="row" gap={1}>
                      <Box flexGrow={1} flexShrink={1} minWidth={0}>
                        <Text dimColor wrap="truncate-end">
                          {reste.length} autre{reste.length > 1 ? 's' : ''}
                        </Text>
                      </Box>
                      {chiffres(resteTokens, pourcent(resteTokens, d.tokens), true)}
                    </Box>
                  )}
                </Box>
              )}
            </Box>
          )
        })}
        {premiere && (
          <Box marginTop={1}>
            <Text dimColor>
              {pourcent(premiere.donnees!.tokens, totalOutils)} % viennent {premiere.phrase}.
            </Text>
          </Box>
        )}
        <Text dimColor>Ce mode : {nombre(c.mode)} token{c.mode > 1 ? 's' : ''}</Text>
      </Box>
    )
  })
}
