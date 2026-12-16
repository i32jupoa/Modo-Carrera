Para ejecutarlo localmente hacer:
git clone <this-repository-url>
cd <repository-name>
npm install
npm run dev

## Verificación

`npm run verify` corre todo en orden y falla si algo falla: typecheck,
la suite `test:*` completa (sin `test:watch`) y el vitest completo con
workers acotados (`--maxWorkers=2`, ajustable con `VERIFY_VITEST_WORKERS`).
Opciones: `npm run verify -- --list | --fail-fast | --only=test:flags`.
CI: el workflow está preparado en `.github/workflows/verify.yml` y se
activará solo al subir el proyecto a GitHub (hoy se entrega por ZIP/Lovable,
sin repo git ni remoto en esta copia).
