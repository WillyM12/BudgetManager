# BudgetManager : architecture, livraison et exploitation

Version 1.0, 21/12/2026. Complète `01-specification.md`.

## 1. Vue d'ensemble

```
 Téléphones (Android, iOS) et ordinateurs
 └── Application web installable (PWA) : React + TypeScript
        │  temps réel, cache hors ligne
        ▼
 Firebase (offre gratuite Spark)
 ├── Authentication : comptes des deux membres du foyer
 ├── Firestore : données du foyer
 └── Hosting : distribution de l'application

 Cloudflare Workers (offre gratuite)
 └── bank-sync : déclenché 4 fois par jour, plus « Actualiser » depuis l'appli
        │  DSP2, clé privée stockée en secret
        ▼
     Enable Banking (mode restreint, gratuit) ──► banque, compte joint
```

**Principe directeur : toute la logique métier vit dans un module pur et testé** (`packages/core`), sans dépendance à Firebase ni à React. L'interface et la synchronisation ne font qu'appeler ce module.

## 2. Choix techniques

| Besoin | Choix | Pourquoi |
|---|---|---|
| Une seule base de code pour téléphone et ordinateur | PWA, avec React 19, TypeScript et Vite | Gratuit sur iOS, contrairement à l'App Store (99 $/an). Mise à jour instantanée, sans validation de store. |
| Hors ligne et mises à jour | `vite-plugin-pwa` (Workbox), en mode `prompt` | La mise à jour est proposée, jamais imposée pendant une saisie. |
| Base partagée en temps réel | Firestore | Synchronisation et cache hors ligne natifs, offre gratuite sans mise en veille. |
| Connexion | Firebase Auth : Google, plus lien par e-mail en secours | Pas de mot de passe à gérer. |
| Secrets bancaires | Cloudflare Worker | La clé Enable Banking ne doit jamais être dans le client. Offre gratuite, tâches planifiées incluses, sans carte bancaire. |
| Agrégation bancaire | Enable Banking, mode restreint | Seule offre gratuite DSP2 ouverte aux nouveaux comptes (GoCardless est fermé depuis 2025). |
| État et données côté client | Écouteurs Firestore temps réel et contextes React | Le cache hors ligne de Firestore suffit : pas de bibliothèque de cache en plus. Les écouteurs se réabonnent après un refus passager. |
| Interface | Composants maison, CSS Modules et jetons de design | Pas de dépendance lourde. Accessibilité maîtrisée. |
| Gestion des paquets | pnpm, en monorepo (workspaces) | Le module de calcul, l'appli et le worker partagent les types. |

## 3. Organisation du dépôt

```
BudgetManager/
├── apps/web/              Application PWA (React)
├── packages/core/         Règles de calcul, modèle, migrations (TypeScript pur)
├── workers/bank-sync/     Cloudflare Worker de synchronisation bancaire
├── firebase/              firestore.rules, firestore.indexes.json et leurs tests (firebase.json à la racine)
├── scripts/               Migrations, sauvegarde et restauration, reprise initiale
├── docs/                  Analyse, spécification, architecture, décisions (ADR)
└── .github/workflows/     Intégration et livraison continues
```

## 4. Données (Firestore)

```
households/{hid}
  members: [uidA, uidB]              ← base des règles d'accès ; l'ordre fixe l'affichage
  profiles: { uid: { firstName } }
  schemaVersion: number
  ├── settings/{versionId}           taux du foyer, emprunt, épargne ; valides à partir d'un mois
  ├── memberSettings/{versionId}     valeur et part employeur des TR, taux individualisé, par membre
  ├── categories/{id}
  ├── charges/{id}                   versions[{ from, to, amount }], payeur, rattachement, motif bancaire
  ├── incomes/{YYYY-MM}_{memberId}   salaire versé, imposable, TR reçus, solde de carte TR
  ├── months/{YYYY-MM}               clôture : calcul figé, solde du compte joint, report des TR
  ├── housePayments/{id}             apport, mensualité ou travaux ; montant par membre ; source
  ├── bankConnections/{id}           compte joint : IBAN masqué, expiration du consentement (aucun jeton)
  ├── transactions/{bankTxId}        opération (écrite par le worker), classement manuel éventuel
  ├── rules/{id}                     motif, cible : catégorie, charge ou « ignorer » (débits et crédits)
  └── pushSubscriptions/{empreinte}  abonnement aux notifications d'un téléphone, au nom d'un membre

invitations/{code}                   foyer, créateur, prénom affiché, expiration (7 jours)
bankSessions/{hid}                   session Enable Banking du foyer (worker uniquement)
bankStates/{state}                   demande de connexion en cours, 1 heure (worker uniquement)
pushStates/{hid}                     rappels déjà notifiés au foyer (worker uniquement)
```

