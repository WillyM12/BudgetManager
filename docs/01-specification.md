# BudgetManager : spécification fonctionnelle

Version 1.0, 21/12/2026. Architecture : `02-architecture.md`.

Les noms (« Membre A », « Membre B ») et tous les montants de ce document sont **fictifs**. Les données réelles du foyer sont conservées hors de ce dépôt public.

## 1. Objet

BudgetManager remplace un classeur Excel de budget de couple : budget mensuel et historique des paiements de la maison.

Il sert à un couple marié, en séparation de biens, propriétaire d'une maison à 50/50, à :

1. calculer chaque mois le virement de chacun vers le compte joint, pour que **le reste à vivre soit identique** ;
2. suivre en temps réel les dépenses du compte joint par rapport au budget, et produire un bilan mensuel ;
3. tenir l'historique des paiements de la maison (apport, mensualités, travaux) et le **solde de la reconnaissance de dette** entre conjoints.

## 2. Utilisateurs et accès

* Deux utilisateurs (Membre A et Membre B), aux droits identiques. Un seul foyer.
* L'application est disponible sur téléphone (Android et iOS) et sur ordinateur (navigateur), avec les mêmes données synchronisées en temps réel.
* Chacun se connecte avec son propre compte. Les données ne sont accessibles qu'aux deux membres du foyer.
* Les règles ne nomment personne : elles parlent du « conjoint au plus haut revenu », recalculé chaque mois. Les prénoms ne servent qu'à l'affichage.

## 3. Glossaire

| Terme | Définition |
|---|---|
| Mois budgétaire M | Mois financé. Le salaire versé en M−1 finance le budget de M. |
| Salaire versé | Montant réellement versé sur le compte, après retenues : impôt à la source, part salariale des tickets restaurant, mutuelle. |
| Base de l'impôt prélevé | Base du prélèvement à la source, sur la fiche de paie (ligne « Impôt sur le revenu prélevé à la source », colonne Base). En général égale au net imposable ; plus élevée pendant un congé indemnisé (maternité, paternité, maladie), les indemnités journalières étant imposées. Sert à la compensation d'impôt. |
| Tickets restaurant (TR) | Titres reçus dans le mois : nombre × valeur faciale. Ils servent aux charges communes. |
| Revenu du mois | Salaire versé + valeur faciale des TR. |
| Charge commune | Dépense du foyer, payée depuis le compte joint ou directement par l'un des conjoints. Exemple : une mutuelle famille, qui couvre les deux conjoints, prélevée sur le salaire de l'un ; elle est répartie au prorata, et l'autre rembourse sa part via son virement. |
| Charge perso | Dépense propre à un conjoint. Elle n'entre pas dans le virement, mais compte dans l'égalité du reste à vivre. |
| Paiement direct | Charge commune payée hors compte joint par un conjoint (exemples : la mutuelle prélevée sur le salaire, les courses payées en TR). Elle réduit son virement. |
| Reste à vivre | Revenu du mois − charges perso − contribution aux charges communes. Il est égal pour les deux. |
| Reconnaissance de dette | Ce que l'un doit à l'autre au titre de la maison. Elle correspond à tout paiement maison au-delà de 50 %. |

## 4. Règles de calcul (cœur métier)

### 4.1 Données d'entrée d'un mois M

* Pour chaque conjoint *p* :
  * salaire versé `S_p`, base de l'impôt prélevé `I_p`, nombre de TR `n_p` ;
  * paramètres : valeur d'un TR `v_p`, part employeur `e_p` (affichage uniquement) et taux individualisé `τ_p`.
* Pour le foyer : taux du prélèvement à la source `τ_f`.
* Charges actives en M (voir 5.2) :
  * charges communes `C` (montant mensualisé), dont les paiements directs `D_p` de chaque conjoint ;
  * charges perso `P_p`.
* Mensualité de l'emprunt `E` et épargne commune `É`.

### 4.2 Formules

