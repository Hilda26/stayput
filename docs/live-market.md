# Proof on the live market

Run: 2027-01-01T13:25:16.023Z against the contracts the live app uses.

- Loan desk: `CAHCNWUCJRPG47ANDA2N2QJ6DBXEWMXY4ICOP56TWLSUYGU2SENC2MIE`
- Test fund: `CAT2A2POD2BNNZREHDO4FC6WFWQ45HSCJYAGC74HQ5NZWI4EWTGQCCS2`
- TBILL: `CDYFVH7M5DQJSHXEOPHKM6C2NVLETK6KAAEBUDEUEYHUO6BJ6BTL3BZ6`
- Borrower's account: [`CATXMZAPKQWRTCZK5652PU2CW4NY2RTWV2EFWTTW37RINZIEQILWKWEP`](https://stellar.expert/explorer/testnet/contract/CATXMZAPKQWRTCZK5652PU2CW4NY2RTWV2EFWTTW37RINZIEQILWKWEP)

| Step | Result | Transaction |
|---|---|---|
| A 7-day loan opens on the live market | PASS | [`714f03aa6ae9`](https://stellar.expert/explorer/testnet/tx/714f03aa6ae96230dc3848c143ac7c487d40b2a4c6179d58cd913ec654224c08) |
| A transfer signed before the loan fails | PASS | [`02f5ca1c94f3`](https://stellar.expert/explorer/testnet/tx/02f5ca1c94f305d59b2a72ba72fadcca45a19b7ece44b16f97db6e14f646be95) |
| Moving the locked tokens is refused | PASS | refused in simulation, so no transaction |
| The loan is repaid and the lock lifts | PASS | [`43340f75aa09`](https://stellar.expert/explorer/testnet/tx/43340f75aa09817356a350fbd25dab4e5cb19e502d66536f29ed98779f314f46) |
| A 2-minute loan opens | PASS | [`df584c833511`](https://stellar.expert/explorer/testnet/tx/df584c833511916b4d08b735d93ef27b9cc4594e064da2d5287ffd48cc9fc845) |
| A stranger settles it after the due time | PASS | [`6618a060f853`](https://stellar.expert/explorer/testnet/tx/6618a060f85346bd39f44b6e1f63c0962bcbd5a118984579994cc580fa1ac583) |
