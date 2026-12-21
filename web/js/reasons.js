// Plain words for every error the contracts and the Stellar asset can raise.
export const REASONS = {
  // The lien account
  1: "That token is locked for your loan.",
  2: "This account never lets anyone else spend for it.",
  3: "This account does not sign that kind of call.",
  4: "That amount is not valid.",
  5: "Only tokens above the locked amount can leave.",
  // Stellar asset contracts
  10: "The account does not hold enough.",
  11: "The fund company has not approved that account.",
  13: "That wallet is not set up to hold this token yet.",
  // The loan desk
  101: "That is no longer there. Someone may have just taken it.",
  102: "Those terms do not add up.",
  103: "Only a Stayput account can borrow.",
  104: "The offer and the bid are for different tokens.",
  105: "The buyer's cash does not cover the repayment.",
  106: "The buyer will not stand behind a loan that long.",
  107: "The buyer's fee is larger than the loan.",
  108: "These tokens already back a loan.",
  109: "The fund company has not approved that account.",
  110: "This loan is not overdue yet.",
  111: "This loan is already closed.",
  112: "The fund company has frozen this account, so the sale waits.",
  113: "Nothing is waiting to be delivered for this loan.",
  114: "Nothing is waiting to be collected.",
  // The test fund
  201: "The fund company has frozen this account.",
};

export const reason = (codes) => REASONS[codes[0]] ?? "The network refused it.";
