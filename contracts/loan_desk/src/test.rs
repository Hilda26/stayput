extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, IssuerFlags, Ledger as _};

/// The compiled lien account, so these tests run the real code.
/// Run `stellar contract build` before `cargo test`.
mod lien {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/lien_account.wasm");
}

const MINTED: i128 = 1_000;
const COLLATERAL: i128 = 800;
const BID: i128 = 900;
const FEE: i128 = 5;
const PRINCIPAL: i128 = 800;
const REPAYMENT: i128 = 820;
const TERM: u64 = 3_600;
const MAX_TERM: u64 = 86_400;
const FUNDS: i128 = 10_000;

struct Setup {
    env: Env,
    desk: Address,
    bill: Address,
    cash: Address,
    lender: Address,
    bidder: Address,
}

fn asset(env: &Env, flags: &[IssuerFlags]) -> Address {
    let asset = env.register_stellar_asset_contract_v2(Address::generate(env));
    for flag in flags {
        asset.issuer().set_flag(*flag);
    }
    asset.address()
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    let bill = asset(
        &env,
        &[
            IssuerFlags::RequiredFlag,
            IssuerFlags::RevocableFlag,
            IssuerFlags::ClawbackEnabledFlag,
        ],
    );
    let cash = asset(&env, &[IssuerFlags::RevocableFlag]);
    let wasm = env.deployer().upload_contract_wasm(lien::WASM);
    let desk = env.register(LoanDesk, (cash.clone(), wasm));
    let lender = Address::generate(&env);
    let bidder = Address::generate(&env);
    let s = Setup {
        env,
        desk,
        bill,
        cash,
        lender,
        bidder,
    };
    s.approve(&s.bidder, true);
    s.mint_cash(&s.lender, FUNDS);
    s.mint_cash(&s.bidder, FUNDS);
    s
}

impl Setup {
    fn desk(&self) -> LoanDeskClient<'_> {
        LoanDeskClient::new(&self.env, &self.desk)
    }
    fn approve(&self, who: &Address, yes: bool) {
        StellarAssetClient::new(&self.env, &self.bill).set_authorized(who, &yes);
    }
    fn mint_cash(&self, who: &Address, amount: i128) {
        StellarAssetClient::new(&self.env, &self.cash).mint(who, &amount);
    }
    fn clawback(&self, who: &Address, amount: i128) {
        StellarAssetClient::new(&self.env, &self.bill).clawback(who, &amount);
    }
    fn bills(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.bill).balance(who)
    }
    fn cash_of(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.cash).balance(who)
    }
    fn lien(&self, account: &Address) -> i128 {
        lien::Client::new(&self.env, account).lien(&self.bill)
    }
    fn borrower(&self, n: u8) -> Address {
        let owner = BytesN::from_array(&self.env, &[n; 32]);
        let account = self
            .desk()
            .create_account(&owner, &BytesN::from_array(&self.env, &[0; 32]));
        self.approve(&account, true);
        StellarAssetClient::new(&self.env, &self.bill).mint(&account, &MINTED);
        account
    }
    fn bid(&self) -> u64 {
        self.desk()
            .post_bid(&self.bidder, &self.bill, &COLLATERAL, &BID, &FEE, &MAX_TERM)
    }
    fn offer(&self) -> u64 {
        self.desk()
            .post_offer(&self.lender, &self.bill, &PRINCIPAL, &REPAYMENT, &TERM)
    }
    fn open(&self, borrower: &Address) -> u64 {
        let (offer, bid) = (self.offer(), self.bid());
        self.desk().open(borrower, &offer, &bid)
    }
    fn pass_due(&self) {
        self.env.ledger().with_mut(|l| l.timestamp += TERM + 1);
    }
}

#[test]
fn opening_locks_the_collateral_where_it_is() {
    let s = setup();
    let borrower = s.borrower(1);
    let id = s.open(&borrower);
    assert_eq!(s.bills(&borrower), MINTED);
    assert_eq!(s.lien(&borrower), COLLATERAL);
    assert_eq!(s.cash_of(&borrower), PRINCIPAL - FEE);
    assert_eq!(s.cash_of(&s.bidder), FUNDS - BID + FEE);
    assert_eq!(s.cash_of(&s.desk), BID);
    assert_eq!(s.desk().loan(&id).status, Status::Open);
    // A second loan on the same asset is refused.
    let (offer, bid) = (s.offer(), s.bid());
    assert_eq!(
        s.desk().try_open(&borrower, &offer, &bid),
        Err(Ok(Error::AlreadyLiened))
    );
}

