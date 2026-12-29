//! A smart account that can hold a lien on its own tokens.
//!
//! The collateral never leaves this account. While a token is liened, the owner's
//! signature cannot authorise any call on that token; only `withdraw` (surplus
//! above the lien) and the desk's `seize` can move it. The account never grants
//! an allowance, so no earlier approval can be used to drain it later.
#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    token, Address, BytesN, Env, Symbol, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    TokenIsLiened = 1,
    NoAllowances = 2,
    NotAllowed = 3,
    InvalidAmount = 4,
    BelowLien = 5,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Owner,
    Desk,
    Lien(Address),
}

#[contract]
pub struct LienAccount;

#[contractimpl]
impl LienAccount {
    pub fn __constructor(env: Env, owner: BytesN<32>, desk: Address) {
        env.storage().instance().set(&Key::Owner, &owner);
        env.storage().instance().set(&Key::Desk, &desk);
    }

    /// Amount of `token` currently under lien.
    pub fn lien(env: Env, token: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&Key::Lien(token))
            .unwrap_or(0)
    }

    /// Needs both the desk and the owner.
    pub fn place_lien(env: Env, token: Address, amount: i128) -> Result<(), Error> {
        desk(&env).require_auth();
        env.current_contract_address().require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let total = Self::lien(env.clone(), token.clone())
            .checked_add(amount)
            .ok_or(Error::InvalidAmount)?;
        if balance(&env, &token) < total {
            return Err(Error::BelowLien);
        }
        set_lien(&env, &token, total);
        Ok(())
    }

    /// The desk lifts a lien, for example after repayment.
    pub fn release(env: Env, token: Address, amount: i128) -> Result<(), Error> {
        desk(&env).require_auth();
        reduce_lien(&env, &token, amount)
    }

    /// The desk moves liened tokens out, for example after a default.
    pub fn seize(env: Env, token: Address, to: Address, amount: i128) -> Result<(), Error> {
        desk(&env).require_auth();
        reduce_lien(&env, &token, amount)?;
        token::Client::new(&env, &token).transfer(&env.current_contract_address(), &to, &amount);
        Ok(())
    }

    /// The owner moves whatever is above the lien.
    pub fn withdraw(env: Env, token: Address, to: Address, amount: i128) -> Result<(), Error> {
        env.current_contract_address().require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let free = balance(&env, &token) - Self::lien(env.clone(), token.clone());
        if amount > free {
            return Err(Error::BelowLien);
        }
        token::Client::new(&env, &token).transfer(&env.current_contract_address(), &to, &amount);
        Ok(())
    }
}

#[contractimpl]
impl CustomAccountInterface for LienAccount {
    type Signature = BytesN<64>;
    type Error = Error;

    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: BytesN<64>,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let owner: BytesN<32> = env.storage().instance().get(&Key::Owner).unwrap();
        env.crypto()
            .ed25519_verify(&owner, &signature_payload.into(), &signature);

        let me = env.current_contract_address();
        let approve = Symbol::new(&env, "approve");
        for context in auth_contexts.iter() {
            match context {
                Context::Contract(call) => {
                    if call.fn_name == approve {
                        return Err(Error::NoAllowances);
                    }
                    if call.contract != me && Self::lien(env.clone(), call.contract) > 0 {
                        return Err(Error::TokenIsLiened);
                    }
                }
                _ => return Err(Error::NotAllowed),
            }
        }
        Ok(())
    }
}

fn desk(env: &Env) -> Address {
    env.storage().instance().get(&Key::Desk).unwrap()
}

fn balance(env: &Env, token: &Address) -> i128 {
    token::Client::new(env, token).balance(&env.current_contract_address())
}

fn set_lien(env: &Env, token: &Address, amount: i128) {
    let key = Key::Lien(token.clone());
    env.storage().persistent().set(&key, &amount);
    let max = env.storage().max_ttl();
    env.storage().persistent().extend_ttl(&key, max / 2, max);
    env.storage().instance().extend_ttl(max / 2, max);
}

fn reduce_lien(env: &Env, token: &Address, amount: i128) -> Result<(), Error> {
    let current = LienAccount::lien(env.clone(), token.clone());
    if amount <= 0 || amount > current {
        return Err(Error::InvalidAmount);
    }
    set_lien(env, token, current - amount);
    Ok(())
}

#[cfg(test)]
mod test;
