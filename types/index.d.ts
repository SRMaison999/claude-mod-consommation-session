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

declare module 'claude-code' {
  interface PluginState {
    'consommation-session': { conso: Shaped<Conso>; ouvertes: string[]; classement: boolean }
  }
}
