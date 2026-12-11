# Audits et contre-audits

Les décisions et limites en vigueur figurent dans les ADR, les contrats et le registre. [Architecture](../architecture/architecture-overview.md) · [Registre](../development/technical-watchpoints.md) · [Jalons clos](../development/milestone-history.md)

## Revues archivées

Les fichiers suivants se consultent à leur emplacement historique dans la révision publiée de clôture J2 `3acc74d9a64dd2b856e5f211a024f12a7fe14ec2`.

- `docs/audits/e2ee-transition-audit.md` et `docs/audits/mobile-structural-audit.md`. Les décisions actives sont reprises dans les ADR 003 et 005. Le découplage du lot 5 a été accepté sur `3d0a1d1`. [ADR-003](../architecture/decisions/003-open-e2ee-evaluation.md) · [ADR-005](../architecture/decisions/005-monorepo-organization.md)
- `docs/audits/2026-12-04/contre-audit-fondations.md` et `audit-claude.md`. Le contre-audit rapproche 19 constats. Le SHA attribué à l’audit d’origine est `8072ef14827cfcfcebabb61d2cd3efa737403c99`. L’identité de la copie de travail examinée avec ce SHA n’a pas été établie. [Contrats J1](../development/j1-foundations.md)
- `docs/audits/2026-12-09/consolidation-j1-e.md`. Les preuves indispensables d’Argon2id sont dans le rapport natif et ses empreintes. [Preuves Argon2id](../development/native-argon2-qualification.md)

`docs/audits/2026-12-11/consolidation-socle-v1.md` se consulte à la référence revue `13c99430e35600e24f8609791c68e81b4b27b7b7`. Les décisions successives et le statut du complément B/C figurent dans l’historique court. [Complément B/C](../development/milestone-history.md#complément-transversal-bc)

## Empreintes du rapport Claude

L’original conservé par le développeur et vérifié par ChatGPT a pour SHA-256 `210bbf2b10083bdae84662c20a83767960677fa0d9eaa9f595eab1897847c718`. La copie versionnée a pour SHA-256 `899deff368d32e5c10758faa3b949508428737967d0cde0e1aa83090f9bdef60`. La revue a relevé des différences de formatage et d’attribution sans différence de fond identifiée.
