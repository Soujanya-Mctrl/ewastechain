# E-WasteChain Prototype

A synthetic e-waste tracking and recycling passport web app built on **Base Sepolia** with **Privy** authentication and wallet-signed role actions.

## Key Features

- **Landing & Role-Based Sign-In**: Scroll-driven landing page with a pre-login role selection dialog (`Device Owner`, `Collection Point`, `Recycler`, `Reviewer`, `Dispute Resolver`) tied to the signed-in wallet address.
- **Sidebar Dashboard**:
  - **Register device / Role Desk**: Owners register a synthetic claim. Operational actions require the connected wallet assigned to that role on the deployed contract.
  - **Track E-Waste**: Open an on-chain claim and follow its status through registration, collection, evidence, review and outcome.
  - **Live NFTs**: View minted ERC-721 recycling passports and verify them on BaseScan.
- **Guided Practice Mode (`?mode=demo`)**: Interactive client-side simulation walking through registration, collection, evidence submission, correction (`v1 → v2`), review, dispute, and passport minting without requiring a wallet.

## Run Locally

Use Node.js 22+ and run from this directory:

```powershell
npm ci
npm run dev
```

Build and run the standalone production server (serves `dist/` plus all `/api/*` backend routes):

```powershell
npm run build
npm start
```

Run tests:

```powershell
npm run test:contract
npm run build
npm run test:demo
npm run test:e2e
```

The Playwright suite uses Chrome by default. It starts the built app and checks the mobile and desktop practice flows, the Privy email dialog for a configured app, and the disabled API routes.

## Backend API (`server/faucet.mjs`)

The server serves the app without using burner keys. Operator signatures come from the connected wallet. Public faucet transfers, voting writes, and video access are disabled. Fund test wallets through a Base Sepolia faucet. Use synthetic evidence records for the classroom walkthrough.

## Set Up the Live Testnet

1. Create or select a Privy app, enable `email` / `google` / `wallet` login, and allow your local or hosted origin in Privy settings.
2. Copy `.env.example` to `.env` (or `.env.local`) and set:
   - `VITE_PRIVY_APP_ID`
   - `VITE_PASSPORT_ADDRESS` (deployed `EWastePassport` contract on Base Sepolia)
   - `VITE_PASSPORT_START_BLOCK` (deployment block number)
   - Optional: `BASE_SEPOLIA_RPC_URL` for CLI scripts and `FAUCET_PORT` for the local server.
3. Generate burner wallets (`npm run burners`) and fund the `deployer` address with Base Sepolia test ETH, then deploy (`npm run deploy:testnet`) if deploying a fresh contract.
4. To check or top up burner balances and run the live Base Sepolia contract smoke test:

```powershell
npm run fund:burners
npm run fund:burners -- --send
$env:EWASTECHAIN_LIVE_SMOKE = 'BASE_SEPOLIA_BURNER_FUNDS'
npm run smoke:testnet
Remove-Item Env:EWASTECHAIN_LIVE_SMOKE
```

## Notes

- This prototype uses synthetic classroom/demo evidence and a five-minute challenge window with on-chain SVG artwork and Base64 JSON metadata. Keep real personal data, serial numbers, and production keys out of `.burners/`.
