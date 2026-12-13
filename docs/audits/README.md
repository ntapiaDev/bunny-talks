# Audits et contre-audits

Les décisions et limites en vigueur figurent dans les ADR, les contrats et le registre. [Architecture](../architecture/architecture-overview.md) · [Registre](../development/technical-watchpoints.md) · [Jalons clos](../development/milestone-history.md)

## Revues archivées

Les fichiers suivants se consultent à leur emplacement historique dans la révision publiée de clôture J2 `3acc74d9a64dd2b856e5f211a024f12a7fe14ec2`.

- `docs/audits/e2ee-transition-audit.md` et `docs/audits/mobile-structural-audit.md`. Les décisions actives sont reprises dans les ADR 003 et 005. Le découplage du lot 5 a été accepté sur `3d0a1d1`. [ADR-003](../architecture/decisions/003-open-e2ee-evaluation.md) · [ADR-005](../architecture/decisions/005-monorepo-organization.md)
- `docs/audits/2026-12-04/contre-audit-fondations.md` et `audit-claude.md`. Le contre-audit rapproche 19 constats. Le SHA attribué à l’audit d’origine est `8072ef14827cfcfcebabb61d2cd3efa737403c99`. L’identité de la copie de travail examinée avec ce SHA n’a pas été établie. [Contrats J1](../development/j1-foundations.md)
- `docs/audits/2026-12-09/consolidation-j1-e.md`. Les preuves indispensables d’Argon2id sont dans le rapport natif et ses empreintes. [Preuves Argon2id](../development/native-argon2-qualification.md)

## Archive privée de J2 bis

Le rapport de conception et de mise en œuvre du 11 décembre se trouve dans `~/.local/share/bunny-talks/archives/j2-bis/`. Il conserve notamment le rapprochement des 19 constats et le résultat défavorable du complément B/C. Les références `13c9943` et `51e3de9` sont hors de l’ascendance d’E4. Le manifeste `SHA256SUMS` couvre les trois pièces ci-dessous et l’original Claude. Les quatre empreintes et le manifeste identique ont été vérifiés dans la copie indépendante `Documents/BunnyTalks-Backups/j2-bis/` hors WSL. [Décisions B/C](../development/milestone-history.md#complément-transversal-bc)

| Pièce                                     | Provenance                                                                                                                                                                                      | SHA-256                                                            |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `consolidation-socle-v1.md`               | Fichier intégral `docs/audits/2026-12-11/consolidation-socle-v1.md` de `13c99430e35600e24f8609791c68e81b4b27b7b7`                                                                               | `ab05ae4234a797d340b59867f01b509982eb67327933ffd79fc913ee785e7e20` |
| `j3-bis-originel.md`                      | Section J3 bis de `docs/product/roadmap.md` sur `51e3de9f8eb41aa9b4d4ddfc5270358acf9040a3`, jusqu’au titre J4 exclu                                                                             | `e27c0636bca7370bcc744a4f0b4e620c2601bb92600d2e98ab959aaa6ec00487` |
| `j1e-48186379406-depuis-40bed7e.patch.gz` | Diff des seuls chemins du manifeste J1-E depuis une base de l’historique conservé. [Restauration vérifiée](../development/native-argon2-qualification.md#qualification-ios-approfondie-réussie) | `af6924de07e86a4ddf9647f2d9de309e3185a0079a99dcdfc1c484c5dcc98c89` |

## Empreintes du rapport Claude

L’original fourni par le développeur a été relu à la clôture. Les octets archivés en privé sous `Audit Bunny Talks — branche feature crypto.md` et ceux de la copie indépendante hors WSL ont le SHA-256 `210bbf2b10083bdae84662c20a83767960677fa0d9eaa9f595eab1897847c718`. La copie versionnée a pour SHA-256 `899deff368d32e5c10758faa3b949508428737967d0cde0e1aa83090f9bdef60`. La revue a relevé des différences de formatage et d’attribution sans différence de fond identifiée.

La copie versionnée et le contre-audit ont été relus depuis le parent direct d’E4, `3acc74d`. Le SHA-256 du contre-audit est `4c87135985d6d927e9b20cc590915aa28663b134527e47a753e30dbe6e4182dc`.
