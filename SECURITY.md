# Security notes

What the contracts promise, who has to be trusted, and what is not covered.
**Nobody independent has audited this code. Do not use it with real money.**

## What holds, and where it is tested

| Promise | Tested by |
| --- | --- |
| While tokens are locked, the owner's signature cannot transfer or burn that token | `a_liened_token_cannot_be_moved_by_the_owner` |
| The account never grants an allowance | `without_a_lien_the_owner_may_transfer_but_never_approve` |
| Only the amount above the lock can be withdrawn | `only_the_surplus_can_be_withdrawn` |
| Locking, releasing, seizing and withdrawing each need the right signature | `nothing_moves_without_the_desk_or_the_owner` |
| Only the lender, bidder or borrower can act in their own name | `nobody_can_act_for_the_lender_bidder_or_borrower` |
| Only the borrower can repay, and anyone can settle an overdue loan, once | `only_the_borrower_can_repay_but_anyone_can_settle` |
| Only accounts the desk created can borrow | `an_account_the_desk_did_not_create_cannot_borrow` |
| A loan opens only if the bid covers the repayment | `bad_terms_are_refused` |
| Settlement neither creates nor loses cash, even after a clawback | `settlement_never_creates_or_loses_cash` |
| Refusing to receive cannot block repayment or settlement | `a_bidder_who_cannot_receive_does_not_stop_the_lender_being_paid`, `a_lender_who_cannot_receive_does_not_stop_repayment` |
| A clawback from one borrower does not touch another loan | `a_clawback_hits_only_its_own_loan` |

`npm run testnet-check` repeats the attacks on Stellar testnet and records the
transactions in [`docs/testnet-run.md`](docs/testnet-run.md).

## Who has to be trusted

- **The fund company (the asset's issuer).** It can freeze a borrower's account,
  and settlement then waits. It can claw tokens back, and that loan's lender
  bears the shortfall. These are the controls a regulated fund keeps.
- **The borrower's wallet.** With Freighter the app never sees the key. It shows
  the terms and the wallet signs them. The optional test wallet is different: its
  key is made by the app and kept in the browser's storage, unprotected. It is
  for trying the app on testnet and must never hold anything of value.
- **Nobody for prices or upgrades.** There is no price oracle, and the loan desk
  has no admin and no upgrade function.

## What is not covered

- No independent audit.
- A lien account has one owner key, with no rotation or recovery. A lost key
  means losing access to what is in the account. The lender and bidder of an
  open loan are still paid at settlement.
- The contracts accept any terms a borrower signs. The app avoids poor pairings,
  but other clients must check for themselves.
- Account approvals use Soroban's original signature format, which Freighter
  supports for contract accounts. The calls being signed name the account, so a
  signature cannot be moved to another one.
- Collateral must be a Stellar asset contract. The desk relies on how it reports
  approval and handles clawback.

## Reporting a problem

Open an issue on the repository.
