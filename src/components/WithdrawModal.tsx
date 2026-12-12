import { useEffect, useState } from 'react';
import { DollarSign, Send, X } from 'lucide-react';
import {
  DEFAULT_RATES,
  getPayoutSettings,
  getUserDiamonds,
  MonetizationRates,
  PayoutMethodType,
  savePayoutSettings,
  submitCreatorWithdrawal,
  subscribeLiveMonetizationRates,
} from '../services/monetizationService';
import { validatePayoutDetails } from '../utils/monetizationHelpers';
import { UserProfile } from '../types';

interface WithdrawModalProps {
  currentUser: UserProfile;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function WithdrawModal({
  currentUser,
  onClose,
  onNotify,
}: WithdrawModalProps) {
  const [rates, setRates] = useState<MonetizationRates>(DEFAULT_RATES);
  const [diamonds, setDiamonds] = useState(() => getUserDiamonds(currentUser));
  const initialSettings = getPayoutSettings(currentUser.uid, currentUser.displayName);

  const [method, setMethod] = useState<PayoutMethodType>(initialSettings.method);
  const [accountName, setAccountName] = useState(initialSettings.accountHolderName);
  const [accountNumber, setAccountNumber] = useState(initialSettings.accountNumber);
  const [bankName, setBankName] = useState(initialSettings.bankName);
  const [paypalEmail, setPaypalEmail] = useState(initialSettings.paypalEmail);
  const [payoneerEmail, setPayoneerEmail] = useState(initialSettings.payoneerEmail);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setDiamonds(getUserDiamonds(currentUser));
  }, [currentUser.diamondsBalance]);

  useEffect(() => {
    return subscribeLiveMonetizationRates(setRates);
  }, []);

  const usdEquivalent = Number((diamonds * rates.diamondUsdValue).toFixed(2));
  const lkrEquivalent = Number((usdEquivalent * rates.usdToLkrRate).toFixed(2));

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    const holder = accountName.trim() || currentUser.displayName;
    const validation = validatePayoutDetails({
      method,
      accountHolderName: holder,
      bankName,
      accountNumber,
      paypalEmail,
      payoneerEmail,
    });
    if (!validation.ok) {
      onNotify(validation.error || 'Please check your payout details.');
      return;
    }

    savePayoutSettings(currentUser.uid, {
      method,
      accountHolderName: holder,
      bankName,
      branchOrSwift: initialSettings.branchOrSwift,
      accountNumber: accountNumber.trim(),
      paypalEmail: paypalEmail.trim(),
      payoneerEmail: payoneerEmail.trim(),
    });

    setSubmitting(true);
    try {
      const result = await submitCreatorWithdrawal({
        user: currentUser,
        amountDiamonds: diamonds,
        method: validation.methodLabel,
        destinationLabel: validation.destinationLabel,
        accountHolderName: holder,
        rates,
      });

      if (!result.ok || !result.record) {
        onNotify(result.error || 'Unable to submit withdrawal.');
        return;
      }

      setDiamonds(result.remainingDiamonds ?? 0);
      onNotify(
        `Payout request for LKR ${result.record.amountLkr.toLocaleString()} ($${result.record.amountUsd.toFixed(
          2
        )}) submitted!`
      );
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#141418] border border-white/10 rounded-2xl p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-emerald-400" />
            <h3 className="font-display text-base font-bold text-white">Withdraw Creator Earnings</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-black border border-white/10 rounded-xl p-4 space-y-1">
          <p className="text-xs text-[#A1A1AA]">Available Creator Balance</p>
          <p className="text-2xl font-bold text-emerald-400 tabular-nums">
            {diamonds.toLocaleString()} Diamonds{' '}
            <span className="text-sm font-normal text-white">
              ≈ ${usdEquivalent.toFixed(2)} / LKR {lkrEquivalent.toLocaleString()}
            </span>
          </p>
          <p className="text-[11px] text-[#A1A1AA]">
            Minimum threshold: {rates.minWithdrawDiamonds} Diamonds
          </p>
        </div>

        <form onSubmit={handleWithdraw} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#A1A1AA]">Payout Method</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'sri_lanka_bank', label: 'SL Bank' },
                { id: 'paypal', label: 'PayPal' },
                { id: 'payoneer', label: 'Payoneer' },
                { id: 'international_bank', label: 'Bank' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMethod(m.id as PayoutMethodType)}
                  className={`min-h-[38px] px-2 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    method === m.id
                      ? 'bg-[#FE2C55] border-[#FE2C55] text-white'
                      : 'bg-black border-white/10 text-[#A1A1AA]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#A1A1AA]">Account Holder Name</label>
            <input
              type="text"
              required
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
            />
          </div>

          {method !== 'payoneer' && method !== 'paypal' && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#A1A1AA]">Select Bank</label>
              <select
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
              >
                <option value="Commercial Bank of Ceylon">Commercial Bank of Ceylon</option>
                <option value="Hatton National Bank">Hatton National Bank (HNB)</option>
                <option value="Sampath Bank">Sampath Bank</option>
                <option value="Bank of Ceylon">Bank of Ceylon (BOC)</option>
                <option value="People's Bank">People&apos;s Bank</option>
                <option value="Other International Bank">Other International Bank</option>
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#A1A1AA]">
              {method === 'paypal'
                ? 'PayPal Email'
                : method === 'payoneer'
                ? 'Payoneer Email'
                : 'Bank Account Number'}
            </label>
            <input
              type={method === 'paypal' || method === 'payoneer' ? 'email' : 'text'}
              required
              value={
                method === 'paypal'
                  ? paypalEmail
                  : method === 'payoneer'
                  ? payoneerEmail
                  : accountNumber
              }
              onChange={(e) => {
                if (method === 'paypal') setPaypalEmail(e.target.value);
                else if (method === 'payoneer') setPayoneerEmail(e.target.value);
                else setAccountNumber(e.target.value);
              }}
              placeholder={
                method === 'paypal'
                  ? 'paypal-account@example.com'
                  : method === 'payoneer'
                  ? 'name@example.com'
                  : 'Enter bank account number'
              }
              className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || diamonds < rates.minWithdrawDiamonds}
            className="w-full min-h-[46px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-lg"
          >
            <Send className="w-4 h-4" />
            <span>
              {submitting
                ? 'Submitting Payout...'
                : `Request Payout ($${usdEquivalent.toFixed(2)} / LKR ${lkrEquivalent.toLocaleString()})`}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
