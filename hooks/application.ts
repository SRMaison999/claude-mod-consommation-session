import type { EngineInterface } from 'claude-code'

import type { Appli, Modif, TypeAppli } from '../types'

// Le bloc « Application en cours » : quel type d'application est ouvert, est-elle lancée,
// comment la lancer dans une fenêtre séparée, et ce que Claude y a modifié.

export const TYPES: Record<TypeAppli, string> = {
  web: 'Application web',
  windows: 'Application Windows',
  android: 'Application Android',
}

/** Réglages facultatifs du projet, dans .claude/application.json. */
type Reglages = {
  type?: TypeAppli
  url?: string
  commande?: string[]
  projet?: string
  arguments?: string[]
  paquet?: string
}

const MODIFS_MAX = 50
const PROFONDEUR = 4
const IGNORES = new Set(['bin', 'obj', 'node_modules', 'publish', 'testresults', 'packages', 'dist', 'build', 'out'])

function joindre(base: string, ...parties: string[]): string {
  const sep = base.includes('\\') ? '\\' : '/'
  return [base.replace(/[\\/]+$/, ''), ...parties].join(sep)
}

function nomDe(chemin: string): string {
  const morceaux = chemin.split(/[\\/]/).filter(Boolean)
  return morceaux[morceaux.length - 1] ?? chemin
}

function normaliser(chemin: string): string {
  return chemin.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}

export function dansLeProjet(chemin: string, racine: string): boolean {
  return normaliser(chemin).startsWith(normaliser(racine) + '\\')
}

async function lireTexte($: EngineInterface, chemin: string): Promise<string | undefined> {
  try {
    return await $.fs.read(chemin)
  } catch {
    return undefined
  }
}

