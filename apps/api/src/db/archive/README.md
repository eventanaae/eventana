# db/archive — retired one-shot data fixes

These scripts once ran at boot, each guarded by an `app_kv` "already ran" marker.
Every marker is present in production, so they had become no-ops and were taken
out of the boot path in `src/index.ts`.

They are kept here only as a record of what was changed in the data and why.
This folder is excluded from `tsconfig.json`: nothing here is compiled, imported
or run. Import paths inside these files (`./pool.js`, `../config.js`) refer to
their old location in `src/db/` and are not expected to resolve.

Do not wire a file from here back into boot. If a similar fix is needed again,
write a new one-shot with a new marker key (see `docs/ARCHITECTURE.md`).
