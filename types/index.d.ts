export type Cible = { tokens: number; appels: number; heures: number[] }

export type Categorie = { tokens: number; appels: number; cibles: Record<string, Cible> }

export type Conso = {
  /** Le suivi a commencé : l'historique déjà dans le contexte a été repris. */
  amorce: boolean
  /** Le moment où le suivi a commencé, s'il a commencé en cours de session. */
  depuis: number | null
  total: number
  mode: number
  categories: Record<string, Categorie>
}

export type TypeAppli = 'web' | 'windows' | 'android'

export type Appli = {
  type: TypeAppli
  nom: string
  racine: string
  /** Web : l'adresse locale. */
  url?: string
  /** Web : la commande qui démarre le serveur. */
  commande?: string[]
  /** Windows : le projet .csproj. */
  projet?: string
  /** Windows : le nom de l'exécutable, sans « .exe ». */
  executable?: string
  /** Windows : les arguments passés à l'application. */
  arguments?: string[]
  /** Android : l'identifiant de l'application. */
  paquet?: string
}

/** Un fichier du projet modifié par Claude, à sa dernière modification. */
export type Modif = { chemin: string; fichier: string; heure: number }

/** La branche sur GitHub : sa dernière pull request. */
export type Fusion = { etat: 'fusionnee' | 'ouverte' | 'fermee' | 'aucune'; numero?: number }

export type Projet = {
  nom: string
  dossier: string
  lieu: 'local' | 'cloud'
  /** Le nom de cet ordinateur, quand la session tourne en local. */
  ordinateur: string | null
  /** « propriétaire/nom » sur GitHub, ou un autre dépôt git, ou null sans dépôt. */
  depot: string | null
  branche: string | null
  surPrincipale: boolean
  fusion: Fusion | null
  /** Fichiers modifiés et pas encore enregistrés dans git. */
  nonEnregistres: number | null
}

declare module 'claude-code' {
  interface PluginState {
    'consommation-session': {
      conso: Shaped<Conso>
      ouvertes: string[]
      classement: boolean
      /** L'application détectée dans le projet, null quand ce n'en est pas une. */
      appli: Appli | null
      enCours: boolean
      /** L'étape du lancement en cours, null hors lancement. */
      lancement: string | null
      modifs: Modif[]
      modifsOuvertes: boolean
      /** Les options de lancement du projet (par exemple --simulate). */
      options: string
      optionsEnEdition: boolean
      projet: Projet | null
      /** Les blocs Projet et Application : repliés par défaut, un clic sur leur ligne les déplie. */
      projetOuvert: boolean
      appliOuverte: boolean
    }
  }
}
