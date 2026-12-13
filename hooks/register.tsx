import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Appli, Categorie, Cible, Conso, Modif, Projet } from '../types'
import { lireProjet } from './projet'
import { TYPES, dansLeProjet, detecter, ecrireOptions, etatDe, lireModifs, lireOptions, noterModif, ouvrir } from './application'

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
// Le bloc « Application en cours ».
const appli = atom({ plugin: 'consommation-session', key: 'appli' } as const, null as Appli | null)
const enCours = atom({ plugin: 'consommation-session', key: 'enCours' } as const, false)
const lancement = atom({ plugin: 'consommation-session', key: 'lancement' } as const, null as string | null)
const modifs = atom({ plugin: 'consommation-session', key: 'modifs' } as const, [] as Modif[])
const modifsOuvertes = atom({ plugin: 'consommation-session', key: 'modifsOuvertes' } as const, false)
const options = atom({ plugin: 'consommation-session', key: 'options' } as const, '')
const projet = atom({ plugin: 'consommation-session', key: 'projet' } as const, null as Projet | null)
const projetOuvert = atom({ plugin: 'consommation-session', key: 'projetOuvert' } as const, false)
const appliOuverte = atom({ plugin: 'consommation-session', key: 'appliOuverte' } as const, false)
const optionsEnEdition = atom({ plugin: 'consommation-session', key: 'optionsEnEdition' } as const, false)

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
const CIBLE_MAX = 400
const MODIFS_VISIBLES = 8
const OUTILS_EDITION = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit'])
// Les fichiers qui changent le type d'application : les modifier relance la détection.
const FICHIERS_PROJET = /(^package\.json|\.csproj|AndroidManifest\.xml|build\.gradle(\.kts)?|application\.json)$/i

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
  // Les cibles sont gardées en entier (première ligne seulement) : le panneau les affiche
  // sur plusieurs lignes au besoin.
  const commande = texte('command')
  if (commande) return court(commande, CIBLE_MAX)
  const motif = texte('pattern')
  if (motif) {
    const ou = texte('path')
    return court(ou ? `${motif} dans ${fichier(ou)}` : motif, CIBLE_MAX)
  }
  const requete = texte('query') ?? texte('url')
  if (requete) return court(requete, CIBLE_MAX)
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

// L'heure seule pour aujourd'hui, la date devant pour un autre jour.
function quand(ms: number, maintenant: number): string {
  const d = new Date(ms)
  const auj = new Date(maintenant)
  if (d.toDateString() === auj.toDateString()) return heure(ms)
  const deux = (v: number) => String(v).padStart(2, '0')
  return `${deux(d.getDate())}/${deux(d.getMonth() + 1)} ${heure(ms)}`
}

// L'ancienne version du mode coupait chaque nom à 40 caractères (« … » à la fin) en l'enregistrant :
// la fin n'existe plus. Ces noms incomplets sont réunis sur une ligne qui le dit.
const COUPES = 'noms enregistrés coupés par une ancienne version'