Règles d'accès :
* lecture et écriture réservées à `request.auth.uid in households/{hid}.members` ;
* un foyer est créé par un seul membre, lui-même. Le conjoint le rejoint avec un lien d'invitation : le code (20 caractères aléatoires) est le secret partagé, lisible à l'unité mais jamais listable. L'adhésion n'est acceptée que pour un foyer d'un seul membre, avec un code valide et non expiré, en n'ajoutant que soi-même ;
* `transactions` et `bankConnections` sont écrites par le worker, avec un compte de service. Le client ne modifie d'une opération que son classement manuel (`manual`) ;
* `bankSessions`, `bankStates` et `pushStates` sont inaccessibles au client ;
* un abonnement aux notifications (`pushSubscriptions`) n'est lu, écrit et supprimé que par le membre qui l'a créé ;
* `months/*` est créé par le membre qui clôture (`closedBy`), puis jamais modifié ; le supprimer rouvre le mois.

Les règles sont testées automatiquement avec l'émulateur.

## 5. Synchronisation bancaire

1. **Autorisation initiale.** Depuis les réglages, l'appli appelle le worker (`POST /connect`, jeton Firebase), qui renvoie l'adresse de la banque. Le retour arrive sur `/callback`, avec un état à usage unique valable 1 heure. La session est enregistrée dans `bankSessions/{hid}`, puis l'appli est rouverte sur `/reglages?banque=…`.
   En mode restreint d'Enable Banking, le compte doit aussi avoir été lié une fois dans le Control Panel.
