//! Loans against an asset that never leaves the borrower's own account.
//!
//! Two people put cash in ahead of time: a lender posts an offer, and a bidder
//! posts a standing bid for the collateral. A loan opens only when the bid's
//! escrowed cash covers the whole repayment, so default needs no price oracle
//! and no liquidation auction: the sale is already agreed and already funded.
//!
//! Rules this contract keeps:
//! - Collateral is only locked (never moved) until a default.
//! - Only accounts this desk created can borrow, so the lock is real.
//! - Nobody can block repayment or settlement by refusing to receive: whatever
//!   cannot be delivered is held for them to collect later. Callers should
//!   budget spare resources for that case (see `scripts/stellar.mjs`).
//! - No admin and no upgrade function.
//!
//! Limits: one loan per account and asset; while an issuer has the borrower's
//! account frozen, settlement waits; if the issuer claws collateral back, that
//! loan's lender bears the shortfall.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    token::{StellarAssetClient, TokenClient},
    Address, Bytes, BytesN, ContractExecutable, Env,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NotFound = 101,
    InvalidTerms = 102,
    NotOurAccount = 103,
    TokenMismatch = 104,
    BidTooLow = 105,
    TermTooLong = 106,
    FeeTooHigh = 107,
    AlreadyLiened = 108,
    NotApproved = 109,
    NotDue = 110,
    NotOpen = 111,
    Frozen = 112,
    NotAwaitingDelivery = 113,
    NothingOwed = 114,
}

/// A bidder's commitment to buy `quantity` of `token` for `cash`.
#[contracttype]
#[derive(Clone)]
pub struct Bid {
    pub bidder: Address,
    pub token: Address,
    pub quantity: i128,
    pub cash: i128,
    /// Paid to the bidder out of the principal when a loan uses this bid.
    pub fee: i128,
    /// Longest loan, in seconds, the bidder is willing to stand behind.
    pub max_term: u64,
}

/// A lender's cash, offered against one kind of collateral.
#[contracttype]
#[derive(Clone)]
pub struct Offer {
    pub lender: Address,
    pub token: Address,
    pub principal: i128,
    pub repayment: i128,
    pub term: u64,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    Open = 1,
    Repaid = 2,
    Settled = 3,
    /// Everyone has been paid; the bidder has yet to receive the collateral.
    AwaitingDelivery = 4,
}

#[contracttype]
#[derive(Clone)]
pub struct Loan {
    pub borrower: Address,
    pub lender: Address,
    pub bidder: Address,
    pub token: Address,
    pub quantity: i128,
    /// The bid's escrow.
    pub cash: i128,
    pub repayment: i128,
    /// Ledger time after which anyone may settle.
    pub due: u64,
    pub status: Status,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Cash,
    LienWasm,
    NextId,
    Account(Address),
    Bid(u64),
    Offer(u64),
    Loan(u64),
    Owed(Address),
}

#[contractevent]
pub struct LoanOpened {
    #[topic]
    pub loan_id: u64,
    pub borrower: Address,
    pub repayment: i128,
    pub due: u64,
}

#[contractevent]
pub struct LoanClosed {
    #[topic]
    pub loan_id: u64,
    pub status: Status,
    pub paid_to_lender: i128,
}

/// The part of the lien account the desk uses.
#[allow(dead_code)]
#[contractclient(name = "LienClient")]
trait Lien {
    fn lien(env: Env, token: Address) -> i128;
    fn place_lien(env: Env, token: Address, amount: i128);
    fn release(env: Env, token: Address, amount: i128);
    fn seize(env: Env, token: Address, to: Address, amount: i128);
}

#[contract]
pub struct LoanDesk;

#[contractimpl]
impl LoanDesk {
    pub fn __constructor(env: Env, cash: Address, lien_wasm: BytesN<32>) {
        env.storage().instance().set(&Key::Cash, &cash);
        env.storage().instance().set(&Key::LienWasm, &lien_wasm);
    }

