//! The fund company of the test fund on testnet.
//!
//! It is the admin of the fund's Stellar asset. Anyone can ask to be admitted,
//! so people can try the market without the app holding an issuer key. Its
//! manager can freeze an account or take tokens back, as a regulated fund can.
//! It is not part of the lending protocol: a real fund brings its own issuer.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token::StellarAssetClient, Address, Env,
};

/// Given once to each account that joins: 1,000 units of a 7-decimal asset.
pub const GRANT: i128 = 1_000 * 10_000_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    Frozen = 201,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Manager,
    Token,
    Joined(Address),
    Frozen(Address),
}

#[contract]
pub struct TestFund;

#[contractimpl]
impl TestFund {
    pub fn __constructor(env: Env, manager: Address, token: Address) {
        env.storage().instance().set(&Key::Manager, &manager);
        env.storage().instance().set(&Key::Token, &token);
    }

    /// Approves `who` to hold the fund. A classic account needs its trustline
    /// first.
    pub fn admit(env: Env, who: Address) -> Result<(), Error> {
        if env.storage().persistent().has(&Key::Frozen(who.clone())) {
            return Err(Error::Frozen);
        }
        asset(&env).set_authorized(&who, &true);
        Ok(())
    }

    /// Admits `who` and issues the test grant, once per account.
    pub fn join(env: Env, who: Address) -> Result<(), Error> {
        Self::admit(env.clone(), who.clone())?;
        let joined = Key::Joined(who.clone());
        if !env.storage().persistent().has(&joined) {
            asset(&env).mint(&who, &GRANT);
            keep(&env, &joined);
        }
        Ok(())
    }

    pub fn set_frozen(env: Env, who: Address, frozen: bool) {
        manager(&env).require_auth();
        let key = Key::Frozen(who.clone());
        if frozen {
            keep(&env, &key);
        } else {
            env.storage().persistent().remove(&key);
        }
        asset(&env).set_authorized(&who, &!frozen);
    }

    pub fn clawback(env: Env, who: Address, amount: i128) {
        manager(&env).require_auth();
        asset(&env).clawback(&who, &amount);
    }

    pub fn set_manager(env: Env, new: Address) {
        manager(&env).require_auth();
        env.storage().instance().set(&Key::Manager, &new);
    }

    pub fn manager(env: Env) -> Address {
        manager(&env)
    }
}

fn manager(env: &Env) -> Address {
    env.storage().instance().get(&Key::Manager).unwrap()
}

fn asset(env: &Env) -> StellarAssetClient<'_> {
    let token: Address = env.storage().instance().get(&Key::Token).unwrap();
    StellarAssetClient::new(env, &token)
}

fn keep(env: &Env, key: &Key) {
    let max = env.storage().max_ttl();
    env.storage().persistent().set(key, &true);
    env.storage().persistent().extend_ttl(key, max / 2, max);
    env.storage().instance().extend_ttl(max / 2, max);
}

#[cfg(test)]
mod test;
