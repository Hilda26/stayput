extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags},
    token::TokenClient,
};

fn setup() -> (Env, TestFundClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    for flag in [
        IssuerFlags::RequiredFlag,
        IssuerFlags::RevocableFlag,
        IssuerFlags::ClawbackEnabledFlag,
    ] {
        asset.issuer().set_flag(flag);
    }
    let token = asset.address();
    let fund = env.register(TestFund, (Address::generate(&env), token.clone()));
    StellarAssetClient::new(&env, &token).set_admin(&fund);
    let client = TestFundClient::new(&env, &fund);
    (env, client, token)
}

#[test]
fn joining_approves_and_issues_once() {
    let (env, fund, token) = setup();
    let who = Address::generate(&env);
    fund.join(&who);
    fund.join(&who);
    assert!(StellarAssetClient::new(&env, &token).authorized(&who));
    assert_eq!(TokenClient::new(&env, &token).balance(&who), GRANT);
}

#[test]
fn a_frozen_account_cannot_rejoin() {
    let (env, fund, token) = setup();
    let who = Address::generate(&env);
    fund.join(&who);
    fund.set_frozen(&who, &true);
    assert_eq!(fund.try_join(&who), Err(Ok(Error::Frozen)));
    assert!(!StellarAssetClient::new(&env, &token).authorized(&who));
    fund.set_frozen(&who, &false);
    assert!(StellarAssetClient::new(&env, &token).authorized(&who));
}

#[test]
fn the_manager_can_take_tokens_back() {
    let (env, fund, token) = setup();
    let who = Address::generate(&env);
    fund.join(&who);
    fund.clawback(&who, &100);
    assert_eq!(TokenClient::new(&env, &token).balance(&who), GRANT - 100);
}

#[test]
fn nobody_else_can_act_as_the_manager() {
    let (env, fund, _) = setup();
    let who = Address::generate(&env);
    fund.join(&who);
    env.set_auths(&[]);
    assert!(fund.try_set_frozen(&who, &true).is_err());
    assert!(fund.try_clawback(&who, &1).is_err());
    assert!(fund.try_set_manager(&who).is_err());
}

#[test]
fn admitting_issues_nothing() {
    let (env, fund, token) = setup();
    let who = Address::generate(&env);
    fund.admit(&who);
    assert!(StellarAssetClient::new(&env, &token).authorized(&who));
    assert_eq!(TokenClient::new(&env, &token).balance(&who), 0);
}
