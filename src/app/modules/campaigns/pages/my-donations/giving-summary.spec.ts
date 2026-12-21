import { activeMonthlySummary, paidDonations, summarize } from './giving-summary';

describe('Personal giving summary', () => {
  it('keeps one paid row per donation even with several receipts', () => {
    const paid = { id: '1', status: 'paid' };
    expect(paidDonations([{ id: '2', status: 'pending' }, paid, paid, { id: '3', status: 'failed' }])).toEqual([paid]);
  });

  it('separates currencies and adds cents exactly', () => {
    expect(summarize([
      { currency: 'ILS', amount: '1.20' }, { currency: 'ILS', amount: 0.1 }, { currency: 'USD', amount: '9.00' },
    ]).totals).toEqual([{ currency: 'ILS', cents: 130 }, { currency: 'USD', cents: 900 }]);
  });

  it('distinguishes missing information from no activity', () => {
    expect(summarize([])).toEqual({ incomplete: false, totals: [] });
    expect(summarize([{ amount: 5 }, { currency: 'ILS', amount: '1.234' }])).toEqual({ incomplete: true, totals: [] });
  });

  it('counts only active instructions in monthly commitments', () => {
    const rows = ['active', 'paused', 'cancelled', 'completed', 'pending_creation', 'creation_failed']
      .map(status => ({ status, amount: '2.50', currency: 'EUR' }));
    expect(activeMonthlySummary(rows).totals).toEqual([{ currency: 'EUR', cents: 250 }]);
  });
});