2. **Synchronisation planifiée.** Une tâche cron tourne 4 fois par jour (7 h, 12 h, 17 h et 21 h, heure d'hiver). Elle lit les opérations comptabilisées depuis 10 jours avant la dernière synchronisation (90 jours la première fois) et les écrit dans Firestore. L'identifiant d'une opération est stable : les champs de classement écrits par l'appli sont conservés.
   Le classement n'est pas fait par le worker : l'appli applique les règles du module `core` (`classify.ts`) à l'affichage, si bien qu'une nouvelle règle reclasse aussi les opérations passées. Seul le classement manuel est enregistré, dans le champ `manual` de l'opération : c'est le seul champ que le client peut y écrire. Il désigne une destination, ou une **répartition** de 2 à 20 parts (catégories, charges, ou parts ignorées) dont la somme égale le montant de l'opération.

   Le **bilan du mois** (`review.ts`) est lui aussi calculé à l'affichage. Le prévu d'une catégorie est la somme des charges communes payées par le compte joint, mensuelles ou ponctuelles du mois. Le dépensé est la somme des opérations du mois, parts de répartition comprises : une charge compte dans sa catégorie, et un remboursement réduit la dépense. Les opérations ignorées et celles à classer restent hors bilan, mais leur montant est affiché, et la liste des ignorées se déplie (`ignoredOperations`). Chaque catégorie déplie ses opérations (`lineOperations`), rangées par charge sous une jauge du prévu face au dépensé de chacune, puis « Autre » pour ce qui est classé directement dans la catégorie (`lineParts`), qui mènent à leur classement. Les charges annuelles, lissées dans le budget mais prélevées en une fois, sont suivies à part. Une catégorie sans budget prévu apparaît dès qu'elle a des dépenses.

   Pour classer une opération, seules les charges communes payées par le compte joint et en cours ce mois-ci sont proposées (`jointChargesAt`) : ni les charges perso, ni celles payées directement par un membre, ni l'ancienne version d'une charge scindée.

   Les **virements des membres** vers le compte joint sont reconnus avant toute autre règle : un crédit dont le libellé contient le mot du profil d'un membre (son prénom par défaut, `transferPattern` sinon) est son virement. Il finance le budget et reste hors bilan. Un virement fait à partir du 20 compte pour le budget du mois suivant, sauf mois choisi à la main (`manual.month`). Seul le plus gros virement reconnu de chacun par mois de budget compte : les autres (remboursement d'une dépense, complément) redeviennent à classer. Un virement classé à la main compte toujours. L'accueil rapproche, pour chacun, les virements du mois du virement attendu (`transfers.ts`).

   Les **prélèvements du prêt immobilier** sont reconnus aux libellés saisis dans les Réglages (`loanPatterns` du foyer), avant les règles du foyer. Ceux du mois M−1 donnent la mensualité du budget de M, à la place de celle des paramètres du foyer, pour le calcul des virements comme pour la page Maison (`assembleMonth`, `loanDebits`). Le bilan leur consacre une ligne : mensualité prévue face aux prélèvements du mois. La mensualité ne se saisit plus : les paramètres du foyer l'affichent en lecture seule, avec son origine ; la valeur enregistrée reste celle des mois sans prélèvement connu.

   L'écran **Opérations** se filtre par une recherche dans le libellé (sans accents ni casse) et par statut (pastilles) ; « Plus de filtres » ajoute le sens, la catégorie ou la charge (parts de répartition comprises, le total ne compte que ces parts) et la période (mois affiché ou dates). Les filtres actifs restent visibles en étiquettes effaçables. Ils vivent dans l'adresse (`app/operations.ts`), ce qui les garde au retour du classement.

   La **clôture du mois** (`core/closing.ts`, `months/{AAAA-MM}`) se fait depuis le bilan, à partir du 1er du mois suivant ; l'accueil la rappelle. Elle fige le bilan, les virements attendus et reçus, la mensualité et le solde du compte joint au dernier jour du mois. Ce solde est recalculé à partir du dernier solde lu par la synchronisation (solde comptable de préférence) et des opérations passées depuis. Les TR dépensés viennent des revenus du mois, comme sur l'écran Revenus (`solde de fin du mois précédent + TR reçus − solde de fin du mois`) : rien n'est ressaisi, et un solde manquant ou incohérent renvoie vers Revenus avant de clôturer. Ils s'ajoutent à la catégorie choisie et se voient à part dans le bilan. Un mois clôturé affiche son bilan figé ; le rouvrir supprime le document. L'écran **Historique** (`/historique`, onglet de la navigation et lien depuis le bilan) liste les mois clôturés avec leur verdict (`core/closing.ts`, `history`) : « OK » si la dépense reste dans le prévu, « Dépassé » sinon, avec l'écart, la part des TR, les virements reçus face aux attendus et le solde du compte joint.
3. **« Actualiser ».** Un appel authentifié avec le jeton Firebase de l'utilisateur, que le worker vérifie. Il est limité par la banque.
4. **Expiration.** Le consentement dure environ 180 jours. Le worker enregistre la date d'expiration, et l'appli prévient 15 jours avant.
5. **Notifications.** Après chaque synchronisation planifiée, même en échec, le worker calcule les rappels du foyer avec le module `core` (`reminders.ts`), comme la cloche de l'appli, sans ceux qu'un membre a masqués. Les rappels absents de `pushStates/{hid}` sont envoyés en un seul message à chaque téléphone abonné (`notify.ts`) : leurs titres, sans montant. Le message est chiffré pour le téléphone (RFC 8291) et signé par les clés VAPID de l'environnement (RFC 8292), avec WebCrypto (`webpush.ts`) : aucun service tiers. Un abonnement que le service de push déclare disparu (404 ou 410) est supprimé. Le service worker de l'appli (`public/push-sw.js`) affiche la notification, met à jour la pastille de l'icône, et ouvre les rappels d'un toucher.
6. **Secrets du worker** : clé privée Enable Banking, compte de service Firebase, clé privée VAPID. Rien de tout cela n'est dans le dépôt.

