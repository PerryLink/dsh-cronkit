<div align="center">

# dsh-cronkit

**Déclencheurs d'événements locaux pour DeepSeek Harness : Cron POSIX, `fs.watch` anti-rebond et Webhook HMAC-SHA256 sur `127.0.0.1` avec disjoncteur budgétaire obligatoire**

Version actuelle `v0.2.1` · `DSH >=0.3.0-rc.4 <0.5.0-0` · `Node ^24.22.3 || >=26.13.1` · `Zero Runtime Deps` · `Apache-2.0`

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · **Français** · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

<!-- automd:compat -->
> Compatibilité : DSH `>=0.4.0-rc.1 <0.5.0-0` (compatible avec le mode PTC par défaut de `0.4.1-alpha.1`) · Node `^24.22.3 || >=26.13.1` · `Apache-2.0` · Zéro dépendance d'exécution
<!-- /automd:compat -->

## Problème et positionnement

Relier un agent à des tâches Cron, des surveillances de fichiers ou des webhooks sans garde-fous expose à des boucles de consommation de jetons incontrôlées ou à l'exposition accidentelle d'un port local. `dsh-cronkit` (`perrylink-cron-triggers`) impose à chaque déclencheur des plafonds horaires, de jetons par exécution, de coût quotidien et un verrou anti-réentrance, tout en démarrant en lecture seule et lié uniquement à `127.0.0.1`.

- **Trois sources locales** : Cron POSIX (sémantique OR `dom`/`dow`, `dow=7` dimanche, `minuteKey` local), `fs.watch` anti-rebond (alerte explicite si le chemin manque) et Webhook HMAC-SHA256 sur `127.0.0.1` (contrôle strict `routePath` 404, plafond 1 Mio renvoyant 413).
- **Disjoncteur budgétaire et verrou anti-réentrance** : Impose `maxRunsPerHour`, `maxTokensPerRun` et `maxDailyCostUsd` ; tout dépassement met le déclencheur en pause et l'inscrit dans un historique borné (500 entrées), avec persistance JSON atomique optionnelle via `stateFilePath`.
- **Anti-rejeu et import de Routines (`0.2.0`)** : Les requêtes horodatées vérifient strictement `${timestamp}.${payload}` sans repli sur le `payload` brut ; inclut `importExternalRoutines` et `buildWebhookVerificationTemplate`.

## Architecture et flux de données

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/dsh-cronkit-flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/dsh-cronkit-flow-light.svg">
  <img alt="Architecture des déclencheurs locaux et du disjoncteur budgétaire de dsh-cronkit" src="docs/assets/dsh-cronkit-flow-light.svg" width="100%">
</picture>

1. **Entrée d'événements** : Cron, `fs.watch` anti-rebond et Webhook HMAC-SHA256 sur `127.0.0.1` vérifient signature, route et taille de corps.
2. **Disjoncteur et verrou** : Avant l'exécution, contrôle fréquence horaire, jetons, coût quotidien et verrou anti-réentrance ; un dépassement suspend immédiatement le déclencheur.
3. **Lecture seule et persistance** : Par défaut `readOnly: true` n'expose que 2 outils de lecture ; les mutations exigent le mode écriture et `ctx.approval` Fail-Closed.

## Démarrage rapide en 3 minutes

### 1. Installer le plugin

```bash
dsh plugin --profile <name> add dsh-cronkit
```

### 2. Configuration minimale (`cordis.patch.yml`)

```yaml
- insert:
    - id: perrylink-cron-triggers
      name: 'dsh-cronkit'
      config:
        enabled: true
        readOnly: true
        webhookBindHost: 127.0.0.1
        defaultMaxRunsPerHour: 12
        defaultMaxTokensPerRun: 16000
        defaultMaxDailyCostUsd: 2.0
```

### 3. Vérifier en session

Appelez `trigger_list` pour voir les déclencheurs et quotas actifs, et `trigger_history` pour inspecter l'audit récent (les deux outils en lecture seule sont marqués `isConcurrencySafe`).

## Outils disponibles

| Outil | Visibilité par défaut (`readOnly: true`) | Rôle |
| :--- | :--- | :--- |
| `trigger_list` | Visible par défaut | Liste les déclencheurs enregistrés et l'état de leurs quotas |
| `trigger_history` | Visible par défaut | Affiche l'historique d'exécution et d'audit (plafond 500) |
| `trigger_create` | Masqué (écriture + approbation) | Crée un déclencheur Cron, `fs.watch` ou Webhook local |
| `trigger_toggle` | Masqué (écriture + approbation) | Active ou met en pause un déclencheur |
| `trigger_run_now` | Masqué (écriture + approbation) | Lance manuellement un déclencheur dans les limites autorisées |

## Configuration

Guide complet dans [docs/configuration.md](docs/configuration.md) :

| Clé | Défaut | Description |
| :--- | :--- | :--- |
| `enabled` | `true` | Active l'ordonnanceur `dsh-cronkit` |
| `readOnly` | `true` | Interrupteur lecture seule (masque l'écriture et bloque `tools/pre-execute`) |
| `webhookBindHost` | `127.0.0.1` | Hôte d'écoute local du Webhook (boucle locale par défaut) |
| `stateFilePath` | `""` | Chemin optionnel pour la persistance JSON atomique des configurations et états |
| `defaultMaxRunsPerHour` | `12` | Plafond horaire par défaut des nouveaux déclencheurs |
| `defaultMaxTokensPerRun` | `16000` | Plafond de jetons par exécution par défaut |
| `defaultMaxDailyCostUsd` | `2.0` | Plafond de coût quotidien par défaut (USD) |

## Sécurité et validation locale

- **Lecture seule à 3 couches et boucle locale** : Webhook strictement lié à `127.0.0.1` avec HMAC-SHA256 obligatoire ; les écritures sont masquées et bloquées sur `tools/pre-execute`, exigeant `ctx.approval` Fail-Closed une fois activées.
- **Vérification locale et écosystème** : Lancez `pnpm run check` pour typecheck, build, tests, portes G1–G8 et synchronisation des 11 README. Famille de plugins dans [docs/family.md](docs/family.md). Licence [Apache-2.0](LICENSE).
