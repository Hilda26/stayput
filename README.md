# STAYPUT

Borrow USDC against a tokenized fund without handing it to anyone. The fund
tokens stay in the borrower's own account, locked, until the loan is repaid.
Built on Stellar with Soroban.

## Who it is for

Holders of regulated tokenized funds who need cash for a while but want to keep
holding the fund, and lenders who want to be sure how they get repaid.

## Run it

Needs Node 22.12 or newer and an internet connection (it uses Stellar testnet).

```sh
npm install
npm start
```

Open http://localhost:5173 and press **Create my test market**. About a minute
later you have your own loan desk on testnet, 1,000 test fund tokens, and a
lender and a buyer with cash down. No wallet is needed.

Then:

1. Drag a ball to "Someone else". It really leaves your account.
2. Open **Borrow** and take the loan. Eight balls turn yellow.
3. Drag a yellow ball. The network refuses and it springs back.
4. Open **Break it** for the other ways in: allowance, burn, over-withdraw,
   double borrow, and a signature made before the loan.
5. Repay on **My loans**, or take the 60-second loan and let it default.

## How a loan works

1. A buyer locks USDC as a standing bid for a set number of fund tokens.
2. A lender escrows USDC with a fixed repayment and term.
3. The borrower opens a loan. It only opens if the bid covers the whole
   repayment. The tokens are locked inside the borrower's own smart account.
4. On repayment the lock lifts and both escrows are returned.
5. After the due time anyone can settle: the buyer's cash repays the lender,
   the rest goes to the borrower, and the buyer receives the tokens.

There is no price oracle and no liquidation auction, because the sale is agreed
and funded before the loan exists.

## The contracts

| Contract | What it does |
| --- | --- |
| [`lien_account`](contracts/lien_account/src/lib.rs) | A smart account that can lock its own tokens. While a token is locked, the owner's signature cannot authorise anything on it, and the account never grants an allowance. |
| [`loan_desk`](contracts/loan_desk/src/lib.rs) | Offers, bids, loans, repayment and settlement. No admin and no upgrade function. |

Transaction hashes from a full testnet run, including refused attacks, are in
[`docs/testnet-run.md`](docs/testnet-run.md). Repeat it with `npm run demo`.

To build and test the contracts:

```sh
stellar contract build
cargo test
```

The two `.wasm` files in `web/wasm/` are the ones GitHub Actions built from this
source, committed so the app runs without a Rust toolchain.

## What is simulated

- **The fund and the cash are test assets** issued by the app. TBILL is not a
  real fund and the USDC is not Circle's.
- **One person plays every part.** The borrower, lender, buyer and fund company
  keys are generated in your browser and kept in its local storage. A real
  product would have different people with their own wallets.
- **Interest money is topped up** by a test faucet when the borrower repays.
- **No legal layer.** Whether a given fund issuer accepts this arrangement is
  a question for that issuer.

## Limits

- One loan per account and asset.
- While the issuer has frozen the borrower's account, settlement waits.
- If the issuer claws collateral back, that loan's lender bears the shortfall.
- The lock only works for accounts the desk created, so a holder moves fund
  tokens into one first.
- Not audited.
