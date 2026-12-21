# BudgetManager

Application de budget de couple : téléphone (Android, iOS) et ordinateur.

- Calcule chaque mois le virement de chacun vers le compte joint, pour un **reste à vivre identique**.
- Suit en temps réel les dépenses du compte joint, et produit un bilan mensuel.
- Tient l'historique des paiements de la maison et le solde de la reconnaissance de dette.

## Documentation

| Document                                             | Contenu                                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| [docs/01-specification.md](docs/01-specification.md) | Spécification fonctionnelle : règles de calcul, fonctionnalités, données |
| [docs/02-architecture.md](docs/02-architecture.md)   | Architecture, environnements, CI/CD, livraison, sauvegardes              |
| [docs/03-mise-en-place.md](docs/03-mise-en-place.md) | Configuration initiale de GitHub, Firebase et des sauvegardes            |

Les exemples et noms de ce dépôt sont fictifs : aucune donnée personnelle n'y est versionnée.

## Organisation

```
apps/web          Application PWA (React, TypeScript, Vite)
packages/core     Règles de calcul, en TypeScript pur, testées à 100 %
firebase          Configuration, règles d'accès Firestore et leurs tests
scripts           Sauvegarde, restauration, migrations et reprise initiale
```

## Développer

Prérequis : Node 24 (`nvm use`), pnpm (`corepack enable`), Java 25 pour les émulateurs Firebase.

```sh
pnpm install
pnpm emulators      # terminal 1 : émulateurs Auth et Firestore, aucune donnée réelle
pnpm dev            # terminal 2 : http://localhost:5173
```

| Commande          | Rôle                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm test`       | Tests unitaires (calcul, interface, scripts)                                                    |
| `pnpm test:rules` | Tests des règles d'accès, sur l'émulateur                                                       |
| `pnpm test:e2e`   | Tests de bout en bout sur les émulateurs (lance aussi ceux-ci), formats téléphone et ordinateur |
| `pnpm lint`       | Analyse du code                                                                                 |
| `pnpm typecheck`  | Vérification des types                                                                          |
| `pnpm format`     | Mise en forme                                                                                   |

## Contribuer

- Une branche par sujet, une pull request par modification.
- Messages de commit au format [Conventional Commits](https://www.conventionalcommits.org/fr/) : ils alimentent le journal des versions.
- Aucune donnée personnelle dans le dépôt (il est public) : noms et montants fictifs dans les tests et la documentation.
- `main` est protégée : la CI doit être au vert pour fusionner. Chaque fusion met à jour la recette ; la production n'est mise à jour qu'à la fusion de la pull request de version.