1. Revenu du mois : `Rev_p = S_p + n_p × v_p`.
2. Disponible : `Dispo_p = Rev_p + D_p`. On réintègre les paiements directs, car le salaire versé en est déjà amputé.
3. Prorata : `π_p = Rev_p / (Rev_A + Rev_B)`.
4. Total commun : `T = C + E + É`.
5. **Reste à vivre commun** : `RAV = (Dispo_A + Dispo_B − P_A − P_B − T) / 2`.
6. Contribution totale de *p* : `K_p = Dispo_p − P_p − RAV`. On a toujours `K_A + K_B = T`.
7. **Virement** de *p* vers le compte joint : `V_p = K_p − D_p − n_p × v_p`.

   Hypothèse : tous les TR sont dépensés pour le commun. Les TR non dépensés passent dans le budget du mois suivant (voir 5.4).
8. Décomposition affichée de `K_p`, qui sert aussi à la dette :
   * charges communes au prorata : `π_p × C` ;
   * épargne au prorata : `π_p × É` ;
   * **compensation d'impôt** :
     * le conjoint dont `τ_p > τ_f` verse `X = I_p × (τ_p − τ_f)` à l'autre ;
     * on l'inscrit `+X` pour l'un et `−X` pour l'autre ;
     * elle est **définitive et hors dette** ;
   * **part d'emprunt** : `L_p = K_p − π_p × C − π_p × É − comp_p`. C'est la variable d'ajustement.
9. **Dette du mois** :
   * le conjoint dont `L_p > E/2` acquiert une créance de `L_p − E/2` sur l'autre ;
   * le sens peut s'inverser si les revenus s'inversent.

### 4.3 Cas de test de référence (fictif)

Entrées :
* Membre A : S = 3 000, I = 2 800, τ = 6 %, P = 200, TR = 0.
* Membre B : S = 2 000, I = 2 200, τ = 3 %, P = 100, TR = 0.
* Foyer :
  * τ_f = 4,8 % ;
  * C = 1 500, dont une mutuelle de 40 payée directement par B ;
  * E = 1 400 ; É = 200.

| Grandeur | Membre A | Membre B |
|---|---|---|
| Disponible | 3 000,00 | 2 040,00 |
| Prorata | 60 % | 40 % |
| Charges au prorata | 900,00 | 600,00 |
| Épargne au prorata | 120,00 | 80,00 |
| Compensation d'impôt | +33,60 | −33,60 |
| Part d'emprunt | 926,40 (66,17 %) | 473,60 |
| Paiement direct | 0 | −40,00 |
| **Virement** | **1 980,00** | **1 080,00** |
| **Reste à vivre** | **820,00** | **820,00** |
| Dette du mois | B doit +226,40 à A | |

Le test unitaire vérifie ces valeurs au centime près, ainsi que les invariants suivants :
* `V_A + V_B + D_A + D_B + TR = T` ;
* les restes à vivre sont égaux ;
* `L_A + L_B = E`.

### 4.4 Cas limites à tester

* Revenus égaux : prorata 50/50, emprunt proche de 50/50 selon les charges perso.
* Revenus inversés : le sens de la compensation et de la dette s'inverse.
* `L_p` négatif ou supérieur à E : le mois est affiché en alerte « équilibre impossible par l'emprunt seul ». On n'applique pas de plafond silencieux.
* Mois sans saisie de salaire : on reprend les valeurs du mois précédent, affichées comme estimation.
* Charge qui commence ou se termine au milieu de la période : on prend le montant mensuel entier si la charge est active dans le mois. Un prorata au jour n'est pas prévu.
* **Taux individualisés sur les fiches de paie** : c'est un paramètre daté du foyer. Si chaque fiche de paie applique le taux individualisé de son titulaire au lieu du taux du foyer, chacun paie déjà son propre impôt. Il n'y a alors ni compensation ni alerte de taux.
* Taux individualisés tous deux au-dessus (ou tous deux en dessous) du taux du foyer : c'est incohérent, puisque le taux du foyer est une moyenne des deux. Le mois est affiché en alerte. Au-dessus, le plus grand écart verse la compensation ; en dessous, il n'y a pas de compensation.
* Revenus nuls pour les deux : prorata fixé à 50/50, avec une alerte.
* Montants arrondis au centime le plus proche, demi-centime vers le haut, uniquement à l'affichage et au figement du mois.