Le worker parle à Firestore par l'API REST, avec un compte de service dédié (rôle *Cloud Datastore User*). Il est testé avec de faux serveurs (Google, Firestore, Enable Banking) : aucune requête ne sort pendant les tests.

## 6. Environnements

| | Prévisualisation | Recette | Production |
|---|---|---|---|
| Projet Firebase | `budgetmanager-dev-…` | `budgetmanager-dev-…` | `budgetmanager-prod-…` |
| Données | Fictives | Fictives (jeu de démonstration) | **Réelles** |
| Hébergement | Canal `preview` partagé par les pull requests (30 jours) | Site principal du projet de dev | Site de production |
| Worker | Aucun (opérations simulées) | `bank-sync-dev` (banque bac à sable) | `bank-sync` |
| Déclencheur | Ouverture ou mise à jour d'une pull request | Fusion sur `main` | **Publication d'une version** (décision manuelle) |

## 7. Intégration continue (chaque pull request)

Workflow `ci.yml` :
1. `pnpm install`, en cache.
2. Analyse du code (ESLint), formatage (Prettier) et vérification des types (`tsc --noEmit`).
3. **Tests unitaires** avec Vitest :
   * `packages/core` doit atteindre 100 % de couverture de branches ;
   * cas de référence de décembre 2026 au centime près ;
   * cas limites de la spec, section 4.4.
4. **Tests des règles Firestore** sur l'émulateur (Java 25 requis).
5. **Tests de bout en bout** (Playwright) sur les émulateurs : connexion, saisie des revenus, ajout d'une charge, calcul des virements, classement d'une opération, paiement maison. Exécutés en format téléphone et en format ordinateur.
6. Construction de l'appli et du worker.
7. Déploiement de la prévisualisation, puis publication de son adresse dans la pull request.

Tant qu'un environnement n'est pas configuré (`docs/03-mise-en-place.md`), la prévisualisation et la recette sont ignorées avec un message. La production, elle, échoue : une publication ne doit jamais passer inaperçue.

`main` est protégée : pull request obligatoire et contrôles au vert. En plus, `livraison.yml` rejoue toute la CI sur `main` avant tout déploiement.

Le dépôt est **public**, ce qui donne gratuitement la protection de branche, les environnements et des minutes de CI illimitées. En contrepartie :
* aucune donnée personnelle n'y est versionnée : noms et montants fictifs dans la doc et les tests ; les documents du foyer sont dans un dépôt privé séparé ;
* les pull requests venant de forks n'ont jamais accès aux secrets, et leur CI demande une approbation.

## 8. Livraison

### 8.1 Versions

* Les messages de commit suivent la convention **Conventional Commits** (`feat:`, `fix:`, `docs:`, `chore:`…).
* **release-please** maintient une pull request « chore(main): release x.y.z ». Elle contient le numéro de version (SemVer) et le `CHANGELOG.md`, générés à partir des commits.
* **Publier = fusionner cette pull request.** Cela crée l'étiquette `vX.Y.Z` et la release GitHub. Le même workflow, `livraison.yml`, déploie alors la production, après une CI au vert.

### 8.2 Déploiement (`deploy.yml`, appelé par `livraison.yml`)

Pour la production :

1. Sauvegarde chiffrée de la base de production (8.4).
2. Migrations de données (8.3), exécutées par un script idempotent.
3. Déploiement des règles et des index Firestore.
4. Déploiement du worker `bank-sync`.
5. Déploiement de l'appli sur Firebase Hosting.
6. Test de fumée : la page répond, la version affichée est la bonne.

L'environnement GitHub `production` contient les secrets de production. Il n'est accessible que depuis `main`.

### 8.3 Migrations

* Chaque foyer porte un `schemaVersion`. Les migrations sont numérotées dans `packages/core/src/migrations.ts`, testées unitairement, puis exécutées par `scripts/migrate.ts` à chaque déploiement : en recette, puis en production.
* Chaque migration est rejouable. La version du foyer est enregistrée après chaque migration, pour qu'une reprise après interruption reparte au bon endroit. Le script refuse de toucher à un foyer d'une version plus récente que son code.
* Le format des documents (`packages/core/src/documents.ts`) est partagé par l'appli, les migrations et la reprise initiale.
* **Elles se font en deux temps** : la version N ajoute (nouveau champ, double écriture), et la version N+1 retire l'ancien champ. Une version précédente reste ainsi compatible avec les données migrées, ce qui garantit le retour arrière.

