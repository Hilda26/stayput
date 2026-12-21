# Testnet run

Run: 2026-12-21T09:20:14.536Z on Stellar testnet. TBILL and USDC are our own test
assets; TBILL has auth-required, revocable and clawback set.

- Loan desk: `CAMJS2GYKZJCUZH55I476SBYU7OZ43X4UEXWKRFFX62WGB4KHM2RORY5`
- TBILL: `CAALJTUN63HSOR6TYV6JYUHS6JOVFXLVVAKYKG4YQBM3SGYDGEAVQ7UH`
- USDC: `CAI24BQVBZBTHGEEEDLSOP6ZL6ZDGGBSTVDM577R4VLMZN633U3YDQHG`

Refusals are caught at simulation, so they have no transaction. The transfer signed
before the loan is submitted on purpose, to leave a failed transaction on chain.

## 1. Borrow, attack the lock, repay

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens: lock and payout in one transaction | PASS | [`3e55076ce269`](https://stellar.expert/explorer/testnet/tx/3e55076ce2696344a8bc7b5a90cf1c2885de4183bc70d700815b9c3f77e4da71) |
| Borrower got 795 USDC and still holds 1000 TBILL | PASS |  |
| Attack: transfer signed before the loan fails on chain | PASS | [`de9f25d504d9`](https://stellar.expert/explorer/testnet/tx/de9f25d504d94301956b07dbd60bf2f1fe5687b776abdf16a53bc7d4813943e4) (contract error 1) |
| Attack: transfer the collateral | PASS | refused with contract error 1 |
| Attack: approve an allowance | PASS | refused with contract error 2 |
| Attack: burn the collateral | PASS | refused with contract error 1 |
| Attack: withdraw more than the 200 free | PASS | refused with contract error 5 |
| Attack: borrow twice against the same tokens | PASS | refused with contract error 108 |
| Borrower repays | PASS | [`233a8cd6c2cf`](https://stellar.expert/explorer/testnet/tx/233a8cd6c2cffa499d359aa202ba03a70cda9a37b237b8114543f64ae908ce6a) |
| Lock lifted | PASS |  |
| Borrower can move the collateral again | PASS | [`4f54e26af981`](https://stellar.expert/explorer/testnet/tx/4f54e26af981b779d847d1c348b0d18ea8979a32662b0a6b4b4588fe7b25f9bf) |

## 2. Default: one transaction settles everyone

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens with a 45 second term | PASS | [`acc61746163a`](https://stellar.expert/explorer/testnet/tx/acc61746163a421226ba230beaeb02ea80873494ac966d3d53e33344e40ef207) |
| Settling before the due time | PASS | refused with contract error 110 |
| Anyone settles the overdue loan | PASS | [`a0cb07745d65`](https://stellar.expert/explorer/testnet/tx/a0cb07745d6551930794c5994e1a66a4a42f3046fb278c71481f1dc1757c1569) |
| Bidder received the 800 TBILL | PASS |  |
| Lender made 20 USDC | PASS |  |
| Borrower got the 80 USDC surplus | PASS |  |

## 3. The bidder tries to back out

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens with a 45 second term | PASS | [`a8e9eada006f`](https://stellar.expert/explorer/testnet/tx/a8e9eada006f70ff76565f9f7e04814f83f78fab2de75465819aba43b2c87629) |
| Bidder lowers their own TBILL limit so nothing more fits | PASS |  |
| Settlement still goes through | PASS | [`7d7a8cf9db03`](https://stellar.expert/explorer/testnet/tx/7d7a8cf9db03d12f7187fa6fb45c9f8b8a06aff1ebc8d7e37b986fafa6c8a1b9) |
| Lender was repaid anyway | PASS |  |
| Collateral stays locked for the bidder | PASS |  |
| Attack: borrower takes the sold collateral | PASS | refused with contract error 5 |
| Bidder raises the limit and collects | PASS | [`4dcc5c154eee`](https://stellar.expert/explorer/testnet/tx/4dcc5c154eee75a49841b1744cbef68ee17ee050bba7083a86b1b28b97e49b6f) |
| Bidder now holds the collateral they paid for | PASS |  |

## 4. Clawback hits one loan only

| Step | Result | Transaction or error |
|---|---|---|
| First borrower's loan opens | PASS | [`65f1a41173a6`](https://stellar.expert/explorer/testnet/tx/65f1a41173a64a352f1979e4b6d2c26ca429ef48623609489f84cf90eea618bc) |
| Second borrower's loan opens | PASS | [`715285bc785d`](https://stellar.expert/explorer/testnet/tx/715285bc785d0c60b191cf3c3dc7ff5b57cd1edcdb623545b47bef63ed8be543) |
| Issuer claws back the first borrower's tokens | PASS | [`f1f2774f2868`](https://stellar.expert/explorer/testnet/tx/f1f2774f2868ca4c0636bc6d1cb8c952eae3312f71920a9551569f774b353db7) |
| Second borrower is untouched | PASS |  |
| First loan settles with nothing to sell (its lender bears the loss) | PASS | [`a86069158440`](https://stellar.expert/explorer/testnet/tx/a86069158440b4f5db8ab4e001a9ec1b873a2a1fa7d9762eff84771d852ec360) |
| Bidder's 900 USDC came back | PASS |  |
| Second borrower repays as normal | PASS | [`5d3128f759ea`](https://stellar.expert/explorer/testnet/tx/5d3128f759ea9eb76e4d0769715acacb29b354b50f812ec1ae393d72a53eca4d) |
| Desk holds no leftover cash | PASS |  |
