import { Component, EventEmitter, Input, Output } from '@angular/core';
import { caretAt, editAmount, pastedAmount } from './donor-amount';

@Component({
  selector: 'app-donor-amount',
  standalone: true,
  template: `<label>
    <input #field type="text" inputmode="decimal" autocomplete="off" dir="ltr"
      [attr.aria-label]="label" [value]="display" (focus)="field.select()"
      (beforeinput)="before($event, field)" (input)="update(field)"
      (paste)="paste($event, field)" (drop)="$event.preventDefault()">
    <span aria-hidden="true">₪</span>
  </label>`,
  styles: [`
    :host { display:block; min-width:0; }
    label { display:flex; gap:5px; align-items:center; background:white; color:#214e40;
      border:1px solid #b8cec0; border-radius:7px; padding:8px; }
    label:focus-within { outline:2px solid #7660bd; outline-offset:2px; }
    input { font:inherit; font-weight:600; font-size:16px; font-variant-numeric:tabular-nums;
      text-align:right; width:100%; min-width:0; border:0; padding:0; outline:none; color:inherit; }
  `],
})
export class DonorAmountComponent {
  @Input({required:true}) label = '';
  @Output() centsChange = new EventEmitter<number | null>();
  display = '';
  private current: number | null = null;
  private previous = 0;

  @Input() set cents(value: number | null) {
    if (this.current === value) return;
    this.current = value;
    this.display = value === null ? '' : new Intl.NumberFormat('en-US', {
      minimumFractionDigits: value % 100 ? 2 : 0,
    }).format(value / 100);
  }

  before(event: Event, field: HTMLInputElement) {
    const input = event as InputEvent;
    const start = field.selectionStart ?? 0;
    this.previous = start;
    if (input.data && !/^[0-9.]+$/.test(input.data)) event.preventDefault();
    if (start !== field.selectionEnd) return;
    // Skip generated grouping separators when deleting in either direction.
    if (input.inputType === 'deleteContentBackward' && field.value[start - 1] === ',')
      field.setSelectionRange(start - 2, start);
    if (input.inputType === 'deleteContentForward' && field.value[start] === ',')
      field.setSelectionRange(start, start + 2);
  }

  paste(event: ClipboardEvent, field: HTMLInputElement) {
    event.preventDefault();
    const value = pastedAmount(event.clipboardData?.getData('text') ?? '');
    if (value === null) return;
    this.previous = field.selectionStart ?? 0;
    field.setRangeText(value, this.previous, field.selectionEnd ?? this.previous, 'end');
    this.update(field);
  }

  update(field: HTMLInputElement) {
    const clean = field.value.replace(/,/g, '');
    const next = editAmount(clean);
    let position = this.previous;
    if (next) {
      const before = field.value.slice(0, field.selectionStart ?? 0).replace(/,/g, '');
      position = caretAt(next.text, before.length - (clean.length - next.text.replace(/,/g, '').length));
      this.display = next.text;
      this.current = next.cents;
      this.centsChange.emit(this.current);
    }
    field.value = this.display;
    field.setSelectionRange(position, position);
  }
}