### 8.4 Sauvegardes

* `backup.yml`, chaque semaine et avant chaque déploiement en production :
  1. export de toutes les collections du foyer en JSON ;
  2. chiffrement avec `age` à la volée (le fichier en clair n'est jamais écrit) : la clé publique est une variable GitHub, la clé privée est conservée hors ligne par l'administrateur ;
  3. stockage comme artefact GitHub, conservé 90 jours.
* Le script `scripts/restore.ts` restaure une sauvegarde (testé en recette).
* L'appli offre aussi un export JSON et Excel, à la demande.

### 8.5 Mise à jour sur les appareils

* Le service worker détecte la nouvelle version. L'appli affiche alors « Nouvelle version disponible : mettre à jour ». Le rechargement ne se fait que sur action de l'utilisateur, et jamais pendant une saisie non enregistrée.
* Après la mise à jour, un écran « Quoi de neuf » résume les changements en langage courant, à partir du changelog.
* Le numéro de version est visible dans les réglages.

### 8.6 Retour arrière

* Appli : « rollback » de Firebase Hosting vers la release précédente, en un clic, en moins d'une minute.
* Worker : `wrangler rollback`.
* Données : compatibles grâce aux migrations en deux temps. En dernier recours, restauration de la sauvegarde prise avant le déploiement.

## 9. Entretien

* **Dependabot** (intégré à GitHub, sans installation) propose des pull requests de mise à jour, toutes soumises à la CI :
  * paquets npm chaque lundi : mineures et correctifs regroupés, une pull request par version majeure ;
  * GitHub Actions chaque mois, regroupées ;
  * failles de sécurité : alerte et correction immédiates, une fois les *Dependabot alerts* et *security updates* activées (`03-mise-en-place.md` §1).
* **GitHub Issues** suit les anomalies et les évolutions, avec un jalon par lot (0.1 à 1.0).
* Les décisions d'architecture sont notées dans `docs/adr/` (une fiche par décision).

## 10. Coûts et limites

| Service | Offre | Limite pertinente | Usage estimé |
|---|---|---|---|
| GitHub | Gratuit, dépôt public | Minutes d'Actions illimitées | — |
| Firebase Spark | Gratuit, sans carte | 50 000 lectures et 20 000 écritures par jour, 1 Go | Moins de 1 % |
| Cloudflare Workers | Gratuit | 100 000 requêtes par jour, tâches planifiées incluses | Quelques dizaines |
| Enable Banking | Restreint, gratuit | Vos propres comptes uniquement | 1 compte |

Ce que l'offre Spark n'inclut pas : les Cloud Functions et l'export géré de Firestore. C'est la raison du worker Cloudflare et de la sauvegarde par script.

## 11. Risques

| Risque | Parade |
|---|---|
| Enable Banking change ses conditions ou ne gère plus notre banque | La synchronisation est isolée dans le worker ; on peut changer de fournisseur, ou importer un fichier en secours. |
| Changement de l'offre gratuite Firebase | Export complet disponible ; le module `core` est indépendant de la base. |
| Erreur de calcul | Module pur, couverture totale, cas de référence chiffrés, calcul figé à la clôture du mois. |
| Fuite de données | Règles d'accès testées, aucun secret dans le client, consentement bancaire en lecture seule. |

## 12. Lots de livraison

| Version | Contenu |
|---|---|
| 0.1 Socle | Monorepo, CI, prévisualisation, recette et production, connexion, appli vide installable, release-please, sauvegarde |
| 0.2 Budget | `core` (calcul complet et tests), charges datées, catégories, revenus et TR, virements, détail du calcul, import de l'Excel |
| 0.3 Maison | Paiements maison, mensualités automatiques, reconnaissance de dette |
| 0.4 Suivi bancaire | Worker, connexion à la banque, classement par règles, « À classer », bilan, clôture mensuelle |
| 1.0 | Finitions de la version ordinateur, export, « Quoi de neuf », accessibilité, abandon de l'Excel |