async function lireJson($: EngineInterface, chemin: string): Promise<Record<string, unknown> | undefined> {
  const texte = await lireTexte($, chemin)
  if (texte === undefined) return undefined
  try {
    const v: unknown = JSON.parse(texte)
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

function listeDeTextes(v: unknown): string[] | undefined {
  return Array.isArray(v) && v.every(x => typeof x === 'string') ? (v as string[]) : undefined
}

async function chercherCsproj($: EngineInterface, dossier: string, profondeur: number, trouves: string[]): Promise<void> {
  if (profondeur < 0) return
  const entrees = await $.fs.list(dossier).catch(() => [])
  for (const f of entrees) {
    if (f.kind === 'file' && f.name.toLowerCase().endsWith('.csproj')) trouves.push(joindre(dossier, f.name))
    else if (f.kind === 'dir' && !f.name.startsWith('.') && !IGNORES.has(f.name.toLowerCase())) {
      await chercherCsproj($, joindre(dossier, f.name), profondeur - 1, trouves)
    }
  }
}

function portParDefaut(script: string): number {
  const port = /--port[ =](\d+)/.exec(script)
  if (port?.[1]) return Number(port[1])
  if (/\bvite\b/.test(script)) return 5173
  if (/\bastro\b/.test(script)) return 4321
  if (/\bng serve\b/.test(script)) return 4200
  return 3000
}

/** Le type d'application du projet, ou undefined pour un projet qui n'en est pas une. */
export async function detecter($: EngineInterface, racine: string): Promise<Appli | undefined> {
  const r = (await lireJson($, joindre(racine, '.claude', 'application.json'))) as Reglages | undefined
  const reglages: Reglages = r ?? {}

  // Application web : un package.json avec un script dev ou start.
  const pkg = await lireJson($, joindre(racine, 'package.json'))
  const scripts = (pkg?.scripts ?? {}) as Record<string, unknown>
  const script = typeof scripts.dev === 'string' ? 'dev' : typeof scripts.start === 'string' ? 'start' : undefined
  if ((reglages.type ?? 'web') === 'web' && (script || reglages.type === 'web')) {
    const lancement = await lireJson($, joindre(racine, '.claude', 'launch.json'))
    const configs = (Array.isArray(lancement?.configurations) ? lancement.configurations : []) as Record<string, unknown>[]
    const port = configs.map(c => c.port).find((p): p is number => typeof p === 'number')
    const texteScript = script ? String(scripts[script]) : ''
    return {
      type: 'web',
      nom: typeof pkg?.name === 'string' ? pkg.name : nomDe(racine),
      racine,
      url: reglages.url ?? `http://localhost:${port ?? portParDefaut(texteScript)}`,
      commande: listeDeTextes(reglages.commande) ?? ['npm', 'run', script ?? 'dev'],
    }
  }

  // Application Android : un manifeste et un module app Gradle.
  const manifeste = await $.fs.exists(joindre(racine, 'app', 'src', 'main', 'AndroidManifest.xml')).catch(() => false)
  if ((reglages.type ?? 'android') === 'android' && (manifeste || reglages.type === 'android')) {
    const gradle =
      (await lireTexte($, joindre(racine, 'app', 'build.gradle.kts'))) ??
      (await lireTexte($, joindre(racine, 'app', 'build.gradle'))) ??
      ''
    const id = /applicationId\s*=?\s*["']([^"']+)["']/.exec(gradle) ?? /namespace\s*=?\s*["']([^"']+)["']/.exec(gradle)
    return { type: 'android', nom: nomDe(racine), racine, paquet: reglages.paquet ?? id?.[1] ?? '' }
  }

  // Application Windows : un projet .NET qui ouvre une fenêtre (Avalonia, WPF, WinForms).
  if ((reglages.type ?? 'windows') === 'windows') {
    let candidats: string[] = []
    if (reglages.projet) candidats = [joindre(racine, reglages.projet)]
    else await chercherCsproj($, racine, PROFONDEUR, candidats)
    const fenetres: { chemin: string; executable: string; score: number }[] = []
    for (const chemin of candidats) {
      const texte = (await lireTexte($, chemin)) ?? ''
      const nom = nomDe(chemin).replace(/\.csproj$/i, '')
      const ouvreFenetre =
        reglages.projet !== undefined ||
        /<OutputType>\s*WinExe/i.test(texte) ||
        /Avalonia\.Desktop|<UseWPF>\s*true|<UseWindowsForms>\s*true/i.test(texte)
      if (!ouvreFenetre || /tests?$/i.test(nom)) continue
      const assembly = /<AssemblyName>\s*([^<\s]+)\s*</i.exec(texte)?.[1] ?? nom
      const score = (/[\\/]src[\\/]/i.test(chemin) ? 2 : 0) + (/\.App$|\.Desktop$/i.test(nom) ? 1 : 0)
      fenetres.push({ chemin, executable: assembly, score })
    }
    fenetres.sort((a, b) => b.score - a.score || a.chemin.length - b.chemin.length)
    const choisi = fenetres[0]
    if (choisi) {
      return {
        type: 'windows',
        nom: nomDe(choisi.chemin).replace(/\.csproj$/i, ''),
        racine,
        projet: choisi.chemin,
        executable: choisi.executable,
        arguments: listeDeTextes(reglages.arguments) ?? [],
      }
    }
  }
  return undefined
}

/** Coupe les options aux espaces, sauf entre guillemets. */
export function decouper(options: string): string[] {
  return [...options.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2] ?? '').filter(o => o !== '')
}

function cleOptions(racine: string): string {
  return `options:${normaliser(racine)}`
}

/** Les options de lancement réglées pour ce projet, gardées par le mod (pas dans le projet). */
export async function lireOptions($: EngineInterface, racine: string): Promise<string> {
  const v = await $.store.get(cleOptions(racine)).catch(() => undefined)
  return typeof v === 'string' ? v : ''
}

export async function ecrireOptions($: EngineInterface, racine: string, options: string): Promise<void> {
  if (options === '') await $.store.delete(cleOptions(racine))
  else await $.store.set(cleOptions(racine), options)
}

export type Etat = { enCours: boolean; pid?: number }

// Le chemin d'un processus ne change pas : il est demandé une fois par numéro de processus.
const provenance = new Map<number, string>()

async function duProjet($: EngineInterface, pid: number, a: Appli): Promise<boolean> {
  let chemin = provenance.get(pid)
  if (chemin === undefined) {
    const r = await $.process.run(['powershell', '-NoProfile', '-Command', `(Get-Process -Id ${pid}).Path`], {
      timeoutMs: 15000,
    })
    chemin = r.stdout.trim()
    provenance.set(pid, chemin)
  }
  const dossier = (a.projet ?? '').replace(/[\\/][^\\/]*$/, '')
  return chemin !== '' && dossier !== '' && dansLeProjet(chemin, dossier)
}

/** L'application tourne-t-elle ? */
export async function etatDe($: EngineInterface, a: Appli): Promise<Etat> {
  try {
    if (a.type === 'web' && a.url) {
      await $.http.fetch(a.url)
      return { enCours: true }
    }
    if (a.type === 'windows' && a.executable) {
      const exe = a.executable.toLowerCase()
      const r = await $.process.run(['tasklist', '/FI', `IMAGENAME eq ${a.executable}.exe`, '/FO', 'CSV', '/NH'])
      const pids = r.stdout
        .split(/\r?\n/)
        .filter(l => l.toLowerCase().startsWith(`"${exe}.exe"`))
        .map(l => Number(/^"[^"]*","(\d+)"/.exec(l)?.[1]))
        .filter(n => Number.isFinite(n))
      // Un programme du même nom installé ailleurs (une autre version, celle de tous les jours)
      // n'est pas l'application du projet : seul compte un exécutable rangé dans le projet.
      for (const pid of pids) {
        if (await duProjet($, pid, a)) return { enCours: true, pid }
      }
      return { enCours: false }
    }
    if (a.type === 'android' && a.paquet) {
      const r = await $.process.run(['adb', 'shell', 'pidof', a.paquet], { timeoutMs: 5000 })
      return { enCours: r.exitCode === 0 && r.stdout.trim() !== '' }
    }
  } catch {
    // Injoignable ou introuvable : considérée comme arrêtée.
  }
  return { enCours: false }
}

/** Le navigateur par défaut, et l'option qui lui fait ouvrir une nouvelle fenêtre. */
async function navigateur($: EngineInterface): Promise<{ exe: string; option: string } | undefined> {
  try {
    const choix = await $.process.run([
      'reg',
      'query',
      'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice',
      '/v',
      'ProgId',
    ])
    const progId = /ProgId\s+REG_SZ\s+(\S+)/.exec(choix.stdout)?.[1]
    if (!progId) return undefined
    const cmd = await $.process.run(['reg', 'query', `HKCR\\${progId}\\shell\\open\\command`, '/ve'])
    const exe = /REG_SZ\s+"([^"]+\.exe)"/i.exec(cmd.stdout)?.[1]
    if (!exe) return undefined
    if (/firefox\.exe$/i.test(exe)) return { exe, option: '-new-window' }
    if (/(chrome|msedge|brave|vivaldi|opera)\.exe$/i.test(exe)) return { exe, option: '--new-window' }
    return undefined
  } catch {
    return undefined
  }
}