## 5. Fonctionnalités

### 5.1 Accueil (mois en cours, avec sélection de mois)

* Les virements de chacun, avec le détail des déductions (mutuelle, TR).
* Le reste à vivre, identique.
* L'avancement du budget du mois (dépensé / prévu) et le nombre d'opérations à classer.
* Les alertes : charges qui démarrent ou se terminent, saisies manquantes (salaires, TR), autorisation bancaire à renouveler.
  Les alertes de début ou de fin de charge peuvent être masquées, une à une ou toutes ensemble. Le masquage vaut pour les deux membres et pour ce mois seulement. Les alertes masquées peuvent être réaffichées.
* Un accès au détail du calcul : règles du foyer et tableau de décomposition (4.2, étape 8).

### 5.2 Charges

* Champs d'une charge :
  * libellé et montant ;
  * périodicité : mensuelle, annuelle lissée sur 12 mois, ou ponctuelle ;
  * rattachement : commun, Membre A ou Membre B ;
  * pour une charge commune, payeur : compte joint, ou paiement direct par A ou par B ;
  * catégorie ;
  * date de début et date de fin facultative ;
  * motif de reconnaissance bancaire facultatif, qui crée une règle (5.5).
* **Historique versionné** : modifier un montant crée une nouvelle version « à partir du mois X ». Les mois passés ne changent jamais.
* Changer la périodicité, la personne à qui revient la charge ou celle qui la paie vaut aussi « à partir du mois X ». La charge d'origine s'arrête au mois précédent et une nouvelle charge prend le relais. Si la charge commence au mois X ou plus tard, elle est simplement modifiée.
* **Catégories libres** : l'utilisateur peut créer, renommer, archiver ou réordonner les catégories. Catégories initiales proposées : Logement, Vie courante, Enfant, Banque & santé, Crédits.
* Reprise initiale des charges et des paramètres de l'Excel par un script exécuté en local. Il lit un fichier de reprise tenu hors du dépôt, qui transcrit l'Excel avec les décisions prises (ni le classeur ni ce fichier n'entrent dans le dépôt). Le script simule d'abord, puis écrit sur confirmation ; il est rejouable.
* Une charge dont le montant n'est pas encore connu n'est pas estimée : elle est créée quand le montant réel est connu.

### 5.3 Revenus (saisie mensuelle)

* Chaque mois et pour chaque conjoint : salaire versé, base de l'impôt prélevé et nombre de TR reçus. Le salaire versé en M−1 sert au budget de M.
* Les TR sont **facultatifs et indépendants du fournisseur** : un conjoint peut en avoir ou non, et en changer. Sans TR, les champs correspondants disparaissent.
* En fin de mois, chaque conjoint qui a des TR saisit le **solde de sa carte**. On en déduit les TR utilisés : `solde précédent + reçus − solde de fin`. Ils sont comptés comme dépense de courses payée directement, et le solde restant est reporté.
* Il n'y a pas de connexion directe aux émetteurs de TR : pas d'API officielle, et des accès non officiels fragiles.
* Paramètres par conjoint, datés : valeur faciale d'un TR, part employeur (pour contrôler la fiche de paie) et taux individualisé.
* Paramètre du foyer, daté : taux du prélèvement à la source.
* Affichage du badge « plus haut revenu ».

### 5.4 Suivi bancaire et bilan

* **Synchronisation automatique du compte joint**, via un agrégateur DSP2.
  * Plusieurs actualisations par jour, plus une à l'ouverture de l'appli, dans la limite fixée par la banque.
  * Les comptes perso ne sont **pas** connectés.
* Chaque opération est classée :
  * automatiquement, par règle (le libellé contient X → catégorie ou charge) ;
  * par suggestion ;
  * ou placée dans **« À classer »**.
* Classement manuel en un geste ; la création d'une règle est proposée, sans être cochée d'office. « Ignorer » sert aux mouvements internes.
* Rapprochement automatique des virements attendus de chacun et de l'échéance du prêt. Un virement est reconnu à un mot de son libellé, propre à chaque membre ; fait à partir du 20, il compte pour le budget du mois suivant. Seul le plus gros virement de chacun par mois compte d'office ; les autres sont à classer. Les prélèvements du prêt, reconnus à leurs libellés, donnent la mensualité du budget suivant, qui ne se saisit plus à la main.
* Filtres des opérations : recherche dans le libellé, statut, sens, catégorie ou charge, période.
* Le **bilan mensuel** compare, par catégorie, ce qui a été dépensé au budget prévu.
  * Les opérations d'une catégorie se déplient. Dans une catégorie qui a des charges, elles sont rangées par charge, chacune sous une jauge de son dépensé face à son prévu, puis « Autre » pour les opérations classées directement dans la catégorie (et les tickets restaurant d'un mois clôturé).