    /// Deploys a lien account for `owner` with this desk as its lien holder.
    pub fn create_account(env: Env, owner: BytesN<32>, salt: BytesN<32>) -> Address {
        // Bind the address to the owner, so nobody can take it with another key.
        let mut seed: Bytes = owner.clone().into();
        seed.append(&salt.into());
        let wasm: BytesN<32> = env.storage().instance().get(&Key::LienWasm).unwrap();
        let account = env
            .deployer()
            .with_current_contract(env.crypto().sha256(&seed))
            .deploy_contract(
                ContractExecutable::Wasm(wasm),
                (owner, env.current_contract_address()),
            );
        save(&env, &Key::Account(account.clone()), &true);
        account
    }

    pub fn post_bid(
        env: Env,
        bidder: Address,
        token: Address,
        quantity: i128,
        cash: i128,
        fee: i128,
        max_term: u64,
    ) -> Result<u64, Error> {
        bidder.require_auth();
        if token == cash_token(&env)
            || quantity <= 0
            || cash <= 0
            || fee < 0
            || max_term == 0
            || cash.checked_mul(quantity).is_none()
        {
            return Err(Error::InvalidTerms);
        }
        escrow(&env, &bidder, cash);
        let id = next_id(&env);
        let bid = Bid {
            bidder,
            token,
            quantity,
            cash,
            fee,
            max_term,
        };
        save(&env, &Key::Bid(id), &bid);
        Ok(id)
    }

    pub fn cancel_bid(env: Env, bid_id: u64) -> Result<(), Error> {
        let bid: Bid = load(&env, &Key::Bid(bid_id))?;
        bid.bidder.require_auth();
        env.storage().persistent().remove(&Key::Bid(bid_id));
        pay(&env, &bid.bidder, bid.cash);
        Ok(())
    }

    pub fn post_offer(
        env: Env,
        lender: Address,
        token: Address,
        principal: i128,
        repayment: i128,
        term: u64,
    ) -> Result<u64, Error> {
        lender.require_auth();
        if token == cash_token(&env) || principal <= 0 || repayment < principal || term == 0 {
            return Err(Error::InvalidTerms);
        }
        escrow(&env, &lender, principal);
        let id = next_id(&env);
        let offer = Offer {
            lender,
            token,
            principal,
            repayment,
            term,
        };
        save(&env, &Key::Offer(id), &offer);
        Ok(id)
    }

    pub fn cancel_offer(env: Env, offer_id: u64) -> Result<(), Error> {
        let offer: Offer = load(&env, &Key::Offer(offer_id))?;
        offer.lender.require_auth();
        env.storage().persistent().remove(&Key::Offer(offer_id));
        pay(&env, &offer.lender, offer.principal);
        Ok(())
    }

    /// Locks the collateral and pays the borrower in one transaction.
    pub fn open(env: Env, borrower: Address, offer_id: u64, bid_id: u64) -> Result<u64, Error> {
        borrower.require_auth();
        if !env
            .storage()
            .persistent()
            .has(&Key::Account(borrower.clone()))
        {
            return Err(Error::NotOurAccount);
        }
        let offer: Offer = load(&env, &Key::Offer(offer_id))?;
        let bid: Bid = load(&env, &Key::Bid(bid_id))?;
        if offer.token != bid.token {
            return Err(Error::TokenMismatch);
        }
        if bid.cash < offer.repayment {
            return Err(Error::BidTooLow);
        }
        if offer.term > bid.max_term {
            return Err(Error::TermTooLong);
        }
        if bid.fee >= offer.principal {
            return Err(Error::FeeTooHigh);
        }
        if !approved(&env, &bid.token, &bid.bidder) || !approved(&env, &bid.token, &borrower) {
            return Err(Error::NotApproved);
        }
        let account = LienClient::new(&env, &borrower);
        // One loan per account and asset keeps every lock attributable.
        if account.lien(&bid.token) != 0 {
            return Err(Error::AlreadyLiened);
        }
        account.place_lien(&bid.token, &bid.quantity);

        env.storage().persistent().remove(&Key::Offer(offer_id));
        env.storage().persistent().remove(&Key::Bid(bid_id));
        let loan_id = next_id(&env);
        let due = env.ledger().timestamp().saturating_add(offer.term);
        let loan = Loan {
            borrower: borrower.clone(),
            lender: offer.lender,
            bidder: bid.bidder.clone(),
            token: bid.token,
            quantity: bid.quantity,
            cash: bid.cash,
            repayment: offer.repayment,
            due,
            status: Status::Open,
        };
        save(&env, &Key::Loan(loan_id), &loan);

        TokenClient::new(&env, &cash_token(&env)).transfer(
            &env.current_contract_address(),
            &borrower,
            &(offer.principal - bid.fee),
        );
        pay(&env, &bid.bidder, bid.fee);
        LoanOpened {
            loan_id,
            borrower,
            repayment: loan.repayment,
            due,
        }
        .publish(&env);
        Ok(loan_id)
    }

