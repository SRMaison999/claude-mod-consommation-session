# Consommation de la session

Un mode pour Claude Code qui ouvre, à droite de la conversation, un panneau intitulé
« Consommation de la session ».

## Ce que montre le panneau

- **Contexte** : la part de la fenêtre de contexte utilisée (« 34 % utilisé », « 134,9 k / 400 k »)
  et une liste pour régler la limite du compactage automatique.
- **Total** : le nombre de tokens consommés par la session, et un anneau qui répartit les outils
  par couleur.
- **Classement des outils** (masqué par défaut : un clic sur l'anneau l'affiche) : lecture de
  fichiers, commandes du terminal, recherche, navigateur, édition et autres outils, du plus gourmand
  au moins gourmand, avec le nombre de tokens et le pourcentage. Un clic sur une catégorie la déplie :
  les fichiers, commandes ou recherches qui consomment le plus, avec l'heure de chaque appel.
- **Synthèse** : le plus gros poste, par exemple « 58 % viennent de la lecture de fichiers ».

## Ce qui est exact et ce qui est estimé

- **Le total est exact** : c'est la somme de l'usage que l'API rapporte pour chaque réponse du modèle,
  sous-agents compris. Il compte à partir du moment où le mode est chargé.
- **La répartition par outil est estimée** (d'où le « ≈ ») : l'API facture par requête, jamais par
  outil. Le mode mesure la taille de ce que chaque appel d'outil fait entrer dans la conversation
  (environ 4 caractères par token). Les pourcentages portent sur le total des outils.
- Le mode lui-même ne consomme aucun token : il tourne sur la machine et n'appelle jamais le modèle.

## Installation

Il faut avoir accès à ce dépôt privé sur GitHub, et GitHub configuré sur l'ordinateur
(par exemple `gh auth login`, puis `gh auth setup-git`).

**Dans une session Claude Code du terminal**, taper :

```
/plugin install consommation-session --marketplace SRMaison999/claude-mod-consommation-session
```

Répondre `y` pour ajouter la source, puis choisir la portée **utilisateur** (pour tous les projets).

**Depuis un terminal (PowerShell)** :

```powershell
claude plugin install consommation-session --marketplace SRMaison999/claude-mod-consommation-session
```

**Dans l'application de bureau Claude** : bouton **+** à côté de la zone de message, puis
**Plugins**, **Add marketplace** avec `SRMaison999/claude-mod-consommation-session`, puis
**Add plugin**.

Le panneau s'ouvre au début de chaque nouvelle session. S'il est fermé, la commande `/consommation`
le rouvre.

## Mettre à jour

```powershell
claude plugin update consommation-session
```

Puis ouvrir une nouvelle session.

## Bon à savoir

- Le panneau demande une version récente de Claude Code. Une ancienne commande `claude` (par exemple
  installée par npm et jamais mise à jour) ne sait pas charger ce mode.
- Le terminal ne dessine pas l'anneau : une ligne « ▸ Classement » le remplace.
- La liste du compactage lance la commande `/autocompact` comme si on la tapait ; elle s'exécute
  quand la session est inactive.

## Développement

```powershell
claude plugin validate .
claude plugin test .
```
