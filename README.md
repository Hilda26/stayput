# STAYPUT

Borrow USDC against a tokenized fund without handing it to anyone. The fund
tokens stay in the borrower's own account, locked, until the loan is repaid.
Built on Stellar with Soroban.

**Live app: https://stayput-alpha.vercel.app** (Stellar testnet)

**Demo video: https://youtu.be/_3yM1f-w5-A**

**Judging it? No wallet needed.** Open the app, press **Try with a test wallet**,
wait about half a minute, then **Borrow**. Transactions from the live market are
in [`docs/live-market.md`](docs/live-market.md).

## The problem

You can't borrow against a regulated fund the usual way. A lending pool has to
hold your tokens, and the fund only lets approved holders own them.

For example (an illustration, not a real customer): a shop keeps its spare cash
in a tokenized fund. A supplier needs paying on a Friday before a holiday, and
the fund only pays out on business days. Some funds do work this way:
[Franklin Templeton's prospectus](https://www.sec.gov/Archives/edgar/data/1786958/000165558926000970/c485bpos.htm)
says redemptions are only processed during business hours on business days. With
Stayput the shop borrows against the fund, pays the supplier, and repays when the
fund pays out.

Doing this with a real fund needs that fund company to approve Stayput accounts.
None has been asked, Franklin Templeton included.

## Who it is for

Three people, each with a reason to be there:

- **The borrower** holds a tokenized fund and needs dollars for a few days,
  without selling: redemption is closed for the weekend or takes days, or
  leaving the fund has a cost. (If you can redeem today for free, redeem.)
- **The lender** has USDC and wants a fixed return, and wants to know the
  repayment is already funded before lending.
- **The buyer** is approved to hold the fund and would gladly buy it below its
  value. They are paid a fee for standing ready.

## A loan in numbers

800 units of a fund worth $1 each. These are example prices, not market quotes.

| | Puts in | Gets back after 7 days, if repaid | If not repaid |
| --- | --- | --- | --- |
| Borrower | locks $800 of fund | receives 719.25, repays 720.83, fund unlocked | keeps 719.25 and gets 39.17 more, gives up the fund |
| Lender | 720 USDC | 720.83 (about 6% a year) | 720.83 |
| Buyer | 760 USDC | 760 and a 0.75 fee (about 5% a year) | $800 of fund for 760, and the fee |

The week costs the borrower 1.58, about 11% a year. Repaying leaves them better
off than walking away, so default is for when they cannot pay.

## Why this is not a lending pool

A pool has to hold the collateral and let strangers seize it. Regulated funds
are built to prevent that: the issuer approves each holder and can freeze or
take back. [RedStone's October 2026 report](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/)
counts $3.56B of real-world assets on Stellar and about $4.2M of it used as
lending collateral (RedStone sells price feeds; these are its figures).

| | Pool lending | Stayput |
| --- | --- | --- |
| Where the collateral is | In the pool | In the borrower's own account |
| Price feed | Needed | None |
| Default | Liquidators sell into whatever market exists | Sold to a buyer whose cash is already locked |
| Changes to the fund's token | Often a wrapper | None: the issuer approves the borrower's account |
| Rate | Floating | Fixed when the loan opens |
| Price of that | Shared liquidity | A lender and a buyer both lock cash |

Liens on tokens are not new. Ethereum's ERC-7246 "encumber" records them inside
the token, so the issuer has to build it in. Stayput puts the lien in the
holder's account, and the token stays as it is.

A price feed is also something to attack. The same report describes a February
2026 exploit on a Stellar lending pool, where a thin market's price was pushed up
a hundredfold and over $10M was borrowed against it.

## What a fund company would have to do

Approve one address. Each borrower's Stayput account is a contract address, and
the fund company authorizes it on its asset with `set_authorized`, the same
switch that approves a holder today.

- The token does not change, and no new token or wrapper is issued.
- Freeze and clawback keep working on tokens in the account, locked or not.
- The account's code is short and has no upgrade function
  ([`lien_account`](contracts/lien_account/src/lib.rs)), so there is one thing to
  review.

On testnet our test fund does exactly this. Whether a real issuer's own policy
allows a contract address as a holder is for that issuer to decide.

## Open questions

- **Will an issuer approve a Stayput account?** Stellar lets an issuer approve a
  contract as a holder, and our test fund does. No real issuer has been asked.
- **Will buyers lock cash for a small fee?** 1,480 USDC sits behind a 720 loan.
  That is the price of needing no price feed.
- **Do holders want it?** We have not yet heard from a fund holder.

## How to run

You need Node 22.12 or newer and an internet connection. To use your own wallet,
also the [Freighter](https://varialwallet.com) browser wallet (now called Varial)
set to **Testnet**.

```sh
npm install && npm start
```

No environment variables or keys are needed: the contracts are already deployed
on testnet. (`PORT` changes the port from 5173.)

Open http://localhost:5173 and connect your wallet, or press **Try with a test
wallet**. The app walks you through the rest: free test XLM, your Stayput
account, and 1,000 test fund tokens, one step at a time or all at once. Then:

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
| Loan desk | [`CAHCNWUCJRPG47ANDA2N2QJ6DBXEWMXY4ICOP56TWLSUYGU2SENC2MIE`](https://stellar.expert/explorer/testnet/contract/CAHCNWUCJRPG47ANDA2N2QJ6DBXEWMXY4ICOP56TWLSUYGU2SENC2MIE) |
| Test fund | [`CAT2A2POD2BNNZREHDO4FC6WFWQ45HSCJYAGC74HQ5NZWI4EWTGQCCS2`](https://stellar.expert/explorer/testnet/contract/CAT2A2POD2BNNZREHDO4FC6WFWQ45HSCJYAGC74HQ5NZWI4EWTGQCCS2) |
| TBILL (test fund asset) | [`CDYFVH7M5DQJSHXEOPHKM6C2NVLETK6KAAEBUDEUEYHUO6BJ6BTL3BZ6`](https://stellar.expert/explorer/testnet/contract/CDYFVH7M5DQJSHXEOPHKM6C2NVLETK6KAAEBUDEUEYHUO6BJ6BTL3BZ6) |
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

**Keeping money on offer:** each loan uses one offer and one bid, so a scheduled
GitHub job ([`restock.yml`](.github/workflows/restock.yml)) checks every few
hours and posts more when fewer than 15 week-long loans are left. If the market
is ever empty anyway, the **Borrow** screen offers to put up both from your own
wallet with test money. Neither needs any key of ours.

## Checking it

```sh
npm run testnet-check
```

Runs complete loans, the attacks, a default, a buyer who tries to back out and a
clawback on testnet, using its own throwaway contracts and test assets, and
rewrites [`docs/testnet-run.md`](docs/testnet-run.md) with the hashes. It takes a
few minutes.

```sh
npm run judge-path
```

Uses the live app in a real browser with no wallet: sets up, borrows, tries to
get the locked tokens out and repays (needs Chrome). GitHub runs it too, and
each [run](https://github.com/Hilda26/stayput/actions/workflows/judge-path.yml)
shows the steps and keeps screenshots.

```sh
npm run live-check
```

Runs a week-long loan and a default on the deployed market, the one the live app
uses, and rewrites [`docs/live-market.md`](docs/live-market.md).

To test the app's arithmetic, its choice of bid, its two wallets, how it reads
the ledger, its error messages and the local server (no network needed):

```sh
npm test
```

To build and test the contracts:

```sh
stellar contract build
cargo test
```

GitHub also checks formatting and runs Clippy with warnings as errors. What the
contracts promise, and which test covers each promise, is in
[`SECURITY.md`](SECURITY.md).

The `.wasm` files in `web/wasm/` are the contracts deployed on testnet, built by
GitHub Actions and committed so deploying does not need a Rust toolchain. The
source has since had a formatting and lint pass with no change in behaviour, so
building it today gives different bytes. Commit
[`5b5e3a0`](https://github.com/Hilda26/stayput/commit/5b5e3a0) builds exactly
these files.

## What is real and what is not

- **Real:** the contracts, the wallet signatures and every transaction, on
  Stellar testnet. The cash is Circle's testnet USDC.
- **The test wallet** is a throwaway key the app makes and keeps in your
  browser, so it can be tried without an extension. It works on testnet only.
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
- Anyone can post on the desk, so the app chooses carefully: it never picks a bid
  paying under 0.90 per TBILL, or an offer lending under 100 USDC or under half
  of the bid's cash
  ([`web/js/terms.js`](web/js/terms.js)). The contracts accept any terms the
  borrower signs.
- The desk numbers offers, bids and loans in order. So that two people acting at
  once do not collide, the app reserves the next ten numbers in each transaction
  ([`shared/stellar.mjs`](shared/stellar.mjs)). Past ten in the same few seconds,
  a transaction fails and has to be sent again. Other clients need to do the same.
- The app reads every offer, bid and loan from the ledger. A large market would
  need an indexer.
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
