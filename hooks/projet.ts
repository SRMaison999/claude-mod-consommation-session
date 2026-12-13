import type { EngineInterface } from 'claude-code'

import type { Fusion, Projet } from '../types'

// Le bloc « Projet » : où l'on travaille (dossier, ordinateur), le dépôt GitHub, la branche
// et si elle a été fusionnée.

function nomDe(chemin: string): string {
  const morceaux = chemin.split(/[\\/]/).filter(Boolean)
  return morceaux[morceaux.length - 1] ?? chemin
}

/** « propriétaire/nom » d'une adresse GitHub, en https ou en ssh. */
export function depotGitHub(remote: string | null | undefined): string | null {
  if (!remote) return null
  const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(remote.trim())
  return m ? `${m[1]}/${m[2]}` : null
}

async function git($: EngineInterface, racine: string, args: string[]): Promise<string | undefined> {
  try {
    const r = await $.process.run(['git', ...args], { cwd: racine, timeoutMs: 15000 })
    return r.exitCode === 0 ? r.stdout.trim() : undefined
  } catch {
    return undefined
  }
}

/** L'état de la branche sur GitHub : fusionnée, PR ouverte, fermée, ou pas de PR. */
async function fusionDe($: EngineInterface, racine: string, depot: string, branche: string): Promise<Fusion | undefined> {
  try {
    const r = await $.process.run(
      ['gh', 'pr', 'list', '--repo', depot, '--head', branche, '--state', 'all', '--json', 'number,state', '--limit', '1'],
      { cwd: racine, timeoutMs: 20000 },
    )
    if (r.exitCode !== 0) return undefined
    const liste = JSON.parse(r.stdout) as { number: number; state: string }[]
    const pr = liste[0]
    if (!pr) return { etat: 'aucune' }
    const etat = pr.state === 'MERGED' ? 'fusionnee' : pr.state === 'OPEN' ? 'ouverte' : 'fermee'
    return { etat, numero: pr.number }
  } catch {
    // gh absent ou pas connecté : on n'affiche pas la ligne Fusion.
    return undefined
  }
}

export async function lireProjet($: EngineInterface, racine: string): Promise<Projet> {
  const info = await $.session.info().catch(() => undefined)
  const cloud = info?.isHosted === true
  const ordinateur = cloud ? undefined : await $.env.get('COMPUTERNAME').catch(() => undefined)
  const depot = await $.session.repo().catch(() => null)
  const dossier = racine
  const github = depotGitHub(depot?.remote)
  const branche = depot ? await git($, racine, ['rev-parse', '--abbrev-ref', 'HEAD']) : undefined
  // La branche principale du dépôt : celle que vise origin/HEAD, sinon main ou master.
  const principale =
    (await git($, racine, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']))?.replace(/^origin\//, '') ??
    ((await git($, racine, ['rev-parse', '--verify', '--quiet', 'refs/heads/master'])) !== undefined &&
    (await git($, racine, ['rev-parse', '--verify', '--quiet', 'refs/heads/main'])) === undefined
      ? 'master'
      : 'main')
  const statut = depot ? await git($, racine, ['status', '--porcelain']) : undefined
  const nonEnregistres = statut === undefined ? undefined : statut.split(/\r?\n/).filter(l => l.trim() !== '').length
  const surPrincipale = branche === undefined || branche === principale || branche === 'HEAD'
  const fusion = github && branche && !surPrincipale ? await fusionDe($, racine, github, branche) : undefined
  return {
    nom: nomDe(depot?.root ?? racine),
    dossier,
    lieu: cloud ? 'cloud' : 'local',
    ordinateur: ordinateur ?? null,
    depot: github ?? (depot ? (depot.name ?? 'dépôt git sans GitHub') : null),
    branche: branche ?? null,
    surPrincipale,
    fusion: fusion ?? null,
    nonEnregistres: nonEnregistres ?? null,
  }
}
