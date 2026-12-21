# Testnet run

Run: 2026-12-21T08:05:48.010Z on Stellar testnet. TBILL and USDC are our own test
assets; TBILL has auth-required, revocable and clawback set.

- Loan desk: `CDHO3XTTBB6APRSWUFWRVX5FDNS553EPB4CVVU5GLNPPOODWOVRF7EMJ`
- TBILL: `CBTJWE6JGOH7O22A3HY6ZE2QM7O7WB43SD56B4UVLZUIL44ZUR5G6NMW`
- USDC: `CCNAEMVCJF7OXKP5RJ5WY2YNQCH3XUTKY3HS5VPZSNA6YDKFIT2KB2XR`

Refusals are caught at simulation, so they have no transaction. The transfer signed
before the loan is submitted on purpose, to leave a failed transaction on chain.

## 1. Borrow, attack the lock, repay

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens: lock and payout in one transaction | PASS | [`2e4361fdea22`](https://stellar.expert/explorer/testnet/tx/2e4361fdea22bb4c5bd9a333ddceec79cee71706539b0823994afbac7a3a2c5d) |
| Borrower got 795 USDC and still holds 1000 TBILL | PASS |  |
| Attack: transfer signed before the loan fails on chain | PASS | [`da07430a0e64`](https://stellar.expert/explorer/testnet/tx/da07430a0e64e62bf3e962991d9c970b0d50b9f1f957dd42108403d55918e2a6) (contract error 1) |
| Attack: transfer the collateral | PASS | refused with contract error 1 |
| Attack: approve an allowance | PASS | refused with contract error 2 |
| Attack: burn the collateral | PASS | refused with contract error 1 |
| Attack: withdraw more than the 200 free | PASS | refused with contract error 5 |
| Attack: borrow twice against the same tokens | PASS | refused with contract error 108 |
| Borrower repays | PASS | [`313e2d89a173`](https://stellar.expert/explorer/testnet/tx/313e2d89a1739e8dcfbd1a16b82960975220c0c0403f0f663543710bdff5ad8b) |
| Lock lifted | PASS |  |
| Borrower can move the collateral again | PASS | [`d444db414886`](https://stellar.expert/explorer/testnet/tx/d444db414886092d59a30a45fb66064ed1809bc666d9594cd47f8c671b900449) |

## 2. Default: one transaction settles everyone

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens with a 45 second term | PASS | [`b164f8f14e4c`](https://stellar.expert/explorer/testnet/tx/b164f8f14e4c2b879826c56cce062f14cfc2698ef8b90b2b5a4415df5719027c) |
| Settling before the due time | PASS | refused with contract error 110 |
| Anyone settles the overdue loan | PASS | [`a66a46cc451c`](https://stellar.expert/explorer/testnet/tx/a66a46cc451cc595c8ad80f7289582b3238f22dee35d4ffe65b609abb8f7cc91) |
| Bidder received the 800 TBILL | PASS |  |
| Lender made 20 USDC | PASS |  |
| Borrower got the 80 USDC surplus | PASS |  |

## 3. The bidder tries to back out

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens with a 45 second term | PASS | [`99560cfad3c4`](https://stellar.expert/explorer/testnet/tx/99560cfad3c442f8504647926b3e384d54023abfede690ba85f3d7fe6ddf29e7) |
| Bidder lowers their own TBILL limit so nothing more fits | PASS |  |
| Settlement still goes through | PASS | [`10820f71c14d`](https://stellar.expert/explorer/testnet/tx/10820f71c14d70714d256818ce76d982090d831b8c44da37ba31435e0d80d73b) |
| Lender was repaid anyway | PASS |  |
| Collateral stays locked for the bidder | PASS |  |
| Attack: borrower takes the sold collateral | PASS | refused with contract error 5 |
| Bidder raises the limit and collects | PASS | [`7824d4733102`](https://stellar.expert/explorer/testnet/tx/7824d473310233e5b91e8946bd1de2e124d2e6f090fc3888b6ada5b18fc935a0) |
| Bidder now holds the collateral they paid for | PASS |  |

## 4. Clawback hits one loan only

| Step | Result | Transaction or error |
|---|---|---|
| First borrower's loan opens | PASS | [`4d26c729c326`](https://stellar.expert/explorer/testnet/tx/4d26c729c32614c037da90dfd2f667636c6370b72be5e3a63a5669ea47ce713a) |
| Second borrower's loan opens | PASS | [`2e605661613a`](https://stellar.expert/explorer/testnet/tx/2e605661613a8e5d4f526862dccd420286456df46a6c895360dbfece1c1e367d) |
| Issuer claws back the first borrower's tokens | PASS | [`c4f549d62eee`](https://stellar.expert/explorer/testnet/tx/c4f549d62eee8c1f72594d6b2cc72bba04e415c1e900b4764ec5215b739abdcb) |
| Second borrower is untouched | PASS |  |
| First loan settles with nothing to sell (its lender bears the loss) | PASS | [`74319b4784cc`](https://stellar.expert/explorer/testnet/tx/74319b4784cc8ee3a3247b1a12d8a46a34b566e1f84d617a3ac3024512c01879) |
| Bidder's 900 USDC came back | PASS |  |
| Second borrower repays as normal | PASS | [`2f90993cdf29`](https://stellar.expert/explorer/testnet/tx/2f90993cdf29f1650d43a67e68f4f2e0e206c9eb89002a6f32cf35ed2651f832) |
| Desk holds no leftover cash | PASS |  |
