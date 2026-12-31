import { useState } from 'react';
import { ArrowRight, CheckSquare, Landmark } from 'lucide-react';
import { useApp } from '../../state/AppContext';

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD', 'JPY'];

export function OnboardingWizard() {
  const { settings, updateSettings, setActiveTab, openQuickAdd } = useApp();
  const [step, setStep] = useState(0);
  const [currency, setCurrency] = useState(settings.defaultCurrency || 'INR');

  const finish = async (action?: 'task' | 'money') => {
    await updateSettings({
      defaultCurrency: currency,
      onboardingCompleted: true,
    });
    if (action === 'task') {
      setActiveTab('today');
      openQuickAdd('task');
    } else if (action === 'money') {
      setActiveTab('money');
    } else {
      setActiveTab('today');
    }
  };

  return (
    <div className="vault-gate">
      <div className="vault-card" style={{ maxWidth: 460, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span className="serif-heading" style={{ fontSize: '1.35rem', color: 'var(--text-primary)' }}>
            MAX
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ minHeight: 44 }}
            onClick={() => void finish()}
          >
            Skip
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6 }} aria-label={`Step ${step + 1} of 2`}>
          <div style={{ flex: 1, height: 3, borderRadius: 999, background: 'var(--terracotta)' }} />
          <div
            style={{
              flex: 1,
              height: 3,
              borderRadius: 999,
              background: step === 1 ? 'var(--terracotta)' : 'var(--border-strong)',
              transition: 'background-color 180ms ease',
            }}
          />
        </div>

        {step === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <h1 className="serif-heading" style={{ fontSize: '1.85rem', lineHeight: 1.2 }}>
                Your calm daily space
              </h1>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginTop: 8, lineHeight: 1.55 }}>
                Tasks, money, notes, and journal in one simple place. Everything stays on your device.
              </p>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="onboard-currency">
                Your currency
              </label>
              <select
                id="onboard-currency"
                className="select"
                style={{ minHeight: 44 }}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              style={{ minHeight: 48, width: '100%' }}
              onClick={() => setStep(1)}
            >
              <span>Continue</span>
              <ArrowRight size={16} strokeWidth={1.75} />
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <h1 className="serif-heading" style={{ fontSize: '1.85rem', lineHeight: 1.2 }}>
                Start with one thing
              </h1>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginTop: 8, lineHeight: 1.55 }}>
                Pick your first step — you can use the bottom bar anytime to add tasks or expenses.
              </p>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              style={{ minHeight: 48, width: '100%', justifyContent: 'center' }}
              onClick={() => void finish('task')}
            >
              <CheckSquare size={17} strokeWidth={1.5} />
              <span>Add your first task</span>
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: 48, width: '100%', justifyContent: 'center' }}
              onClick={() => void finish('money')}
            >
              <Landmark size={17} strokeWidth={1.5} />
              <span>Set up a money account</span>
            </button>

            <button
              type="button"
              className="btn btn-ghost"
              style={{ minHeight: 44, width: '100%' }}
              onClick={() => void finish()}
            >
              Go straight to Today
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