    /// Lifts the lock and returns the bidder's escrow. A late repayment is
    /// accepted until somebody settles.
    pub fn repay(env: Env, loan_id: u64) -> Result<(), Error> {
        let mut loan = open_loan(&env, loan_id)?;
        loan.borrower.require_auth();
        escrow(&env, &loan.borrower, loan.repayment);
        LienClient::new(&env, &loan.borrower).release(&loan.token, &loan.quantity);
        loan.status = Status::Repaid;
        close(&env, loan_id, &loan, loan.repayment);
        pay(&env, &loan.lender, loan.repayment);
        pay(&env, &loan.bidder, loan.cash);
        Ok(())
    }

    /// After the due time anyone may call this. The bidder buys the collateral
    /// with the escrowed cash: the lender is repaid and the rest goes to the
    /// borrower. If the issuer has clawed some back, the bidder pays only for
    /// what is left.
    pub fn settle(env: Env, loan_id: u64) -> Result<(), Error> {
        let mut loan = open_loan(&env, loan_id)?;
        if env.ledger().timestamp() <= loan.due {
            return Err(Error::NotDue);
        }
        // A frozen account cannot sell. The borrower can still repay.
        if !approved(&env, &loan.token, &loan.borrower) {
            return Err(Error::Frozen);
        }
        let held = release_missing(&env, &loan);
        // `post_bid` checked that cash * quantity fits.
        let proceeds = loan.cash * held / loan.quantity;
        let to_lender = proceeds.min(loan.repayment);
        let refund = loan.cash - proceeds;
        loan.quantity = held;

        // Ask before trying: a delivery that fails and is undone still costs
        // resources which a simulation does not count.
        let delivered = held == 0
            || (approved(&env, &loan.token, &loan.bidder)
                && matches!(
                    LienClient::new(&env, &loan.borrower).try_seize(
                        &loan.token,
                        &loan.bidder,
                        &held
                    ),
                    Ok(Ok(()))
                ));
        loan.status = if delivered {
            Status::Settled
        } else {
            Status::AwaitingDelivery
        };
        close(&env, loan_id, &loan, to_lender);
        pay(&env, &loan.lender, to_lender);
        pay(&env, &loan.borrower, proceeds - to_lender);
        pay(&env, &loan.bidder, refund);
        Ok(())
    }

    /// Delivers collateral the bidder could not receive at settlement.
    pub fn collect(env: Env, loan_id: u64) -> Result<(), Error> {
        let mut loan: Loan = load(&env, &Key::Loan(loan_id))?;
        if loan.status != Status::AwaitingDelivery {
            return Err(Error::NotAwaitingDelivery);
        }
        if !approved(&env, &loan.token, &loan.borrower) {
            return Err(Error::Frozen);
        }
        let held = release_missing(&env, &loan);
        if held > 0 {
            LienClient::new(&env, &loan.borrower).seize(&loan.token, &loan.bidder, &held);
        }
        loan.quantity = held;
        loan.status = Status::Settled;
        save(&env, &Key::Loan(loan_id), &loan);
        Ok(())
    }

