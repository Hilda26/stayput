# Testnet lien test

Run: 2026-12-21T07:33:28.657Z on Stellar testnet. TBILL is our own test asset with
auth-required, revocable and clawback flags set. Keys are throwaway.

- Lien account: `CB7IVSCROFGIH5STI3KOVUUJBWE6NRGCVCYVY4B3VY37DP4DS5DDUZNJ`
- TBILL asset contract: `CA4UFJD7NTEBW6PP6LTYEU6YRCXEMRVSG64SBBRNLXTOID3PRGZW7ROF`
- Issuer: `GAJMEEATCJSSJBCFAD2ZW4KTRHHNGSM3Z4OQSS36E4YLR7BSET3ZY32E`

| Step | Expected | Result | Transaction or error |
|---|---|---|---|
| Smart account holds the auth-required asset | balance 1000 | PASS |  |
| Control: transfer with no lien | succeeds | PASS | 5925360235349c84f4eb946b22a3d0824ba2b5d19a59c5457079c0c063a6feb7 |
| Desk and owner place a lien of 800 | succeeds | PASS | 1e8f5463e9b9c674fa31232f5d9032ddc16abcc0c2b357ad905ca0cfcd68747e |
| Attack: transfer signed before the lien | fails on chain with #1 | PASS | 219963405a186b435e217f56aff20d04ea63f352434a70c7531880891c4c3fc8 (contract error 1) |
| Balance unchanged after the attack | balance 999 | PASS |  |
| Attack: direct transfer | refused with #1 | PASS | refused at simulation, contract error 1 |
| Attack: approve an allowance | refused with #2 | PASS | refused at simulation, contract error 2 |
| Attack: burn the collateral | refused with #1 | PASS | refused at simulation, contract error 1 |
| Attack: withdraw more than the surplus | refused with #5 | PASS | refused at simulation, contract error 5 |
| Owner withdraws the surplus (199) | succeeds | PASS | 2815ffa859b9680e1751e86f67aa5dab31b2c0c99b3e70928729f33f58792080 |
| Desk seizes 300 to an approved buyer | succeeds | PASS | 6d27c311c7f8870b3b052644af934e83985571287f36099f9e3a35ea21a518f9 |
| Seize to an unapproved address | refused by the asset | PASS | refused at simulation, contract error 11 |
| Issuer claws back the liened balance | succeeds | PASS | 1aa1bacab0855c3493678f416093892ac5b67ce12ce2f4552cacd215be6f9b1f |
| Balance after clawback | balance 0 | PASS |  |