* **Fin de mois** : un bouton « Clôturer » sur le bilan, rappelé sur l'accueil ; un mois clôturé peut être rouvert.
  * le solde du compte joint est **historisé uniquement**, sans report ni redistribution automatique ; il est lu à la banque ;
  * les TR non dépensés sont reportés dans le budget du mois suivant ;
  * les courses payées en TR sont ajoutées au bilan à partir des soldes saisis (5.3), dans la catégorie choisie, avec leur part affichée.
* Rappel de **renouvellement de l'autorisation bancaire**, environ tous les 180 jours.

### 5.5 Règles de classement

* Une règle associe un motif (le libellé contient un texte, avec éventuellement un sens débit ou crédit) à une catégorie ou à une charge.
* Elles sont gérées dans un écran « Catégories & règles », qui indique combien d'opérations chaque règle a classées. Supprimer une règle ne déclasse rien : les opérations qu'elle classait gardent leur classement.

### 5.6 Maison et reconnaissance de dette

* Paiements maison de trois types : **apport**, **mensualité** et **travaux**. Chaque paiement porte une date, un libellé, et les montants payés par chacun.
* Les **mensualités sont générées automatiquement** chaque mois, avec la part de chacun issue du calcul 4.2. Une saisie manuelle sert de correction (mensualité différente, remboursement anticipé).
  Elles ne sont pas enregistrées : chaque mois, du premier mois paramétré au mois en cours, la mensualité est recalculée à partir du budget. Un mois sans salaire saisi ni estimable n'a pas de mensualité calculée. Il est signalé et peut être saisi à la main.
