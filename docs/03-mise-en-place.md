# Mise en place des environnements

Ces étapes se font une seule fois, dans les consoles GitHub, Firebase et Google Cloud. Elles demandent tes comptes personnels, c'est pourquoi elles ne sont pas automatisées. Compte environ 45 minutes.

Tant qu'elles ne sont pas faites, la CI reste au vert : la prévisualisation et la recette sont simplement ignorées.

Le dépôt est **public** : tout fonctionne avec un compte GitHub gratuit. Aucune donnée personnelle ne doit y entrer (voir le README).

## 1. GitHub : réglages du dépôt

Dans **Settings** de `WillyM12/BudgetManager` :

1. **Actions → General → Workflow permissions** : cocher « Allow GitHub Actions to create and approve pull requests ». C'est nécessaire à release-please.
2. **Rules → Rulesets → New branch ruleset**, nommé `main` :
   * Enforcement status : *Active* ;
   * Target branches : *Default branch* ;
   * cocher *Restrict deletions* et *Block force pushes* ;
   * cocher *Require a pull request before merging*, avec 0 approbation requise (tu es seul à fusionner) ;
   * cocher *Require status checks to pass*, puis ajouter : `Qualité et tests unitaires`, `Règles d'accès Firestore` et `Tests de bout en bout`. Ils apparaissent dans la liste après un premier passage de la CI.
3. **Jeton pour release-please.** Une pull request créée par le jeton automatique de GitHub ne déclenche pas la CI. La pull request de version resterait donc bloquée par la règle ci-dessus.
   * Créer un jeton dans **Profil → Settings → Developer settings → Fine-grained tokens** :
     * accès limité au dépôt `BudgetManager` ;
     * permissions : *Contents* et *Pull requests* en lecture et écriture ;
     * expiration : 1 an.
   * L'enregistrer dans **Settings → Secrets and variables → Actions → New repository secret**, sous le nom `RELEASE_PLEASE_TOKEN`.
4. **Actions → General → Fork pull request workflows** : laisser *Require approval for first-time contributors*. Le dépôt est public : la CI d'un inconnu ne démarre qu'avec ton accord, et n'a jamais accès aux secrets.
5. **Code security → Dependabot** : activer les deux réglages suivants. Le fichier `.github/dependabot.yml` ne gère que les mises à jour de versions hebdomadaires.
   * *Dependabot alerts* : GitHub prévient quand une dépendance a une faille connue ;
   * *Dependabot security updates* : GitHub ouvre aussitôt la pull request de correction, sans attendre le lundi.

## 2. Firebase : deux projets

À faire deux fois, une pour la recette et une pour la production, sur https://console.firebase.google.com avec ton compte Google perso.

| | Recette | Production |
|---|---|---|
| Nom du projet | `budgetmanager-dev` | `budgetmanager-prod` |

Firebase ajoute souvent un suffixe à l'identifiant (par exemple `budgetmanager-dev-a86fc`) : c'est l'identifiant complet qui sert ensuite. Les exemples ci-dessous le notent `<projet-recette>` et `<projet-prod>`.

1. **Créer le projet.** Désactiver Google Analytics. L'offre reste **Spark (gratuite)** : ne jamais passer à Blaze.
2. **Authentication → Commencer → Google** : activer, puis choisir l'e-mail d'assistance.
3. **Firestore Database → Créer une base de données** :
   * édition *Standard* ;
   * emplacement `eur3 (Europe)`, **définitif** ;
   * mode *production*, c'est-à-dire tout refusé jusqu'au déploiement de nos règles.
4. **Paramètres du projet → Général → Vos applications → Web (`</>`)** :
   * nom `BudgetManager`, sans Firebase Hosting à cette étape ;
   * noter `apiKey`, `authDomain`, `projectId` et `appId`. Ces valeurs ne sont pas secrètes.
5. **Hosting → Commencer** : passer les étapes d'installation, la CI s'en charge.
6. **Connexion depuis le domaine de l'appli.** Safari, et Chrome sur mobile, cloisonnent le stockage par site : si la fenêtre de connexion Google s'ouvre sur `<projet>.firebaseapp.com`, elle ne retrouve pas son état (« missing initial state »). On la sert donc depuis `<projet>.web.app`, où Firebase Hosting fournit `/__/auth/handler` :
   * console Google Cloud du projet, **API et services → Identifiants**, client OAuth « Web client (auto created by Google Service) » ;
   * dans *URI de redirection autorisés*, ajouter `https://<projet>.web.app/__/auth/handler`.
7. **Recette uniquement, après la première prévisualisation** (§7) : **Authentication → Paramètres → Domaines autorisés → Ajouter un domaine**, avec le domaine de l'adresse de prévisualisation (`<projet-recette>--preview-xxxx.web.app`). Sans cela, la connexion Google y est refusée. Toutes les pull requests partagent cette adresse ; elle ne change que si aucune prévisualisation n'a été publiée pendant 30 jours.

## 3. Google Cloud : compte de service pour la CI

