# Contract scripts

This is an independent synthetic-data prototype. It is not assessed submission text and it does not establish that a physical device was recycled.

Run `npm run test:contract` for an ephemeral Ganache test using burner accounts. The test covers the accepted path, owner dispute and correction, reviewer rejection, role restrictions, stale-version protection, invalidation, NFT ownership and frozen transfers.

Run `npm run burners` once to create six test-only wallets in `.burners/wallets.json`. The directory is ignored. The script does not print private keys. Keep the wallets isolated from real assets and identities.

Fund only the generated deployer with Base Sepolia ETH, then run `npm run deploy:testnet`. The deployer checks chain ID 84532 before sending a transaction. It reuses a recorded deployment when bytecode is still present and writes public deployment information to `.burners/deployment.json`.

Use public Privy embedded-wallet addresses for operational roles when required by setting `PUBLIC_COLLECTOR_ADDRESS`, `PUBLIC_RECYCLER_ADDRESS`, `PUBLIC_REVIEWER_ADDRESS` and `PUBLIC_RESOLVER_ADDRESS` before deployment. Unset values use the generated burner roles. All four operational addresses must be non-zero and distinct.

The deployed NFT metadata is an on-chain Base64 JSON data URI with an embedded demo SVG. Minting can be submitted by any funded account, while the contract always sends the passport to the registered owner wallet. The NFT cannot be transferred. Its metadata reports the current evidence version and claim state from the contract.
