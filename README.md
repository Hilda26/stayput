# STAYPUT

Borrow USDC against a tokenized fund without handing it to anyone. The fund
tokens stay in the borrower's own account, locked, until the loan is repaid.
Built on Stellar with Soroban.

**Live app: https://stayput-alpha.vercel.app** (Stellar testnet)

## Who it is for

Holders of regulated tokenized funds who need cash for a while but want to keep
holding the fund, and lenders who want to know how they get repaid before they
lend.

## How to run

You need Node 22.12 or newer, an internet connection, and the
[Freighter](https://varialwallet.com) browser wallet (now called Varial) set to
**Testnet**.

```sh
npm install && npm start
```

No environment variables or keys are needed: the contracts are already deployed
on testnet. (`PORT` changes the port from 5173.)

Open http://localhost:5173 and connect your wallet. The app walks you through
the rest: free test XLM, your Stayput account, and 1,000 test fund tokens. Then:

1. **Borrow.** Pick a length and take the loan. Your wallet signs it.
2. **Try to get the locked tokens out.** Drag a yellow ball, or open **Break
   it**: allowance, burn, over-withdraw, borrowing twice, and a signature made
   before the loan.
3. **Repay** on **My loans**, or take the 2-minute loan, let it run out and
   settle it.

Everyone uses the same market. **Lend** posts your own USDC offer, and **Buy**
posts your own standing bid; both can be taken back while nobody has used them.

## How a loan works

1. A buyer locks USDC as a standing bid for a set number of fund tokens.
2. A lender escrows USDC with a fixed repayment and term.
3. The borrower opens a loan. It only opens if the bid covers the whole
   repayment. The tokens are locked inside the borrower's own smart account.
4. On repayment the lock lifts and both escrows are released.
5. After the due time anyone can settle: the buyer's cash repays the lender,
   the rest goes to the borrower, and the buyer receives the tokens.

There is no price oracle and no liquidation auction, because the sale is agreed
and funded before the loan exists.

## The contracts

| Contract | What it does |
| --- | --- |
| [`lien_account`](contracts/lien_account/src/lib.rs) | A smart account that can lock its own tokens. While a token is locked, the owner's signature cannot take it below the locked amount, and the account never grants an allowance. |
| [`loan_desk`](contracts/loan_desk/src/lib.rs) | Offers, bids, loans, repayment and settlement. No admin and no upgrade function. |
| [`test_fund`](contracts/test_fund/src/lib.rs) | Stands in for a fund company on testnet: admits holders, issues TBILL, and can freeze or take back. |

Deployed on Stellar testnet, and used by the app:

| Contract | ID |
| --- | --- |
| Loan desk | [`CBSKPP2SFWYYYATLAWTWYQD5NQ6DBDDAW6M2RKX5QWBJHR7KVSV56CRW`](https://stellar.expert/explorer/testnet/contract/CBSKPP2SFWYYYATLAWTWYQD5NQ6DBDDAW6M2RKX5QWBJHR7KVSV56CRW) |
| Test fund | [`CCAIRNUK5PUAHFAVFP7UL5LHVBHXWPQ4LLWDW7BRPFXQ5NE5D2ATOPOI`](https://stellar.expert/explorer/testnet/contract/CCAIRNUK5PUAHFAVFP7UL5LHVBHXWPQ4LLWDW7BRPFXQ5NE5D2ATOPOI) |
| TBILL (test fund asset) | [`CCNFJLCFOACSQV6NASZTUHAY3MSHEPYZU5EZ57DUFH7P552RNJ2MJV64`](https://stellar.expert/explorer/testnet/contract/CCNFJLCFOACSQV6NASZTUHAY3MSHEPYZU5EZ57DUFH7P552RNJ2MJV64) |
| USDC (Circle testnet) | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |

Each borrower also gets their own `lien_account` contract, shown on the app's
**Records** screen. Transaction hashes for loans, refused attacks, default and
clawback are in [`docs/testnet-run.md`](docs/testnet-run.md).

The app is plain JavaScript with no build step. It reads offers, bids and loans
straight from the ledger, and the user's wallet signs every transaction and
every authorisation of their account. There is no backend and no database.

## Running your own market

```sh
npm run deploy
npm run seed
```

`deploy` creates a new fund and loan desk on testnet and writes
`web/config.json`. `seed` posts offers and bids and renews the contracts so
testnet does not archive them. Both keep their testnet keys in a local `.env`
file, which is not committed.

**If the app says no money is on offer:** each loan uses one offer and one bid.
`npm run seed` refills the market, ours included, and needs no keys from us.

## Checking it

```sh
npm run testnet-check
```

Runs complete loans, the attacks, a default, a buyer who tries to back out and a
clawback on testnet, using its own throwaway contracts and test assets, and
rewrites [`docs/testnet-run.md`](docs/testnet-run.md) with the hashes. It takes a
few minutes.

To build and test the contracts:

```sh
stellar contract build
cargo test
```

The `.wasm` files in `web/wasm/` are the ones GitHub Actions built from this
source, committed so deploying does not need a Rust toolchain.

## What is real and what is not

- **Real:** the contracts, the wallet signatures and every transaction, on
  Stellar testnet. The cash is Circle's testnet USDC.
- **TBILL is a test fund of our own.** It is not a real fund, and anyone may
  join it once. It has the same issuer controls a regulated fund would use.
- **The opening offers and bids are posted by us**, so a new borrower has
  somebody to borrow from.
- **No legal layer.** Whether a given fund issuer accepts this arrangement is a
  question for that issuer.
- **The Fund company screen** (freeze and take back) appears only for the wallet
  that deployed the market, so on our market you will not see it. Freeze and
  clawback are covered by the contract tests and `npm run testnet-check`.

## Limits

- One loan per account and asset.
- Account approvals use Soroban's original signature format, because Freighter
  does not yet sign the newer one (CAP-71) for a contract account. The newer
  one also binds the account's address into the signature.
- While the issuer has frozen the borrower's account, settlement waits.
- If the issuer claws collateral back, that loan's lender bears the shortfall.
- The lock only works for accounts the desk created, so a holder moves fund
  tokens into one first.
- Not audited. Do not use it with real money.

## Licence

[MIT](LICENSE).
