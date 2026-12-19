# Contributing

Contributions are welcome.

1. Fork the repository: https://github.com/Agbokoudjo/file_uploader
2. Create a branch: `git checkout -b feature/my-feature`
3. Make your change and add a test for it
4. Run `yarn typecheck && yarn test && yarn build`
5. Commit: `git commit -m "Add my feature"`
6. Push and open a Pull Request

## Development setup

```bash
git clone https://github.com/Agbokoudjo/file_uploader.git
cd file_uploader
yarn install
yarn build
yarn test
```

## Scripts

```bash
yarn test             # run all tests
yarn test:watch       # watch mode
yarn test:coverage    # with a coverage report
yarn typecheck        # TypeScript, no output
yarn build            # ESM (.mjs) and CJS (.js) into dist/
```

## Rules

- Keep the library working in both the browser and Node.js 20+: do not use `FileReader`, `window` or `document` in the core.
- Every behaviour change needs a test. Tests that touch the network replace `fetch` and never use the real network.
- A change that breaks the public API needs an entry in [CHANGELOG.md](./CHANGELOG.md) and [MIGRATION.md](./MIGRATION.md).
- Documentation is written in English, in the `docs/` folder. An example in the documentation should be a code you ran.

## Releases

Versions follow semantic versioning. A release updates `package.json`, `CHANGELOG.md`, then a `vX.Y.Z` git tag
and `npm publish`.
