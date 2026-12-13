# Tableau de bord

Un mode pour Claude Code qui ouvre, à droite de la conversation, un panneau en trois blocs :
**Projet**, **Application en cours** et **Consommation**. Il marche dans tous les projets ; les blocs
qui ne servent à rien dans un projet n'apparaissent pas.

## Ce que montre le panneau

### Projet

Replié par défaut : le nom du projet et « cet ordinateur » (ou « dans le cloud »). Un clic sur le nom
déplie le détail :

- **Ordinateur** : le nom de la machine ;
- **Dossier** : le dossier du projet. Dans l'application de bureau, un clic dessus l'ouvre dans la vue des fichiers de l'application (pas dans l'Explorateur Windows) ;
- **GitHub** : le dépôt (`propriétaire/nom`), ou « aucun dépôt » ;
- **Branche** : la branche en cours ;
- **Fusion** (sur une branche de travail seulement) : « Fusionnée (PR 42) », « PR 42 ouverte »,
  « fermée sans fusion » ou « Pas de PR ». Il faut l'outil `gh` installé et connecté à GitHub ;
- **Non enregistrés** : le nombre de fichiers modifiés et pas encore enregistrés dans git.

Ces informations sont relues toutes les 30 secondes et après chaque modification faite par Claude.
Le panneau suit aussi le changement de dossier : l'application de bureau ouvre une session dans un
dossier d'attente puis la rattache au projet.

### Application en cours

Présent seulement quand le projet est une application :

| Type | Reconnu par | « Ouvrir l'application » |
|---|---|---|
| Application web | un `package.json` avec un script `dev` ou `start` | démarre le serveur s'il ne répond pas (`npm run dev`), puis ouvre la page dans une nouvelle fenêtre du navigateur par défaut |
| Application Windows | un projet .NET qui ouvre une fenêtre (WinExe, Avalonia, WPF, WinForms) | compile (`dotnet build`), puis lance le programme dans sa propre fenêtre ; s'il tourne déjà, le met au premier plan |
| Application Android | `app/src/main/AndroidManifest.xml` | démarre l'émulateur si besoin, installe (`gradlew installDebug`), puis ouvre l'application |

Replié par défaut : le nom et le type. Un clic sur le nom déplie :

- **État** : « Arrêtée » ou « En cours » (avec l'adresse pour une application web). Un programme du
  même nom installé ailleurs ne compte pas : seul celui du dossier du projet est reconnu ;
- **Dernière mise à jour** et **Dernières modifications** (repliées) : les fichiers du projet que
  Claude a modifiés, du plus récent au plus ancien, avec l'heure ;
- **Options de lancement** : un clic permet de les écrire, par exemple `--simulate`. Elles sont
  gardées par le mode, projet par projet, sur cet ordinateur (rien n'est écrit dans le projet) ;
- le bouton **Ouvrir l'application**. Pendant le lancement, son étape (« Compilation… »,
  « Lancement… ») s'affiche aussi sur la ligne repliée. Une erreur de compilation s'affiche dans un
  message, et rien n'est lancé.

Si la détection se trompe, un fichier `.claude/application.json` dans le projet peut la corriger :

```json
{ "type": "windows", "projet": "src/MonAppli/MonAppli.csproj", "arguments": ["--demo"] }
```

Clés possibles : `type` (`web`, `windows` ou `android`), `url` et `commande` (web), `projet` et
`arguments` (Windows), `paquet` (Android).

### Consommation

- **Contexte** : la part de la fenêtre de contexte utilisée (« 34 % utilisé », « 134,9 k / 400 k »)
  et une liste pour régler la limite du compactage automatique.
- **Total** : le nombre de tokens consommés par la session, et un anneau qui répartit les outils
  par couleur.
- **Classement des outils** (masqué par défaut : un clic sur l'anneau l'affiche) : lecture de
  fichiers, commandes du terminal, recherche, navigateur, édition et autres outils, du plus gourmand
  au moins gourmand, avec le nombre de tokens et le pourcentage. Un clic sur une catégorie la déplie :
  les fichiers, commandes ou recherches qui consomment le plus, en entier, avec l'heure du dernier
  appel.
- **Synthèse** : le plus gros poste, par exemple « 58 % viennent de la lecture de fichiers ».

## Ce qui est exact et ce qui est estimé

- **Le total est exact** : c'est la somme de l'usage que l'API rapporte pour chaque réponse du modèle,
  sous-agents compris. Il compte à partir du moment où le mode est chargé.
- **La répartition par outil est estimée** (d'où le « ≈ ») : l'API facture par requête, jamais par
  outil. Le mode mesure la taille de ce que chaque appel d'outil fait entrer dans la conversation
  (environ 4 caractères par token). Les pourcentages portent sur le total des outils.
- Le mode lui-même ne consomme aucun token : il tourne sur la machine et n'appelle jamais le modèle.

## Installation

**Dans une session Claude Code du terminal**, taper :

```
/plugin install tableau-de-bord --marketplace SRMaison999/claude-mod-tableau-de-bord
```

Répondre `y` pour ajouter la source, puis choisir la portée **utilisateur** (pour tous les projets).

**Depuis un terminal (PowerShell)** :

```powershell
claude plugin install tableau-de-bord --marketplace SRMaison999/claude-mod-tableau-de-bord
```

**Dans l'application de bureau Claude** : bouton **+** à côté de la zone de message, puis
**Plugins**, **Add marketplace** avec `SRMaison999/claude-mod-tableau-de-bord`, puis
**Add plugin**.

Le panneau s'ouvre au début de chaque nouvelle session. S'il est fermé, la commande `/tableau`
le rouvre et indique quelle application a été détectée.

## Mettre à jour

```powershell
claude plugin update tableau-de-bord
```

Puis ouvrir une nouvelle session.

**Avant, ce mode s'appelait « Consommation de la session »** (`consommation-session`). Pour passer
au nouveau nom, désinstaller l'ancien puis installer celui-ci :

```powershell
claude plugin uninstall consommation-session
claude plugin install tableau-de-bord --marketplace SRMaison999/claude-mod-tableau-de-bord
```

Les options de lancement déjà réglées sont à saisir de nouveau.

## Bon à savoir

- Le panneau demande une version récente de Claude Code. Une ancienne commande `claude` (par exemple
  installée par npm et jamais mise à jour) ne sait pas charger ce mode.
- Le lancement d'application est prévu pour Windows.
- La partie Android n'a pas été essayée sur un vrai émulateur.
- Seuls les fichiers modifiés par les outils d'édition de Claude apparaissent dans les dernières
  modifications, pas ceux changés par une commande du terminal.
- Le terminal ne dessine pas l'anneau : une ligne « ▸ Classement » le remplace.
- La liste du compactage lance la commande `/autocompact` comme si on la tapait ; elle s'exécute
  quand la session est inactive.
- Un mode ne peut pas changer le dossier de la session : pour travailler dans un autre dossier,
  ouvrir une nouvelle session.

## Développement

```powershell
claude plugin validate .
claude plugin test .
```
