# Changelog

## [0.2.1](https://github.com/WillyM12/BudgetManager/compare/v0.2.0...v0.2.1) (2026-12-21)


### Corrections

* **scripts:** arguments transmis par pnpm, qui bloquaient la sauvegarde ([529b67e](https://github.com/WillyM12/BudgetManager/commit/529b67e4d1e07b83b2971e3bdbc2a8e2eec7aeb8))
* **scripts:** arguments transmis par pnpm, qui bloquaient la sauvegarde ([1a18f39](https://github.com/WillyM12/BudgetManager/commit/1a18f39621d3705324aa315b666674c9cda00759))

## 0.2.0 (2026-12-21)

Première version publiée : le budget du couple, de la création du foyer jusqu'aux virements du mois.

### Nouveautés

* **Application installable** sur téléphone (Android, iPhone) et sur ordinateur, avec connexion par Google. Elle reste utilisable sans réseau et se synchronise au retour de la connexion.
* **Foyer à deux** : l'un crée le foyer, puis invite l'autre par un lien valable 7 jours.
* **Budget du mois** : le virement de chacun vers le compte joint, le reste à vivre (identique pour les deux) et les points à surveiller : salaire non saisi, charge qui commence ou se termine.
* **Détail du calcul** : les règles du foyer et chaque étape, du revenu au virement, avec la dette du mois sur l'emprunt.
* **Charges** communes ou personnelles, mensuelles, annuelles (lissées sur 12 mois) ou ponctuelles, classées par catégorie. Une charge commune peut être payée directement par l'un de vous. Un changement de montant s'applique à partir d'un mois choisi : les mois passés ne changent pas.
* **Revenus** : salaire versé et net imposable de chacun, chaque mois. Les tickets resto sont facultatifs.
* **Réglages** : taux, emprunt et épargne du foyer, taux de chacun et tickets resto, datés à partir d'un mois ; catégories (renommer, réordonner, archiver) ; prénom affiché.

### Coulisses

* Sauvegarde chiffrée de la base chaque semaine et avant chaque mise en production.
* Migrations automatiques des données à chaque mise à jour.
* Reprise initiale des charges et des paramètres depuis l'ancien tableur.