function regrouperCoupes(cibles: Record<string, Cible>): Record<string, Cible> {
  const resultat: Record<string, Cible> = {}
  for (const [nom, v] of Object.entries(cibles)) {
    const cle = nom.length === 40 && nom.endsWith('…') ? COUPES : nom
    const deja = resultat[cle]
    resultat[cle] = deja
      ? { tokens: deja.tokens + v.tokens, appels: deja.appels + v.appels, heures: [...deja.heures, ...v.heures].sort((x, y) => x - y).slice(-HEURES_MAX) }
      : v
  }
  return resultat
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
let racine: string | undefined
let surveillance: { cancel: () => void } | undefined
// La détection lancée au début de la session : le premier dessin du panneau l'attend.
let detection: Promise<void> | undefined
// Les valeurs du bloc sont aussi gardées ici : le dessin les lit sans dépendre du moment
// où les écritures faites hors d'un événement lui parviennent. Les atomes servent à redessiner.
let appliCourante: Appli | null = null
let enCoursCourant = false
let modifsCourantes: Modif[] = []
let optionsCourantes = ''
let projetCourant: Projet | null = null
let tours = 0

// Lit les réglages et les modifications du projet, puis détecte l'application.
// Lancée au début de la session, ou par le premier dessin du panneau s'il passe avant.
function demarrerDetection($: EngineInterface, dossier: string): void {
  if (detection) return
  racine = dossier
  detection = (async () => {
    optionsCourantes = await lireOptions($, dossier)
    modifsCourantes = await lireModifs($, dossier)
    appliCourante = (await detecter($, dossier).catch(() => undefined)) ?? null
    projetCourant = await lireProjet($, dossier).catch(() => null)
    // Redessiner : refusé pendant un dessin, qui lit de toute façon les valeurs ci-dessus.
    await signalerChangement($)
    await rafraichir($).catch(() => undefined)
  })().catch(() => undefined)
}

// Le dossier du projet a-t-il changé ? L'application de bureau ouvre une session dans un dossier
// d'attente, puis la rattache au projet : tout est alors relu pour le nouveau dossier.
async function suivreDossier($: EngineInterface): Promise<void> {
  const d = (await $.session.root().catch(() => undefined)) ?? (await $.session.cwd().catch(() => undefined))
  if (!d) return
  if (racine && racine.replace(/\//g, '\\').toLowerCase() === d.replace(/\//g, '\\').toLowerCase()) return
  detection = undefined
  demarrerDetection($, d)
}

async function detecterAppli($: EngineInterface): Promise<void> {
  if (!racine) return
  appliCourante = (await detecter($, racine).catch(() => undefined)) ?? null
  await signalerChangement($)
  await rafraichir($)
}

async function signalerChangement($: EngineInterface): Promise<void> {
  const a = appliCourante
  const o = optionsCourantes
  const m = modifsCourantes
  await update($, appli, () => a).catch(() => undefined)
  await update($, options, () => o).catch(() => undefined)
  await update($, modifs, () => m).catch(() => undefined)
  const pr = projetCourant
  await update($, projet, () => pr).catch(() => undefined)
}

// Branche, fichiers non enregistrés, fusion : relus toutes les 30 secondes et après une édition.
async function relireProjet($: EngineInterface): Promise<void> {
  if (!racine) return
  const p = await lireProjet($, racine).catch(() => null)
  if (!p) return
  projetCourant = p
  await update($, projet, () => p).catch(() => undefined)
}

async function rafraichir($: EngineInterface): Promise<void> {
  const a = appliCourante
  const etat = a ? (await etatDe($, a)).enCours : false
  enCoursCourant = etat
  if ((await read($, enCours)) !== etat) await update($, enCours, () => etat).catch(() => undefined)
}

// Le lancement dure (compilation, émulateur) : il continue après le clic, l'étape s'affiche
// sur le bouton.
async function lancer($: EngineInterface): Promise<void> {
  const a = appliCourante
  if (!a || (await read($, lancement)) !== null) return
  await update($, lancement, () => 'Lancement…')
  try {
    const erreur = await ouvrir($, a, optionsCourantes, async texte => {
      await update($, lancement, () => texte)
    })
    if (erreur) $.ui.toast(erreur)
  } catch (err) {
    $.ui.toast(`Lancement impossible : ${String(err)}`)
  } finally {
    await update($, lancement, () => null)
    await rafraichir($)
  }
}

async function regler($: EngineInterface, valeur: string): Promise<void> {
  if (!racine) return
  const propre = valeur.trim()
  await ecrireOptions($, racine, propre)
  optionsCourantes = propre
  await update($, options, () => propre)
  await update($, optionsEnEdition, () => false)
}

async function noter($: EngineInterface, chemin: string): Promise<void> {
  if (!racine || !dansLeProjet(chemin, racine)) return
  await noterModif($, racine, chemin, await $.clock.now())
  void relireProjet($)
  const liste = await lireModifs($, racine)
  modifsCourantes = liste
  await update($, modifs, () => liste)
  if (FICHIERS_PROJET.test(chemin.split(/[\\/]/).pop() ?? '')) await detecterAppli($)
}

function pret($: EngineInterface): Promise<void> {
  amorcage ??= amorcer($).catch(() => undefined)
  return amorcage
}

export const register: Register = on => {
  amorcage = undefined
  detection = undefined
  appliCourante = null
  enCoursCourant = false
  modifsCourantes = []
  optionsCourantes = ''
  projetCourant = null
  tours = 0
  surveillance?.cancel()
  surveillance = undefined

  on('session.start', async ($, e, next) => {
    void pret($)
    detection = undefined
    demarrerDetection($, e.cwd)
    // L'état de l'application (lancée ou non) est relu toutes les 5 secondes.
    surveillance?.cancel()
    surveillance = $.clock.every(5000, () => {
      void suivreDossier($).catch(() => undefined)
      void rafraichir($).catch(() => undefined)
      tours += 1
      if (tours % 6 === 0) void relireProjet($)
    })
    await $.command.register({
      name: 'consommation',
      description: 'Ouvre le panneau Consommation de la session',
    })
    void $.ui.open({ id: PANNEAU, title: TITRE })

    return next(e)
  })

  on('command.run', { command: 'consommation' }, async $ => {
    // Un onglet fermé par la personne peut rester ouvert pour Claude Code : un nouvel « open » ne
    // ferait alors rien. Le panneau est donc fermé puis rouvert.
    await $.ui.close({ id: PANNEAU }).catch(() => undefined)
    const ouvert = await $.ui.open({ id: PANNEAU, title: TITRE }).catch((err: unknown) => ({ isPlaced: false as const, reason: String(err) }))

    await detection
    const a = appliCourante
    const app = a ? `Application détectée : ${a.nom} (${TYPES[a.type]}).` : `Aucune application détectée dans ${racine ?? '(dossier inconnu)'}.`
    if (!ouvert.isPlaced) {
      const raison = 'reason' in ouvert && ouvert.reason ? ` (${String(ouvert.reason)})` : ''
      return { text: `Le panneau Consommation de la session n'a pas pu s'afficher${raison}. ${app}` }
    }
    return { text: `Panneau Consommation de la session ouvert. ${app}` }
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
      const refuse = 'deny' in resultat && resultat.deny !== undefined
      const chemin = args.file_path ?? args.notebook_path
      if (OUTILS_EDITION.has(outil) && !refuse && typeof chemin === 'string') await noter($, chemin)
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
    const { Box, Text, Button, Select, Input, Markdown } = elements
    // Le terminal ne dessine pas de SVG : l'anneau n'y apparaît pas.
    const Svg = 'Svg' in elements ? elements.Svg : undefined
    const c = await read($, conso)
    const deplies = await read($, ouvertes)
    const montre = await read($, classement)
    const usage = await $.session.usage({ breakdown: 'summary' }).catch(() => undefined)
    await suivreDossier($)
    if (!detection && racine) demarrerDetection($, racine)
    await detection
    // Lus pour que leurs changements redessinent le panneau.
    await read($, appli)
    await read($, enCours)
    await read($, modifs)
    await read($, options)
    await read($, projet)
    const projetDeplie = await read($, projetOuvert)
    const appliDepliee = await read($, appliOuverte)
    const pj = projetCourant
    const edite = await read($, optionsEnEdition)
    const a = appliCourante
    const marche = enCoursCourant
    const etape = await read($, lancement)
    const liste = modifsCourantes
    const listeOuverte = await read($, modifsOuvertes)
    const maintenant = await $.clock.now()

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

    // Une ligne « étiquette … valeur ». Le côté qui rétrécit passe à la ligne au lieu de déborder
    // sur l'autre : la valeur par défaut, l'élément de gauche avec etroit = 'gauche'.
    const ligne = (gauche: JSX.Element, droite: JSX.Element, etroit: 'gauche' | 'droite' = 'droite') => (
      <Box flexDirection="row" justifyContent="space-between" gap={2}>
        <Box flexShrink={etroit === 'gauche' ? 1 : 0} minWidth={0}>
          {gauche}
        </Box>
        <Box flexShrink={etroit === 'droite' ? 1 : 0} minWidth={0} alignItems="flex-end">
          {droite}
        </Box>
      </Box>
    )

    // La ligne qui résume un bloc replié : un clic sur le nom le déplie.
    const resume = (cle: string, ouvert: boolean, nom: string, droite: JSX.Element, basculer: () => unknown) => (
      <Box flexDirection="row" justifyContent="space-between" gap={2}>
        <Box flexShrink={1} minWidth={0}>
          <Button key={cle} plain label={ouvert ? `Replier ${nom}` : `Déplier ${nom}`} onPress={basculer}>
            <Text wrap="wrap">
              {ouvert ? '▾' : '▸'} {nom}
            </Text>
          </Button>
        </Box>
        <Box flexShrink={0}>{droite}</Box>
      </Box>
    )

    const blocProjet = pj && (
      <Box flexDirection="column" marginBottom={1}>
        <Text bold>Projet</Text>
        {resume(
          'projet',
          projetDeplie,
          pj.nom,
          <Text dimColor>{pj.lieu === 'cloud' ? 'dans le cloud' : 'cet ordinateur'}</Text>,
          () => update($, projetOuvert, v => !v),
        )}
        {projetDeplie && (
        <Box flexDirection="column" paddingLeft={2}>
        {pj.lieu === 'local' && pj.ordinateur && ligne(<Text dimColor>Ordinateur</Text>, <Text>{pj.ordinateur}</Text>)}
        {ligne(
          <Text dimColor>Dossier</Text>,
          pj.lieu === 'local' ? (
            // Un lien vers le dossier : l'application de bureau l'ouvre dans sa vue des fichiers.
            <Markdown text={'[' + pj.dossier.replace(/([\\\[\]_*`])/g, '\\$1') + '](<file:///' + pj.dossier.replace(/\\/g, '/') + '>)'} />
          ) : (
            <Text wrap="wrap">{pj.dossier}</Text>
          ),
        )}
        {ligne(
          <Text dimColor>GitHub</Text>,
          pj.depot ? <Text wrap="wrap">{pj.depot}</Text> : <Text dimColor>aucun dépôt</Text>,
        )}
        {pj.branche && ligne(<Text dimColor>Branche</Text>, <Text wrap="wrap">{pj.branche}</Text>)}
        {pj.fusion &&
          ligne(
            <Text dimColor>Fusion</Text>,
            pj.fusion.etat === 'fusionnee' ? (
              <Text color="#1D9E75">Fusionnée (PR {pj.fusion.numero})</Text>
            ) : pj.fusion.etat === 'ouverte' ? (
              <Text>PR {pj.fusion.numero} ouverte</Text>
            ) : pj.fusion.etat === 'fermee' ? (
              <Text dimColor>PR {pj.fusion.numero} fermée sans fusion</Text>
            ) : (
              <Text dimColor>Pas de PR</Text>
            ),
          )}
        {pj.nonEnregistres !== null &&
          ligne(
            <Text dimColor>Non enregistrés</Text>,
            pj.nonEnregistres === 0 ? (
              <Text dimColor>aucun</Text>
            ) : (
              <Text color="#BA7517">
                {pj.nonEnregistres} fichier{pj.nonEnregistres > 1 ? 's' : ''}
              </Text>
            ),
          )}
        </Box>
        )}
      </Box>
    )

    const application = a && (
      <Box flexDirection="column" marginBottom={1}>
        <Text bold>Application en cours</Text>
        {resume(
          'appli',
          appliDepliee,
          a.nom,
          // Pendant un lancement, son étape reste visible même bloc replié.
          etape !== null ? <Text>{etape}</Text> : <Text dimColor>{TYPES[a.type]}</Text>,
          () => update($, appliOuverte, v => !v),
        )}
        {appliDepliee && (
        <Box flexDirection="column" paddingLeft={2}>
        {ligne(
          <Text dimColor>État</Text>,
          marche ? (
            <Text color="#1D9E75">En cours{a.type === 'web' && a.url ? ` · ${a.url.replace(/^https?:\/\//, '')}` : ''}</Text>
          ) : (
            <Text dimColor>Arrêtée</Text>
          ),
        )}
        {ligne(<Text dimColor>Dernière mise à jour</Text>, <Text>{liste[0] ? quand(liste[0].heure, maintenant) : 'aucune'}</Text>)}
        {liste.length > 0 && (
          <Box flexDirection="row" justifyContent="space-between" gap={1}>
            <Box flexShrink={1} minWidth={0}>
              <Button
                key="modifs"
                plain
                label={listeOuverte ? 'Replier les dernières modifications' : 'Déplier les dernières modifications'}
                onPress={() => update($, modifsOuvertes, v => !v)}
              >
                <Text wrap="truncate-end">{listeOuverte ? '▾' : '▸'} Dernières modifications</Text>
              </Button>
            </Box>
            <Box flexShrink={0}>
              <Text dimColor>{liste.length}</Text>
            </Box>
          </Box>
        )}
        {listeOuverte && (
          <Box flexDirection="column" paddingLeft={2}>
            {liste.slice(0, MODIFS_VISIBLES).map(m =>
              ligne(<Text wrap="wrap">{m.fichier}</Text>, <Text dimColor>{quand(m.heure, maintenant)}</Text>, 'gauche'),
            )}
            {liste.length > MODIFS_VISIBLES && (
              <Text dimColor>
                {liste.length - MODIFS_VISIBLES} autre{liste.length - MODIFS_VISIBLES > 1 ? 's' : ''}
              </Text>
            )}
          </Box>
        )}
        {a.type !== 'android' &&
          (edite ? (
            <Input
              key="options"
              label="Options de lancement"
              placeholder="par exemple --simulate"
              value={optionsCourantes}
              submitLabel="Enregistrer"
              autoFocus
              onSubmit={valeur => {
                void regler($, valeur)
              }}
            />
          ) : (
            <Box flexDirection="row" justifyContent="space-between" gap={1}>
              <Box flexShrink={1} minWidth={0}>
                <Button
                  key="modifier-options"
                  plain
                  label="Modifier les options de lancement"
                  onPress={() => update($, optionsEnEdition, () => true)}
                >
                  <Text dimColor>Options de lancement</Text>
                </Button>
              </Box>
              <Box flexShrink={1} minWidth={0}>
                <Text wrap="wrap">{optionsCourantes || 'aucune'}</Text>
              </Box>
            </Box>
          ))}
        <Box marginTop={1}>
          <Button
            key="ouvrir"
            variant="secondary"
            label={etape ?? "Ouvrir l'application"}
            dimColor={etape !== null}
            onPress={() => {
              void lancer($)
            }}
          >
            <Text>{etape ?? "Ouvrir l'application"}</Text>
          </Button>
        </Box>
        </Box>
        )}
      </Box>
    )

    const basculer = (id: string) =>
      update($, ouvertes, l => (l.includes(id) ? l.filter(x => x !== id) : [...l, id]))

    return (
      <Box flexDirection="column">
        {blocProjet}
        {application}
        {(application || blocProjet) && <Text bold>Consommation</Text>}
        {contexte}
        {total}
        {lignes.length === 0 && <Text dimColor>Aucun appel d'outil pour l'instant.</Text>}
        {montre && lignes.map(k => {
          const d = k.donnees!
          const ouverte = deplies.includes(k.id)
          const cibles = Object.entries(regrouperCoupes(d.cibles)).sort((a, b) => b[1].tokens - a[1].tokens)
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
                    // Seule l'heure du dernier appel est montrée.
                    const derniere = v.heures[v.heures.length - 1]
                    return (
                      <Box flexDirection="column">
                        <Text wrap="wrap">{nom}</Text>
                        <Box flexDirection="row" justifyContent="space-between" gap={1}>
                          <Box flexShrink={1} minWidth={0}>
                            <Text dimColor size="caption" wrap="wrap">
                              {derniere !== undefined ? heure(derniere) : ''}
                            </Text>
                          </Box>
                          {chiffres(v.tokens, pourcent(v.tokens, d.tokens))}
                        </Box>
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