* Historique depuis l'achat : les paiements passés sont repris par le script d'import, avec la part de chacun.
* **Solde de la dette** = Σ (part payée − 50 % du paiement) sur tous les paiements. Le sens est affiché (« B doit à A » ou l'inverse), avec la décomposition par type de paiement.
* Rappel juridique affiché : en France, une reconnaissance de dette sur le logement familial peut être contestée, car elle peut relever de la contribution aux charges du mariage. L'application n'en tranche pas la validité.

### 5.7 Version ordinateur

* Mêmes fonctions, avec une mise en page adaptée : menu latéral, indicateurs en tête, tableaux complets (opérations, mensualités), filtres et reclassement en lot.
* Écrans : accueil, opérations, charges, revenus, maison & dette, catégories & règles.

### 5.8 Rappels

* Une cloche, dans l'en-tête de chaque écran, compte ce qui attend une action ; elle ouvre la liste des rappels, chacun menant à l'écran où agir. Sur l'appli installée, le même nombre s'affiche en pastille sur l'icône.
* Rappels, calculés pour le jour même à partir des seules données du foyer (`core/reminders.ts`) :
  * opérations du compte joint à classer ;
  * mois écoulé à clôturer, s'il a des opérations ;
  * salaire d'un membre à saisir pour le budget du mois ;
  * virement d'un membre absent ou incomplet, du 5 au jour de bascule (le 20) ;
  * catégories du mois au-delà du budget ;
  * autorisation bancaire expirée, ou qui expire dans les 7 jours.
* Chaque rappel peut être masqué, pour les deux membres, et réaffiché. Un rappel masqué revient si sa raison change : nouvelle opération à classer, catégorie de plus au-delà du budget, autre mois, nouvelle autorisation bancaire.
* Chaque membre peut recevoir les rappels en notifications sur son téléphone (Réglages → Notifications). Un rappel n'est notifié qu'une fois, après une synchronisation du compte joint ; un rappel masqué ne l'est pas. Les notifications ne contiennent aucun montant.

## 6. Modèle de données (logique)

| Entité | Attributs principaux |
|---|---|
| Foyer | id, membres[2], taux foyer (versions datées) |
| Membre | id, prénom, couleur, valeur TR, part employeur, taux individualisé (versions datées) |
| RevenuMensuel | mois, membre, salaire versé, base de l'impôt prélevé, nombre de TR |
| Catégorie | id, nom, ordre, archivée |
| Charge | id, libellé, rattachement (commun, A, B), payeur, catégorie, périodicité, versions[{depuis, jusqu'à, montant}], motif bancaire |
| ParamètresFoyer | mensualité emprunt, épargne commune (versions datées) |
| CompteBancaire | id, banque, IBAN masqué, date d'expiration du consentement |
| Opération | id banque, date, libellé, montant, statut (règle, suggestion, à classer, ignorée, rapprochée), catégorie ou charge |
| Règle | motif, sens, cible (catégorie ou charge), compteur |
| PaiementMaison | date, type (apport, mensualité, travaux), libellé, montant par membre, source (auto ou manuel) |
| ClôtureMensuelle | mois, solde du compte joint, TR reportés, résultat du calcul figé |

Les calculs d'un mois clôturé sont **figés**. Une modification ultérieure de paramètre ne réécrit pas le passé.

## 7. Exigences non fonctionnelles

* **Coût zéro** : pas d'abonnement ni de serveur à administrer. Seuls des services gratuits sont utilisés.
* **Hors ligne** : consultation et saisie sans réseau, puis synchronisation au retour du réseau.
* **Sécurité** :
  * l'accès est limité aux deux comptes du foyer, avec des règles d'accès côté base ;
  * les secrets bancaires ne sont jamais présents dans l'application cliente ;
  * HTTPS partout ;
  * export complet des données (JSON et Excel) pour ne jamais être captif.
* **Qualité** :
  * module de calcul pur, couvert par des tests unitaires (cas 4.3 et 4.4) ;
  * tests de bout en bout sur les parcours clés ;
  * intégration continue (lint, tests, build) à chaque push, et déploiement automatique depuis `main`.
* **Accessibilité** : contrastes conformes, cibles tactiles de 44 px minimum, navigation au clavier sur ordinateur.
* **Langue et format** : français, euros, format de nombres fr-FR.

## 8. Architecture retenue (résumé, détail dans `02-architecture.md`)

* **Application** : une seule base de code web installable (PWA), en React + TypeScript, utilisée sur téléphone et ordinateur.
* **Données** : Firebase (Authentication et Firestore), offre gratuite, avec synchronisation temps réel et cache hors ligne.
* **Banque** :
  * Enable Banking en mode gratuit « restreint », pour un usage personnel ;
  * une fonction Cloudflare Workers gratuite, déclenchée plusieurs fois par jour, garde la clé et écrit les opérations dans Firestore.
* **Hébergement** : Firebase Hosting ou Cloudflare Pages.
* **Prérequis** : vérifier que la banque du compte joint est active chez Enable Banking avant tout développement de la synchronisation.

## 9. Points ouverts

Les points ouverts propres au foyer (montants, échéances, choix d'arrondi) sont suivis hors de ce dépôt public.