#[test]
fn repaying_unlocks_and_returns_the_bid() {
    let s = setup();
    let borrower = s.borrower(1);
    let id = s.open(&borrower);
    s.mint_cash(&borrower, REPAYMENT - (PRINCIPAL - FEE));
    s.desk().repay(&id);
    assert_eq!(s.lien(&borrower), 0);
    assert_eq!(s.bills(&borrower), MINTED);
    assert_eq!(s.cash_of(&s.lender), FUNDS - PRINCIPAL + REPAYMENT);
    assert_eq!(s.cash_of(&s.bidder), FUNDS + FEE);
    assert_eq!(s.cash_of(&s.desk), 0);
    assert_eq!(s.desk().try_repay(&id), Err(Ok(Error::NotOpen)));
    assert_eq!(s.desk().try_settle(&id), Err(Ok(Error::NotOpen)));
}

#[test]
fn default_sells_to_the_bidder_and_returns_the_surplus() {
    let s = setup();
    let borrower = s.borrower(1);
    let id = s.open(&borrower);
    assert_eq!(s.desk().try_settle(&id), Err(Ok(Error::NotDue)));
    s.pass_due();
    s.desk().settle(&id);
    assert_eq!(s.bills(&s.bidder), COLLATERAL);
    assert_eq!(s.bills(&borrower), MINTED - COLLATERAL);
    assert_eq!(s.lien(&borrower), 0);
    assert_eq!(s.cash_of(&s.lender), FUNDS - PRINCIPAL + REPAYMENT);
    assert_eq!(s.cash_of(&borrower), PRINCIPAL - FEE + BID - REPAYMENT);
    assert_eq!(s.cash_of(&s.desk), 0);
    assert_eq!(s.desk().loan(&id).status, Status::Settled);
}

#[test]
fn bad_terms_are_refused() {
    let s = setup();
    let borrower = s.borrower(1);
    let desk = s.desk();
    let offer = s.offer();
    let post = |cash: i128, fee: i128, max_term: u64, token: &Address| {
        desk.post_bid(&s.bidder, token, &COLLATERAL, &cash, &fee, &max_term)
    };
    let low = post(REPAYMENT - 1, FEE, MAX_TERM, &s.bill);
    assert_eq!(
        desk.try_open(&borrower, &offer, &low),
        Err(Ok(Error::BidTooLow))
    );
    let short = post(BID, FEE, TERM - 1, &s.bill);
    assert_eq!(
        desk.try_open(&borrower, &offer, &short),
        Err(Ok(Error::TermTooLong))
    );
    let greedy = post(BID, PRINCIPAL, MAX_TERM, &s.bill);
    assert_eq!(
        desk.try_open(&borrower, &offer, &greedy),
        Err(Ok(Error::FeeTooHigh))
    );
    // The lender chooses the collateral, not the borrower.
    let other = post(BID, FEE, MAX_TERM, &asset(&s.env, &[]));
    assert_eq!(
        desk.try_open(&borrower, &offer, &other),
        Err(Ok(Error::TokenMismatch))
    );

    let bid = s.bid();
    s.approve(&s.bidder, false);
    assert_eq!(
        desk.try_open(&borrower, &offer, &bid),
        Err(Ok(Error::NotApproved))
    );
}

#[test]
fn an_account_the_desk_did_not_create_cannot_borrow() {
    let s = setup();
    // Real lien account code, but the borrower holds the lien themselves.
    let fake = s.env.register(
        lien::WASM,
        (
            BytesN::from_array(&s.env, &[3; 32]),
            Address::generate(&s.env),
        ),
    );
    s.approve(&fake, true);
    let (offer, bid) = (s.offer(), s.bid());
    assert_eq!(
        s.desk().try_open(&fake, &offer, &bid),
        Err(Ok(Error::NotOurAccount))
    );
}