    /// Pays out cash that could not be delivered earlier.
    pub fn claim(env: Env, to: Address) -> Result<(), Error> {
        let key = Key::Owed(to.clone());
        let amount: i128 = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NothingOwed)?;
        env.storage().persistent().remove(&key);
        TokenClient::new(&env, &cash_token(&env)).transfer(
            &env.current_contract_address(),
            &to,
            &amount,
        );
        Ok(())
    }

    pub fn bid(env: Env, bid_id: u64) -> Result<Bid, Error> {
        load(&env, &Key::Bid(bid_id))
    }

    pub fn offer(env: Env, offer_id: u64) -> Result<Offer, Error> {
        load(&env, &Key::Offer(offer_id))
    }

    pub fn loan(env: Env, loan_id: u64) -> Result<Loan, Error> {
        load(&env, &Key::Loan(loan_id))
    }

    pub fn owed(env: Env, to: Address) -> i128 {
        env.storage().persistent().get(&Key::Owed(to)).unwrap_or(0)
    }
}

fn cash_token(env: &Env) -> Address {
    env.storage().instance().get(&Key::Cash).unwrap()
}

fn save<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key, value: &V) {
    let max = env.storage().max_ttl();
    env.storage().persistent().set(key, value);
    env.storage().persistent().extend_ttl(key, max / 2, max);
    env.storage().instance().extend_ttl(max / 2, max);
}

fn load<V: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(
    env: &Env,
    key: &Key,
) -> Result<V, Error> {
    env.storage().persistent().get(key).ok_or(Error::NotFound)
}

fn next_id(env: &Env) -> u64 {
    let id: u64 = env.storage().instance().get(&Key::NextId).unwrap_or(1);
    env.storage().instance().set(&Key::NextId, &(id + 1));
    id
}

fn open_loan(env: &Env, loan_id: u64) -> Result<Loan, Error> {
    let loan: Loan = load(env, &Key::Loan(loan_id))?;
    if loan.status != Status::Open {
        return Err(Error::NotOpen);
    }
    Ok(loan)
}

fn close(env: &Env, loan_id: u64, loan: &Loan, paid_to_lender: i128) {
    save(env, &Key::Loan(loan_id), loan);
    LoanClosed {
        loan_id,
        status: loan.status,
        paid_to_lender,
    }
    .publish(env);
}

/// Whether the asset's issuer currently lets `who` hold it.
fn approved(env: &Env, token: &Address, who: &Address) -> bool {
    matches!(
        StellarAssetClient::new(env, token).try_authorized(who),
        Ok(Ok(true))
    )
}

/// Unlocks whatever has been clawed back and returns what is still there.
fn release_missing(env: &Env, loan: &Loan) -> i128 {
    let held = TokenClient::new(env, &loan.token)
        .balance(&loan.borrower)
        .min(loan.quantity);
    if held < loan.quantity {
        LienClient::new(env, &loan.borrower).release(&loan.token, &(loan.quantity - held));
    }
    held
}

fn escrow(env: &Env, from: &Address, amount: i128) {
    TokenClient::new(env, &cash_token(env)).transfer(
        from,
        &env.current_contract_address(),
        &amount,
    );
}

/// Sends cash, or records it for `claim` if the recipient cannot receive it.
fn pay(env: &Env, to: &Address, amount: i128) {
    if amount == 0 {
        return;
    }
    let cash = cash_token(env);
    let sent = approved(env, &cash, to)
        && matches!(
            TokenClient::new(env, &cash).try_transfer(&env.current_contract_address(), to, &amount),
            Ok(Ok(()))
        );
    if !sent {
        let key = Key::Owed(to.clone());
        let owed: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        save(env, &key, &(owed + amount));
    }
}

#[cfg(test)]
mod test;
