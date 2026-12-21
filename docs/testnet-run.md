# Testnet run

Run: 2026-12-21T09:44:38.681Z on Stellar testnet. TBILL and USDC are our own test
assets; TBILL has auth-required, revocable and clawback set.

- Loan desk: `CDHK7RILSCS3FEYFGZC5VNWF4TLYP4JXDBWXOUAHY7M23Y5KISD5WPZW`
- TBILL: `CBE6KOHV6NLDZZWWOKONN5PEIQCL7TFVULQZASMTQFXV3WXFPZB6HPFD`
- USDC: `CCVORL4OMUBU7KDVNSLH4HHTB7HIOK7TNBMZDIEY44EER4XPRCD7HZ7B`

Refusals are caught at simulation, so they have no transaction. The transfer signed
before the loan is submitted on purpose, to leave a failed transaction on chain.

## 1. Borrow, attack the lock, repay

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens: lock and payout in one transaction | PASS | [`69d213244c3c`](https://stellar.expert/explorer/testnet/tx/69d213244c3ce4f0b84a60768fee45303defe2ee8352e27ce30c3227f46d266c) |
| Borrower got 795 USDC and still holds 1000 TBILL | PASS |  |
| Attack: transfer signed before the loan fails on chain | PASS | [`aebaf9d265fc`](https://stellar.expert/explorer/testnet/tx/aebaf9d265fc534116b03982b5b892b3c0990d4eac1644bf964014fd7313ed73) (contract error 1) |
| Attack: transfer the collateral | PASS | refused with contract error 1 |
| Attack: approve an allowance | PASS | refused with contract error 2 |
| Attack: burn the collateral | PASS | refused with contract error 1 |
| Attack: withdraw more than the 200 free | PASS | refused with contract error 5 |
| Attack: borrow twice against the same tokens | PASS | refused with contract error 108 |
| Borrower repays | PASS | [`5acd627b765c`](https://stellar.expert/explorer/testnet/tx/5acd627b765c87cafd2da4798c64fb49ac6a14d0032e4322676b8835cf776cca) |
| Lock lifted | PASS |  |
| Borrower can move the collateral again | PASS | [`23b908bc65cf`](https://stellar.expert/explorer/testnet/tx/23b908bc65cfc45688588eb78955f0f087f41eee8a63cfcf05aa5fbb9d7d942f) |

## 2. Default: one transaction settles everyone

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens with a 45 second term | PASS | [`7122cc51af6b`](https://stellar.expert/explorer/testnet/tx/7122cc51af6bc12cbad5614900cf653aae05b1a76c4bce041b71f7ac2be514a3) |
| Settling before the due time | PASS | refused with contract error 110 |
| Anyone settles the overdue loan | PASS | [`351ed7065575`](https://stellar.expert/explorer/testnet/tx/351ed70655751ca804a481c9a421d1a234b9b7543447bec1657e678549a42b33) |
| Bidder received the 800 TBILL | PASS |  |
| Lender made 20 USDC | PASS |  |
| Borrower got the 80 USDC surplus | PASS |  |

## 3. The bidder tries to back out

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens with a 45 second term | PASS | [`3c2a523ec5f6`](https://stellar.expert/explorer/testnet/tx/3c2a523ec5f6508e99cc349654fe8ca58d499d5a45f14bd7dc730c64e9adea0d) |
| Bidder lowers their own TBILL limit so nothing more fits | PASS |  |
| Settlement still goes through | PASS | [`bb02da963924`](https://stellar.expert/explorer/testnet/tx/bb02da963924a78b8bef542a30850a3c8d866b6210c70a209c1dad36ea7ff9d1) |
| Lender was repaid anyway | PASS |  |
| Collateral stays locked for the bidder | PASS |  |
| Attack: borrower takes the sold collateral | PASS | refused with contract error 5 |
| Bidder raises the limit and collects | PASS | [`45858003446c`](https://stellar.expert/explorer/testnet/tx/45858003446cb99d7c310156666826ce9743cd63cc939737367b3e8a71de0116) |
| Bidder now holds the collateral they paid for | PASS |  |

## 4. Clawback hits one loan only

| Step | Result | Transaction or error |
|---|---|---|
| First borrower's loan opens | PASS | [`8a4600c0e946`](https://stellar.expert/explorer/testnet/tx/8a4600c0e946ba01fa10a39bafbe7919a9e8874837eecc75341bfb920c6efea1) |
| Second borrower's loan opens | PASS | [`ac298753aef2`](https://stellar.expert/explorer/testnet/tx/ac298753aef226c614641a1fd8e479eb0477bde410cf41b58259e2584850ce61) |
| Issuer claws back the first borrower's tokens | PASS | [`1c17f6b7f825`](https://stellar.expert/explorer/testnet/tx/1c17f6b7f825a30548b57b245ed74cb17fa3671cd8306c0a668ce7590a76287c) |
| Second borrower is untouched | PASS |  |
| First loan settles with nothing to sell (its lender bears the loss) | PASS | [`b28041b5430a`](https://stellar.expert/explorer/testnet/tx/b28041b5430a9ad4944cd55cbe56425ddb2a3c303b3510c8e348fbfe0842cc68) |
| Bidder's 900 USDC came back | PASS |  |
| Second borrower repays as normal | PASS | [`e03d17735994`](https://stellar.expert/explorer/testnet/tx/e03d17735994cdef0faca99c691646a0544d71b4b997ac166dcc60dff2cc6b85) |
| Desk holds no leftover cash | PASS |  |