#[test]
fn a_loan_larger_than_the_balance_is_refused() {
    let s = setup();
    let borrower = s.borrower(1);
    s.clawback(&borrower, MINTED - COLLATERAL + 1);
    let (offer, bid) = (s.offer(), s.bid());
    assert!(s.desk().try_open(&borrower, &offer, &bid).is_err());
    assert_eq!(s.lien(&borrower), 0);
}

#[test]
fn unused_bids_and_offers_can_be_cancelled_once() {
    let s = setup();
    let borrower = s.borrower(1);
    let (offer, bid) = (s.offer(), s.bid());
    s.desk().cancel_offer(&offer);
    s.desk().cancel_bid(&bid);
    assert_eq!(s.cash_of(&s.lender), FUNDS);
    assert_eq!(s.cash_of(&s.bidder), FUNDS);
    assert_eq!(s.desk().try_cancel_bid(&bid), Err(Ok(Error::NotFound)));
    assert_eq!(s.desk().try_cancel_offer(&offer), Err(Ok(Error::NotFound)));
    assert_eq!(
        s.desk().try_open(&borrower, &offer, &bid),
        Err(Ok(Error::NotFound))
    );
}

#[test]
fn a_clawback_hits_only_its_own_loan() {
    let s = setup();
    let (first, second) = (s.borrower(1), s.borrower(2));
    let first_id = s.open(&first);
    let second_id = s.open(&second);
    // Leaves 400 of the 800 locked.
    s.clawback(&first, 600);
    s.pass_due();
    s.desk().settle(&first_id);
    assert_eq!(s.bills(&s.bidder), 400);
    assert_eq!(s.lien(&first), 0);
    // Half the collateral, so half the bid; the rest goes back to the bidder.
    assert_eq!(s.cash_of(&s.lender), FUNDS - 2 * PRINCIPAL + BID / 2);
    assert_eq!(s.cash_of(&s.desk), BID);
    assert_eq!(s.lien(&second), COLLATERAL);
    s.desk().settle(&second_id);
    assert_eq!(s.bills(&s.bidder), 400 + COLLATERAL);
    assert_eq!(s.cash_of(&s.desk), 0);
}

#[test]
fn settlement_never_creates_or_loses_cash() {
    for clawed in [0, 1, 199, 200, 201, 333, 600, 999, 1_000] {
        let s = setup();
        let borrower = s.borrower(1);
        let id = s.open(&borrower);
        if clawed > 0 {
            s.clawback(&borrower, clawed);
        }
        s.pass_due();
        s.desk().settle(&id);
        let total = s.cash_of(&s.lender) + s.cash_of(&s.bidder) + s.cash_of(&borrower);
        assert_eq!(total, 2 * FUNDS, "clawed {clawed}");
        assert_eq!(s.cash_of(&s.desk), 0, "clawed {clawed}");
        assert_eq!(
            s.bills(&s.bidder),
            (MINTED - clawed).min(COLLATERAL),
            "clawed {clawed}"
        );
        assert_eq!(s.lien(&borrower), 0, "clawed {clawed}");
    }
}

#[test]
fn a_bidder_who_cannot_receive_does_not_stop_the_lender_being_paid() {
    let s = setup();
    let borrower = s.borrower(1);
    let id = s.open(&borrower);
    s.approve(&s.bidder, false);
    s.pass_due();
    s.desk().settle(&id);
    assert_eq!(s.cash_of(&s.lender), FUNDS - PRINCIPAL + REPAYMENT);
    assert_eq!(s.desk().loan(&id).status, Status::AwaitingDelivery);
    assert_eq!(s.lien(&borrower), COLLATERAL);
    assert!(s.desk().try_collect(&id).is_err());
    s.approve(&s.bidder, true);
    s.desk().collect(&id);
    assert_eq!(s.bills(&s.bidder), COLLATERAL);
    assert_eq!(s.lien(&borrower), 0);
    assert_eq!(s.desk().loan(&id).status, Status::Settled);
    assert_eq!(
        s.desk().try_collect(&id),
        Err(Ok(Error::NotAwaitingDelivery))
    );
}

