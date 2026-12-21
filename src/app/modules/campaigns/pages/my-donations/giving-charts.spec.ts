import { editAmount, pastedAmount, caretAt } from './donor-amount';
import { distribution, paymentCharts } from './giving-charts';

describe('R4 donor amounts', () => {
  it('formats while preserving zeros, cents, decimal edits and empty input', () => {
    expect(editAmount('1250')).toEqual({text:'1,250', cents:125000});
    expect(editAmount('12450.50')).toEqual({text:'12,450.50', cents:1245050});
    expect(editAmount('0.')).toEqual({text:'0.', cents:0});
    expect(editAmount('')).toEqual({text:'', cents:null});
    expect(editAmount('1000000.00')?.cents).toBe(100000000);
  });
  it('rejects malformed groups, exponent, signs and rounding', () => {
    expect(pastedAmount(' 12,450.50 ')).toBe('12450.50');
    for (const s of ['12,45','1,,250','1,25,000','1e3','25a','-5','1.555','-1.25','1.2.3']) {
      expect(pastedAmount(s)).toBeNull();
      expect(editAmount(s)).toBeNull();
    }
    expect(editAmount('1000000.01')).toBeNull();
  });
  it('accounts for separators before the cursor', () => {
    expect(caretAt('1,250', 2)).toBe(3);
    expect(caretAt('12,450.50', 8)).toBe(9);
  });
});

describe('R4 summaries', () => {
  const now = new Date(2026, 1, 14);
  const rows = [
    {completed_at:'2025-09-09',currency:'ILS',amount:'10.05'},
    {completed_at:'2026-02-08',currency:'ILS',amount:'0.50'},
    {completed_at:'2026-02-09',currency:'USD',amount:'500'},
    {completed_at:'2025-08-01',currency:'ILS',amount:'99'},
  ];
  it('keeps a six-month window across years and separate annual currency totals', () => {
    const result = paymentCharts(rows, 'ILS', now);
    expect(result.months.map(m=>m.cents)).toEqual([1005,0,0,0,0,50]);
    expect(result.annual?.total).toBe(50);
    expect(result.classified).toBeFalse();
    expect(paymentCharts(rows,'USD',now).annual?.total).toBe(50000);
  });
  it('distinguishes old history, incomplete data and zero budgets', () => {
    expect(paymentCharts(rows.slice(3),'ILS',now).peak).toBe(0);
    expect(paymentCharts([{...rows[0],completed_at:null}],'ILS',now).incomplete).toBeTrue();
    expect(distribution([])).toBeNull();
    expect(distribution([{label:'a',cents:100},{label:'b',cents:-1}])).toBeNull();
  });
  it('shows allocations, counted commitments and remainder once', () => {
    const data = distribution([25,30,45].map(cents => ({label:String(cents),cents})));
    expect(data?.total).toBe(100);
    expect(data?.slices.map(s=>s.percent)).toEqual([25,30,45]);
  });
});
