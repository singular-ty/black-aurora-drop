# Deploying black-aurora-drop

- Vercel project: `black-aurora-drop` (team **ghostlight tools**, `prj_6xnEP4eZmPNmbGjwlP0IEfZhWbzR`).
  Production: https://black-aurora-drop.vercel.app (Standard Protection: previews and per-deployment URLs
  require Vercel login; only the production alias is public).
- Storage: private Blob store `black-aurora-drop-private` (`store_251ZBgHePLntDLAi`, iad1), connected to the
  project (injects `BLOB_READ_WRITE_TOKEN`).
- Env (names only): `DROP_ADMIN_TOKEN`, `DROP_UPLOAD_TOKEN`, `DROP_CODE_PEPPER` (sensitive, production+preview),
  `DROP_PUBLIC_ORIGIN` (plain, production).
- Firewall: rate-limit rule on `/api/redeem` (5/min per IP, deny 10 min). Hobby allows one rate-limit rule.

The Vercel GitHub app does not have access to this repository yet, so deployments are created through the
Vercel API from this repo's files (each production deploy records `sourceCommit` in its meta). To switch to
push-to-deploy, grant the Vercel GitHub app access to `singular-ty/black-aurora-drop` and link the project.

Custom domain (ghostlight.tools) is pending the Porkbun account recovery; DNS was not touched.