#[test]
fn a_lender_who_cannot_receive_does_not_stop_repayment() {
    let s = setup();
    let borrower = s.borrower(1);
    let id = s.open(&borrower);
    s.mint_cash(&borrower, REPAYMENT);
    let cash_admin = StellarAssetClient::new(&s.env, &s.cash);
    cash_admin.set_authorized(&s.lender, &false);
    s.desk().repay(&id);
    assert_eq!(s.lien(&borrower), 0);
    assert_eq!(s.desk().owed(&s.lender), REPAYMENT);
    cash_admin.set_authorized(&s.lender, &true);
    s.desk().claim(&s.lender);
    assert_eq!(s.cash_of(&s.lender), FUNDS - PRINCIPAL + REPAYMENT);
    assert_eq!(s.cash_of(&s.desk), 0);
    assert_eq!(s.desk().try_claim(&s.lender), Err(Ok(Error::NothingOwed)));
}

#[test]
fn a_transfer_that_fails_anyway_is_held_for_later() {
    let s = setup();
    let borrower = s.borrower(1);
    let id = s.open(&borrower);
    // Both are approved, but their balances cannot grow, so the transfers fail.
    let bills = StellarAssetClient::new(&s.env, &s.bill);
    bills.mint(&s.bidder, &i128::MAX);
    s.mint_cash(&s.lender, i128::MAX - s.cash_of(&s.lender));
    s.pass_due();
    s.desk().settle(&id);
    assert_eq!(s.desk().loan(&id).status, Status::AwaitingDelivery);
    assert_eq!(s.desk().owed(&s.lender), REPAYMENT);
    // Once there is room again, both are delivered.
    TokenClient::new(&s.env, &s.bill).burn(&s.bidder, &i128::MAX);
    TokenClient::new(&s.env, &s.cash).burn(&s.lender, &i128::MAX);
    s.desk().collect(&id);
    s.desk().claim(&s.lender);
    assert_eq!(s.bills(&s.bidder), COLLATERAL);
    assert_eq!(s.cash_of(&s.lender), REPAYMENT);
}

#[test]
fn a_frozen_account_cannot_be_sold_but_can_still_repay() {
    let s = setup();
    let borrower = s.borrower(1);
    let id = s.open(&borrower);
    s.approve(&borrower, false);
    s.pass_due();
    assert_eq!(s.desk().try_settle(&id), Err(Ok(Error::Frozen)));
    s.mint_cash(&borrower, REPAYMENT);
    s.desk().repay(&id);
    assert_eq!(s.lien(&borrower), 0);
}

// The tests above let every signature through. Below, nobody signs anything, so
// whatever needs somebody's permission has to fail.

#[test]
fn nobody_can_act_for_the_lender_bidder_or_borrower() {
    let s = setup();
    let borrower = s.borrower(1);
    let (offer, bid) = (s.offer(), s.bid());
    s.env.set_auths(&[]);
    let desk = s.desk();
    assert!(desk
        .try_post_offer(&s.lender, &s.bill, &PRINCIPAL, &REPAYMENT, &TERM)
        .is_err());
    assert!(desk
        .try_post_bid(&s.bidder, &s.bill, &COLLATERAL, &BID, &FEE, &MAX_TERM)
        .is_err());
    assert!(desk.try_cancel_offer(&offer).is_err());
    assert!(desk.try_cancel_bid(&bid).is_err());
    assert!(desk.try_open(&borrower, &offer, &bid).is_err());
    assert_eq!(s.cash_of(&s.lender), FUNDS - PRINCIPAL);
    assert_eq!(s.cash_of(&s.bidder), FUNDS - BID);
    assert_eq!(s.lien(&borrower), 0);
}

#[test]
fn only_the_borrower_can_repay_but_anyone_can_settle() {
    let s = setup();
    let borrower = s.borrower(1);
    let id = s.open(&borrower);
    s.mint_cash(&borrower, REPAYMENT);
    s.pass_due();
    s.env.set_auths(&[]);
    assert!(s.desk().try_repay(&id).is_err());
    s.desk().settle(&id);
    assert_eq!(s.desk().loan(&id).status, Status::Settled);
    assert_eq!(s.bills(&s.bidder), COLLATERAL);
    assert_eq!(s.desk().try_settle(&id), Err(Ok(Error::NotOpen)));
}