Pour chacun des deux projets, sur https://console.cloud.google.com, en sélectionnant le projet en haut de la page :

1. **IAM et administration → Comptes de service → Créer un compte de service**, nommé `github-deploy`.
2. Lui donner les rôles suivants :
   * *Administrateur Firebase Hosting* ;
   * *Administrateur des règles Firebase* ;
   * *Administrateur des index Cloud Datastore* ;
   * *Utilisateur de Cloud Datastore*, pour la sauvegarde ;
   * *Consommateur Service Usage*.
3. Cliquer sur l'adresse e-mail du compte pour ouvrir sa page, puis onglet **Clés → Ajouter une clé → Créer une clé → JSON**. Le fichier téléchargé est un secret : on le colle à l'étape 5, puis on le supprime du disque.

Si un déploiement échoue faute de droits, le message d'erreur nomme la permission manquante. Ajoute le rôle correspondant au compte de service.

## 4. Clé de chiffrement des sauvegardes

Sur ton ordinateur :

```sh
sudo apt install age
age-keygen -o budgetmanager-sauvegarde.key
```

* La ligne `# public key: age1…` donne la **clé publique**, à mettre dans GitHub (étape 5).
* Le fichier `budgetmanager-sauvegarde.key` est la **clé privée**. Range-le dans ton gestionnaire de mots de passe, puis supprime le fichier. Sans elle, les sauvegardes sont illisibles, y compris pour toi.

## 5. GitHub : environnements

Dans **Settings → Environments**, créer `recette` et `production`.

Pour **chacun**, avec les valeurs de son projet Firebase :

| Type | Nom | Valeur |
|---|---|---|
| Variable | `FIREBASE_PROJECT_ID` | identifiant du projet |
| Variable | `FIREBASE_API_KEY` | `apiKey` |
| Variable | `FIREBASE_AUTH_DOMAIN` | `<projet>.web.app` (et non `authDomain`, voir §2, étape 6) |
| Variable | `FIREBASE_APP_ID` | `appId` |
| Secret | `FIREBASE_SERVICE_ACCOUNT` | contenu complet du fichier JSON de l'étape 3 |

Pour **production** uniquement :

* variable `BACKUP_AGE_RECIPIENT`, la clé publique `age1…` ;
* *Deployment branches and tags* : *Selected branches and tags*, avec la règle `main`.

## 6. Synchronisation bancaire (facultatif)

Sans ces réglages, l'environnement se déploie sans synchronisation : l'appli l'indique dans les réglages. Il faut une application Enable Banking par environnement : *Sandbox* pour la recette, *Production* pour la production.

