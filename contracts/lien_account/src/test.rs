extern crate std;

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    auth::{Context, ContractContext},
    testutils::{Address as _, IssuerFlags},
    token::{StellarAssetClient, TokenClient},
    vec, IntoVal, Symbol, Val,
};

struct Setup {
    env: Env,
    account: Address,
    token: Address,
    owner: SigningKey,
}

/// A real Stellar Asset Contract with auth-required, revocable and clawback set.
fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    asset.issuer().set_flag(IssuerFlags::RequiredFlag);
    asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    asset.issuer().set_flag(IssuerFlags::ClawbackEnabledFlag);
    let token = asset.address();

    let owner = SigningKey::from_bytes(&[7; 32]);
    let owner_pk = BytesN::from_array(&env, &owner.verifying_key().to_bytes());
    let account = env.register(LienAccount, (owner_pk, Address::generate(&env)));

    let admin = StellarAssetClient::new(&env, &token);
    admin.set_authorized(&account, &true);
    admin.mint(&account, &1000);
    Setup {
        env,
        account,
        token,
        owner,
    }
}

/// Runs the account's real `__check_auth` with a real owner signature.
fn check(
    s: &Setup,
    contract: &Address,
    function: &str,
) -> Result<(), Result<Error, soroban_sdk::InvokeError>> {
    let payload = [1u8; 32];
    let signature: Val =
        BytesN::from_array(&s.env, &s.owner.sign(&payload).to_bytes()).into_val(&s.env);
    let contexts = vec![
        &s.env,
        Context::Contract(ContractContext {
            contract: contract.clone(),
            fn_name: Symbol::new(&s.env, function),
            args: vec![&s.env],
        }),
    ];
    s.env.try_invoke_contract_check_auth::<Error>(
        &s.account,
        &BytesN::from_array(&s.env, &payload),
        signature,
        &contexts,
    )
}

#[test]
fn without_a_lien_the_owner_may_transfer_but_never_approve() {
    let s = setup();
    assert_eq!(check(&s, &s.token, "transfer"), Ok(()));
    assert_eq!(check(&s, &s.token, "approve"), Err(Ok(Error::NoAllowances)));
}

#[test]
fn a_liened_token_cannot_be_moved_by_the_owner() {
    let s = setup();
    LienAccountClient::new(&s.env, &s.account).place_lien(&s.token, &800);
    for function in ["transfer", "burn"] {
        assert_eq!(check(&s, &s.token, function), Err(Ok(Error::TokenIsLiened)));
    }
    assert_eq!(check(&s, &s.token, "approve"), Err(Ok(Error::NoAllowances)));
    // Other tokens are unaffected.
    let other = Address::generate(&s.env);
    assert_eq!(check(&s, &other, "transfer"), Ok(()));
}

#[test]
fn only_the_surplus_can_be_withdrawn() {
    let s = setup();
    let account = LienAccountClient::new(&s.env, &s.account);
    let to = s.account_holder();
    account.place_lien(&s.token, &800);
    assert_eq!(
        account.try_withdraw(&s.token, &to, &201),
        Err(Ok(Error::BelowLien))
    );
    account.withdraw(&s.token, &to, &200);
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&s.account), 800);
}

#[test]
fn seize_and_release_stay_within_the_lien() {
    let s = setup();
    let account = LienAccountClient::new(&s.env, &s.account);
    let buyer = s.account_holder();
    account.place_lien(&s.token, &800);
    assert_eq!(
        account.try_seize(&s.token, &buyer, &801),
        Err(Ok(Error::InvalidAmount))
    );
    account.seize(&s.token, &buyer, &500);
    account.release(&s.token, &300);
    assert_eq!(account.lien(&s.token), 0);
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&buyer), 500);
}

#[test]
fn the_issuer_can_still_claw_back() {
    let s = setup();
    LienAccountClient::new(&s.env, &s.account).place_lien(&s.token, &800);
    StellarAssetClient::new(&s.env, &s.token).clawback(&s.account, &1000);
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&s.account), 0);
}

#[test]
fn a_wrong_signature_is_rejected() {
    let mut s = setup();
    s.owner = SigningKey::from_bytes(&[9; 32]);
    assert!(check(&s, &s.token, "transfer").is_err());
}

impl Setup {
    /// Another approved holder of the token.
    fn account_holder(&self) -> Address {
        let holder = self.env.register(
            LienAccount,
            (
                BytesN::from_array(&self.env, &[2; 32]),
                Address::generate(&self.env),
            ),
        );
        StellarAssetClient::new(&self.env, &self.token).set_authorized(&holder, &true);
        holder
    }
}

#[test]
fn nothing_moves_without_the_desk_or_the_owner() {
    let s = setup();
    let account = LienAccountClient::new(&s.env, &s.account);
    let other = s.account_holder();
    account.place_lien(&s.token, &800);
    // From here on, nobody signs anything.
    s.env.set_auths(&[]);
    assert!(account.try_place_lien(&s.token, &100).is_err());
    assert!(account.try_release(&s.token, &800).is_err());
    assert!(account.try_seize(&s.token, &other, &800).is_err());
    assert!(account.try_withdraw(&s.token, &other, &100).is_err());
    assert_eq!(account.lien(&s.token), 800);
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&s.account), 1000);
}
