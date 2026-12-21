import { Component, EventEmitter, Input, Output } from '@angular/core';
import { caretAt, editAmount, pastedAmount } from './donor-amount';

@Component({
  selector: 'app-donor-amount',
  standalone: true,
  template: `<label>
    <input #field data-form-style="custom" type="text" inputmode="decimal" placeholder="0" autocomplete="off" dir="ltr"
      [attr.aria-label]="label" [value]="display" (focus)="field.select()"
      (beforeinput)="before($event, field)" (input)="update(field)"
      (paste)="paste($event, field)" (drop)="$event.preventDefault()">
    <span aria-hidden="true">₪</span>
  </label>`,
  styles: [`
    :host { display:block; min-width:0; width:100%; }
    label { display:block; position:relative; margin:0; padding:0; }
    label input[type="text"] {
      box-sizing:border-box; appearance:none; width:100%; min-width:0; height:44px; margin:0;
      padding:0 12px 0 36px; background:#fff; border:1px solid #c7d4ca; border-radius:6px;
      outline:none; box-shadow:none; line-height:normal; font-family:inherit;
      font-size:16px; font-weight:600; text-align:right; direction:ltr; color:#214b3d;
      font-variant-numeric:tabular-nums;
    }
    label input[type="text"]:focus { border-color:#287868; box-shadow:0 0 0 2px #28786820; }
    input::placeholder { color:#929e96; font-weight:400; }
    span { position:absolute; left:12px; top:50%; transform:translateY(-50%);
      font-size:14px; line-height:1; color:#597163; pointer-events:none; }
    @media(max-width:600px) {
      :host(.compact) label input[type="text"] { padding:0 8px 0 26px; font-size:14px; }
      :host(.compact) span { left:8px; font-size:12px; }
    }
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
    this.display = !value ? '' : new Intl.NumberFormat('en-US', {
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
