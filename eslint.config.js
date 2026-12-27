import js from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    // Generado (routeTree, catálogo) y notas históricas: no se lintean ni
    // se reformatean; ver .prettierignore.
    ignores: [
      "dist",
      ".output",
      ".vinxi",
      ".tanstack",
      "docs/**",
      "public/**",
      "src/routeTree.gen.ts",
      "src/data/generatedTeamCatalog.ts",
    ],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "server-only",
              message:
                "TanStack Start does not use the Next.js `server-only` package. Rename the module to `*.server.ts` or mark it with `@tanstack/react-start/server-only`.",
            },
          ],
        },
      ],
      // Fase M: reglas reales activadas sin avalancha. Medido antes de
      // activar: exhaustive-deps 73, only-export-components 34,
      // ban-ts-comment 6 (los @ts-nocheck de los gigantes, que se retiran
      // troceando esos ficheros), no-empty 6 (todos catch vacíos legítimos).
      // Quedan en warn como resto documentado; los errores son cero.
      "react-hooks/exhaustive-deps": "warn",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/ban-ts-comment": "warn",
      "no-empty": ["error", { allowEmptyCatch: true }],
      // Siguen desactivadas a propósito (fase M, medido): no-explicit-any
      // daría 1.462 avisos y no-unused-vars 351; activarlas ahora es una
      // avalancha que tapa el resto. Se activan cuando el troceo/tipado de
      // los gigantes (store/match/playersStore) baje esos números.
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    // Los dos gigantes con @ts-nocheck (store/match): typecheck no ve los
    // nombres no definidos ahí dentro, y así se escapó el 2026-12-19 el
    // `buildMatchPreviewStory is not defined` que tumbó la página del
    // partido al darle a jugar. no-undef sí los ve sin exigir tipar los
    // ficheros enteros; medido limpio (0) tras la corrección. El paso
    // `test:sin-nombres-no-definidos` de verify lo corre siempre.
    files: ["src/lib/store.ts", "src/routes/match.tsx"],
    languageOptions: {
      // `process.env.NODE_ENV` en store: lo define Vite en el navegador
      // y existe en los tests de Node; es el único global no-browser.
      globals: { process: "readonly" },
    },
    rules: {
      "no-undef": "error",
    },
  },
  eslintPluginPrettier,
);
