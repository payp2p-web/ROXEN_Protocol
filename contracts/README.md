# ROXEN TON Smart Contract Blueprint

`RoxenDuoSplitter.tact` implements automatic on-chain TEP-74 Jetton splitting for **0.25 GRAM** DUO activations:

- **0.10 GRAM** -> Direct referrer TON wallet (when active DUO)
- **0.05 GRAM** -> 2nd-level upline TON wallet (when active DUO)
- **0.10 GRAM** (+ any unallocated upline share if fallback policy sends to pool) -> Admin Protocol Wallet

## Deployment & Backend Integration

1. Compile and deploy `contracts/RoxenDuoSplitter.tact` via TON Blueprint (`npx blueprint build` -> `npx blueprint run`) on TON Testnet or Mainnet.
2. Call `SetJettonWallet` with the splitter contract's derived GRAM Jetton Wallet address.
3. Enter the deployed contract address in **Admin Panel -> Protocol Settings -> DUO Smart Contract Address**.
4. Until a live contract address is configured, the ROXEN backend verifies the user's `0.25 GRAM` transfer on-chain to the Admin Protocol Wallet and transparently records any pending automatic upline distributions as `UNDEPLOYED_CONTRACT` rather than faking on-chain payouts.
