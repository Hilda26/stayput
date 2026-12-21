# Testnet run

Run: 2026-12-21T11:24:57.776Z on Stellar testnet. TBILL and USDC are our own test
assets; TBILL has auth-required, revocable and clawback set.

- Loan desk: `CDDJGTNDWKO554ELX2MYNIQHJMBAX5OXPAINR2UADCSB3FBAAQ3BKCR5`
- TBILL: `CBBM3S5U2M55FO4DHG6Q4KA2G5X4E3EJU6U6LMAOKRGUNLXBB6TLSHBC`
- USDC: `CDF633RKB6KZSSK7FHOBXZUZXZ5A7RSXITHSGCZQWJ6H56REM2CR3JBT`

Refusals are caught at simulation, so they have no transaction. The transfer signed
before the loan is submitted on purpose, to leave a failed transaction on chain.

## 1. Borrow, attack the lock, repay

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens: lock and payout in one transaction | PASS | [`8c79f857443c`](https://stellar.expert/explorer/testnet/tx/8c79f857443c52163d18dba68bfc9dd04f13cfdae1b03a8304b69f9e41220754) |
| Borrower got 719.25 USDC and still holds 1000 TBILL | PASS |  |
| Attack: transfer signed before the loan fails on chain | PASS | [`f8f5ae8b36c3`](https://stellar.expert/explorer/testnet/tx/f8f5ae8b36c32679a2efd059e3194de4ebdcd9f4a01a888433d03bf4b3668cdd) (contract error 1) |
| Attack: transfer the collateral | PASS | refused with contract error 1 |
| Attack: approve an allowance | PASS | refused with contract error 2 |
| Attack: burn the collateral | PASS | refused with contract error 1 |
| Attack: withdraw more than the 200 free | PASS | refused with contract error 5 |
| Attack: borrow twice against the same tokens | PASS | refused with contract error 108 |
| Borrower repays | PASS | [`12a89e6c2e9e`](https://stellar.expert/explorer/testnet/tx/12a89e6c2e9e3010b691f89c6723b2da8bc8db613e2a224551e00f462649621e) |
| Lock lifted | PASS |  |
| Borrower can move the collateral again | PASS | [`d46c6cd879a6`](https://stellar.expert/explorer/testnet/tx/d46c6cd879a67ead7b9559fc4cf2e1f0e63ee00a2d414a7640f178ab4d9d678a) |

## 2. Default: one transaction settles everyone

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens with a 45 second term | PASS | [`264c3cd091cb`](https://stellar.expert/explorer/testnet/tx/264c3cd091cb3f08b5fe2a412078648f798d4e3b0e0d053bcf14c0e7a5682e3d) |
| Settling before the due time | PASS | refused with contract error 110 |
| Anyone settles the overdue loan | PASS | [`6c9c9348c1ad`](https://stellar.expert/explorer/testnet/tx/6c9c9348c1ad06b3aca09fc708e6ed9d541f7e9545c14a36b6f62e6d8ba4bdb4) |
| Bidder received the 800 TBILL | PASS |  |
| Lender made 0.83 USDC | PASS |  |
| Borrower got the 39.17 USDC surplus | PASS |  |

## 3. The bidder tries to back out

| Step | Result | Transaction or error |
|---|---|---|
| Loan opens with a 45 second term | PASS | [`2cf14f492af0`](https://stellar.expert/explorer/testnet/tx/2cf14f492af0da177255a562cbfbe6e752dffa24e3b57ff865155873cf48fd26) |
| Bidder lowers their own TBILL limit so nothing more fits | PASS |  |
| Settlement still goes through | PASS | [`98120536fa2a`](https://stellar.expert/explorer/testnet/tx/98120536fa2a70a18382418fa5021a6b8435649438222ef1193164e0953bacac) |
| Lender was repaid anyway | PASS |  |
| Collateral stays locked for the bidder | PASS |  |
| Attack: borrower takes the sold collateral | PASS | refused with contract error 5 |
| Bidder raises the limit and collects | PASS | [`4b7bd806a6bd`](https://stellar.expert/explorer/testnet/tx/4b7bd806a6bdc48edfe6b42de1fd951b154b8bbace43ca7b1c7becb2abd46e97) |
| Bidder now holds the collateral they paid for | PASS |  |

## 4. Clawback hits one loan only

| Step | Result | Transaction or error |
|---|---|---|
| First borrower's loan opens | PASS | [`eabeb447e370`](https://stellar.expert/explorer/testnet/tx/eabeb447e370f4ebd2e1d06da4adb18ed8f223b183702ceccad36b0c2dcba808) |
| Second borrower's loan opens | PASS | [`4c1cccf56cc9`](https://stellar.expert/explorer/testnet/tx/4c1cccf56cc9954353bff588e915598c0f6fe99f6808748053b0a6efd66688b9) |
| Issuer claws back the first borrower's tokens | PASS | [`3839dab2a0a7`](https://stellar.expert/explorer/testnet/tx/3839dab2a0a7ed6f9d29703c222c2f2e73e2bd835d11c90809e2283fecb324b2) |
| Second borrower is untouched | PASS |  |
| First loan settles with nothing to sell (its lender bears the loss) | PASS | [`e93c3eb77ffc`](https://stellar.expert/explorer/testnet/tx/e93c3eb77ffceec68551daca4f4d25e09e1fc542d77868d2d4fb1b435c51e821) |
| Bidder's 760 USDC came back | PASS |  |
| Second borrower repays as normal | PASS | [`f2c5c8c208e5`](https://stellar.expert/explorer/testnet/tx/f2c5c8c208e59c73b714e382646d4ed817c6789b725d4916b99b160fd0dc91ca) |
| Desk holds no leftover cash | PASS |  |

## 5. Two people post at the same moment

| Step | Result | Transaction or error |
|---|---|---|
| The first one lands | PASS | [`98412e609b29`](https://stellar.expert/explorer/testnet/tx/98412e609b29b2d1a1fb985a7bec889f923bb06e872c1ab59a134567254ee109) |
| The second one lands too | PASS | [`3bb499f8e1f8`](https://stellar.expert/explorer/testnet/tx/3bb499f8e1f8693114d6af87199919bc8071d6ae285da4d89a634599b17b739b) |