async function attendre($: EngineInterface, a: Appli, secondes: number): Promise<boolean> {
  for (let i = 0; i < secondes; i += 1.5) {
    if ((await etatDe($, a)).enCours) return true
    await $.clock.sleep(1500)
  }
  return false
}

function erreurs(sortie: string): string {
  const lignes = sortie.split(/\r?\n/).filter(l => /error/i.test(l))
  return (lignes.slice(0, 2).join(' ') || sortie.trim().split(/\r?\n/).slice(-2).join(' ')).slice(0, 300)
}

/**
 * Démarre l'application si besoin, puis l'ouvre dans une fenêtre séparée.
 * Renvoie un message d'erreur, ou undefined quand tout s'est bien passé.
 */
export async function ouvrir(
  $: EngineInterface,
  a: Appli,
  options: string,
  signaler: (texte: string) => Promise<void>,
): Promise<string | undefined> {
  if (a.type === 'web' && a.url && a.commande) {
    if (!(await etatDe($, a)).enCours) {
      await signaler('Démarrage du serveur…')
      // Dans sa propre fenêtre de console, réduite : le serveur survit à la session.
      // Les options de lancement vont au script : « npm run dev -- <options> ».
      const opts = decouper(options)
      const commande = opts.length === 0 ? a.commande : a.commande[0] === 'npm' ? [...a.commande, '--', ...opts] : [...a.commande, ...opts]
      await $.process.run(['cmd', '/c', 'start', `Serveur ${a.nom}`, '/min', 'cmd', '/c', ...commande], {
        cwd: a.racine,
        timeoutMs: 15000,
      })
      if (!(await attendre($, a, 120))) return `Le serveur ne répond pas sur ${a.url} après 2 minutes.`
    }
    const nav = await navigateur($)
    const argv = nav ? ['cmd', '/c', 'start', '', nav.exe, nav.option, a.url] : ['cmd', '/c', 'start', '', a.url]
    await $.process.run(argv, { timeoutMs: 15000 })
    return undefined
  }

  if (a.type === 'windows' && a.projet && a.executable) {
    const etat = await etatDe($, a)
    if (etat.enCours && etat.pid) {
      // Déjà ouverte : sa fenêtre passe au premier plan.
      await $.process.run(
        ['powershell', '-NoProfile', '-Command', `(New-Object -ComObject WScript.Shell).AppActivate(${etat.pid}) | Out-Null`],
        { timeoutMs: 15000 },
      )
      return undefined
    }
    await signaler('Compilation…')
    const build = await $.process.run(['dotnet', 'build', a.projet, '-nologo', '-v', 'm'], {
      cwd: a.racine,
      timeoutMs: 600000,
    })
    if (build.exitCode !== 0) return `Compilation échouée : ${erreurs(build.stdout + '\n' + build.stderr)}`
    // dotnet écrit « <nom du projet> -> <chemin de la dll> » ; l'exécutable est à côté de la dll.
    const echappe = a.nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const dll = new RegExp(`^\\s*${echappe} -> (.+\\.dll)\\s*$`, 'im').exec(build.stdout)?.[1]
    const exe = dll?.replace(/\.dll$/i, '.exe')
    if (!exe || !(await $.fs.exists(exe).catch(() => false))) return "Exécutable introuvable après la compilation."
    await signaler('Lancement…')
    await $.process.run(['cmd', '/c', 'start', '', exe, ...(a.arguments ?? []), ...decouper(options)], {
      cwd: a.racine,
      timeoutMs: 15000,
    })
    return undefined
  }

  if (a.type === 'android') {
    if (!a.paquet) return "Identifiant de l'application Android introuvable (applicationId)."
    const appareils = await $.process.run(['adb', 'devices'], { timeoutMs: 15000 }).catch(() => undefined)
    if (!appareils) return 'adb est introuvable : le SDK Android est-il installé ?'
    if (!/\tdevice\b/.test(appareils.stdout)) {
      const sdk =
        (await $.env.get('ANDROID_HOME')) ??
        (await $.env.get('ANDROID_SDK_ROOT')) ??
        joindre((await $.env.get('LOCALAPPDATA')) ?? '', 'Android', 'Sdk')
      const emulateur = joindre(sdk, 'emulator', 'emulator.exe')
      const avds = await $.process.run([emulateur, '-list-avds'], { timeoutMs: 15000 }).catch(() => undefined)
      const avd = avds?.stdout.split(/\r?\n/).map(l => l.trim()).find(l => l && !l.startsWith('INFO'))
      if (!avd) return 'Aucun émulateur Android trouvé.'
      await signaler("Démarrage de l'émulateur…")
      await $.process.run(['cmd', '/c', 'start', '', emulateur, '-avd', avd], { timeoutMs: 15000 })
      await $.process.run(['adb', 'wait-for-device'], { timeoutMs: 180000 })
      for (let i = 0; i < 120; i++) {
        const boot = await $.process.run(['adb', 'shell', 'getprop', 'sys.boot_completed'], { timeoutMs: 5000 })
        if (boot.stdout.trim() === '1') break
        await $.clock.sleep(1500)
      }
    }
    await signaler('Installation…')
    const installation = await $.process.run([joindre(a.racine, 'gradlew.bat'), 'installDebug'], {
      cwd: a.racine,
      timeoutMs: 600000,
    })
    if (installation.exitCode !== 0) return `Installation échouée : ${erreurs(installation.stdout + '\n' + installation.stderr)}`
    await $.process.run(['adb', 'shell', 'monkey', '-p', a.paquet, '-c', 'android.intent.category.LAUNCHER', '1'], {
      timeoutMs: 15000,
    })
    return undefined
  }
  return "Type d'application non pris en charge."
}

function cleModifs(racine: string): string {
  return `modifs:${normaliser(racine)}`
}

/** Les fichiers du projet modifiés par Claude, du plus récent au plus ancien. */
export async function lireModifs($: EngineInterface, racine: string): Promise<Modif[]> {
  const v = await $.store.get(cleModifs(racine)).catch(() => undefined)
  return Array.isArray(v) ? (v as Modif[]).filter(m => m && typeof m.chemin === 'string') : []
}

export async function noterModif($: EngineInterface, racine: string, chemin: string, heure: number): Promise<void> {
  const avant = await lireModifs($, racine)
  const cle = normaliser(chemin)
  const liste = [{ chemin, fichier: nomDe(chemin), heure }, ...avant.filter(m => normaliser(m.chemin) !== cle)]
  await $.store.set(cleModifs(racine), liste.slice(0, MODIFS_MAX))
}