1. **Enable Banking** ([Control Panel](https://enablebanking.com/cp/applications)) : créer l'application.
   * *Redirect URL* : `https://bank-sync-dev.<sous-domaine>.workers.dev/callback` (recette) ou `https://bank-sync.<sous-domaine>.workers.dev/callback` (production).
   * Production : politique de confidentialité `https://<projet>.web.app/confidentialite.html` et conditions `https://<projet>.web.app/conditions.html`.
   * Clé : *Generate in the browser*. Le fichier `<app_id>.pem` téléchargé est la **clé privée** : ne jamais le mettre dans un dépôt.
   * Production : *Activate by linking accounts*, puis autoriser le compte joint.
2. **Cloudflare** : un compte gratuit. Noter l'*Account ID* et le sous-domaine `….workers.dev` (*Workers & Pages*). Créer un jeton d'API avec le modèle *Edit Cloudflare Workers*.
3. **Google Cloud**, dans chaque projet Firebase : *IAM → Comptes de service → Créer* `bank-sync`, rôle **Cloud Datastore User**, puis *Clés → Ajouter une clé → JSON*. Supprimer le fichier une fois copié dans GitHub.
4. **GitHub** :
   * au niveau du dépôt : secret `CLOUDFLARE_API_TOKEN`, variable `CLOUDFLARE_ACCOUNT_ID` ;
   * dans chaque environnement :

| Type | Nom | Valeur |
|---|---|---|
| Variable | `EB_APP_ID` | identifiant de l'application Enable Banking |
| Secret | `EB_ASPSP_NAME` | nom exact de la banque, tel qu'Enable Banking l'affiche (une variable suffit pour la banque fictive de la recette) |
| Variable | `EB_ASPSP_COUNTRY` | pays de la banque (ex. `FR`) |
| Secret | `EB_ACCOUNT_IBAN` | IBAN du compte joint ; obligatoire en production. Sans lui (recette), le premier compte autorisé est synchronisé |
| Variable | `BANK_SYNC_URL` | `https://bank-sync[-dev].<sous-domaine>.workers.dev` |
| Secret | `EB_PRIVATE_KEY` | contenu complet du fichier `.pem` |
| Secret | `BANK_SYNC_SERVICE_ACCOUNT` | contenu du fichier JSON de l'étape 3 |

   Les variables s'affichent en clair dans les journaux des Actions, publics pour un dépôt public : tout ce qui est personnel (banque, IBAN) va dans un secret.
5. Redéployer l'environnement (voir « Redéployer une version »), puis, dans l'appli : **Réglages → Compte joint → Relier le compte joint**.
6. **Notifications** (facultatif, gratuit) : le service de synchronisation envoie les rappels aux téléphones abonnés, par Web Push, sans service tiers.
   * Générer une paire de clés **par environnement** : `pnpm --filter @budget/scripts vapid-keys`. Rien n'est écrit sur le disque.
   * Dans l'environnement GitHub : variable `VAPID_PUBLIC_KEY` (la clé publique, qui n'a rien de secret) et secret `VAPID_PRIVATE_KEY`.
   * Redéployer, puis, sur chaque téléphone : **Réglages → Notifications → Activer sur ce téléphone**. Sur iPhone (iOS 16.4 ou plus récent), l'appli doit d'abord être installée sur l'écran d'accueil.
   * Changer de clés désabonne tous les téléphones : chacun réactive alors les notifications.

## 7. Vérification

1. Relancer la CI d'une pull request ouverte (**Re-run all jobs**). La prévisualisation publie une adresse dans la pull request.
2. Autoriser son domaine dans Firebase (§2, étape 7), puis s'y connecter avec Google. L'écran « Bonjour … » doit s'afficher.
3. Après la fusion sur `main` : la recette est disponible sur `https://<projet-recette>.web.app`.
4. Release-please ouvre une pull request « chore(main): release 0.1.0 ». La fusionner déploie la **production**, sur `https://<projet-prod>.web.app`, après une sauvegarde.
5. Sur chaque téléphone, ouvrir l'adresse de production, puis l'installer :
   * Android (Chrome) : menu, puis *Installer l'application* ;
   * iPhone (Safari) : bouton Partager, puis *Sur l'écran d'accueil*.

## Redéployer une version

Après un changement de variable d'environnement, ou pour revenir à une version précédente : onglet **Actions → Redéploiement → Run workflow**, depuis `main`.

* *Environnement* : production ou recette.
* *Version* : une version publiée (`vX.Y.Z`) ; vide, la dernière.

Le déploiement est le même qu'à une publication : sauvegarde (en production), migrations, règles et appli, test de fumée. Revenir à une version plus ancienne que les données échoue aux migrations, sans rien modifier : restaurer alors la sauvegarde.

## Données de démonstration (recette)

Pour essayer l'appli en recette sans vraies données :

1. Connecte-toi une fois à la recette et crée ton foyer, seul.
2. Lance le script avec l'identifiant (uid) de ton compte, visible dans la console Firebase, rubrique Authentication :

   ```sh
   FIREBASE_PROJECT_ID=<projet-recette> pnpm --filter @budget/scripts demo --membre <uid> --confirm <projet-recette>
   ```

Un conjoint fictif rejoint le foyer. Le script ajoute aussi six mois de paramètres, de charges et de salaires, ainsi que des paiements maison (apport, mensualités, travaux). Tout est fictif. Il peut être rejoué : les données de démonstration sont remplacées et le reste du foyer est conservé. Il refuse de tourner sur la production, ou sur un foyer qui a déjà un vrai conjoint.

## Reprise initiale des données

À faire une seule fois, après la première mise en production, quand les deux conjoints ont rejoint le foyer dans l'appli.

1. Préparer le fichier de reprise **hors de ce dépôt**, au format de `scripts/reprise.exemple.json` : paramètres du foyer et de chaque conjoint (désigné par son prénom tel qu'affiché dans l'appli), catégories, charges. Les montants s'écrivent comme dans l'appli (« 1 440 », « 4,8 % ») ; une charge annuelle porte son montant annuel.
2. S'identifier auprès de Google Cloud avec son propre compte, sans clé de compte de service :

   ```sh
   gcloud auth application-default login
   ```

3. Simuler : le script vérifie le fichier, retrouve le foyer et affiche les totaux du premier mois, sans rien écrire. Les comparer à l'Excel.

   ```sh
   FIREBASE_PROJECT_ID=<projet-prod> pnpm --filter @budget/scripts reprise --fichier <chemin>/reprise.json
   ```

4. Écrire, en ajoutant `--apply --confirm <projet-prod>`. La reprise est rejouable : relancée après une correction du fichier, elle remplace ses propres documents sans créer de doublon.

Pour s'entraîner, la même commande fonctionne sur l'émulateur (`FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`) ou en recette.

## Restaurer une sauvegarde

1. Télécharger l'artefact depuis l'onglet **Actions** (workflow *Sauvegarde*, ou *Livraison* pour la sauvegarde prise avant une mise en production).
2. Déchiffrer :

   ```sh
   age --decrypt -i budgetmanager-sauvegarde.key fichier.json.age > sauvegarde.json
   ```

3. Toujours restaurer **d'abord en recette** pour vérifier :

   ```sh
   FIREBASE_PROJECT_ID=<projet-recette> GOOGLE_APPLICATION_CREDENTIALS=cle-recette.json \
     pnpm --filter @budget/scripts restore --file sauvegarde.json --confirm <projet-recette>
   ```
