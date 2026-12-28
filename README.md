# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```


## Personal API

In **Settings → Security & devices → Personal API tokens**, create a named token, choose its expiry, and switch on **Add investment activity** if the agent may record investments; your account password is confirmed in a sheet before the token is made. The new token is shown once, with the **API specification link**, each with its own copy button, and stays on screen until you choose Done. The Settings card lists active tokens, their permissions, expiry, and last use, and lets you revoke them individually.

Give the agent that specification link (`/api/personal-api/openapi.json`) and authenticate calls with `Authorization: Bearer <token>`. In Meta Muse, ask Muse to create a Custom Connector from that specification, then enter the token through the credential setup. Ledger amounts use readable decimal strings. The API covers balances, spending and income, cash-flow forecasts, bills, loans, savings and rewards, and portfolio and investment reporting.

A token with **Add investment activity** switched on can record completed trades, dividends, fees, taxes, and investment cash movements. Get the saved account and instrument IDs from the portfolio response; for an investment you do not have yet, the token can search for it and add it to your list. Use a unique activity UUID for each event and reuse it on retries. An activity that looks like one already recorded is refused with the matching record, so the same trade is not logged twice; the agent can send it again with `allowDuplicate` when it really happened twice. Enter a dividend’s gross amount and any withholding separately, in the instrument’s currency. The same token can correct or delete any of your investment activity by its ID, under the same rules as the app; deleting is refused when later activity depends on it, and only the app can undo a deletion.
