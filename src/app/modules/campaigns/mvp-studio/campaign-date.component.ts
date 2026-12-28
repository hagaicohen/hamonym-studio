import { Component, EventEmitter, Input, Output } from '@angular/core';
import { HmIconComponent } from '../../../shared/ui/design-system/icon.component';
import { CALENDAR_MONTHS, isoDate, parseIsoDate } from '../simple-studio/vendor-v462/management/management-model.service';

@Component({
  standalone:true, selector:'ham-campaign-date', imports:[HmIconComponent],
  template:`
    <label>{{label}}
      <span class="entry">
        <input #field dir="ltr" [attr.aria-label]="label" placeholder="DD.MM.YYYY" maxlength="10"
          [value]="text" (input)="type(field.value)" (keydown.enter)="commit()" (blur)="commit()"
          [attr.aria-invalid]="invalid" />
        <button type="button" [attr.aria-expanded]="open" [attr.aria-label]="'לוח שנה '+label"
          (click)="toggle()"><app-icon name="calendar"/></button>
      </span>
    </label>
    @if(invalid){<small role="alert">יש להזין תאריך תקין בפורמט DD.MM.YYYY</small>}
    @if(open){
      <div class="calendar" dir="rtl" (keydown.escape)="open=false;field.focus()">
        <div class="head">
          <button type="button" aria-label="החודש הקודם" (click)="move(-1)">→</button>
          <strong aria-live="polite">{{months[month]}} {{year}}</strong>
          <button type="button" aria-label="החודש הבא" (click)="move(1)">←</button>
        </div>
        <div class="days">
          @for(day of weekdays;track day){<span>{{day}}</span>}
          @for(day of days;track day.iso){
            <button type="button" [style.grid-column-start]="$first?offset:null" [disabled]="!!min && day.iso<min"
              [attr.aria-label]="day.number+' '+months[month]+' '+year" [attr.aria-pressed]="value===day.iso"
              (click)="pick(day.iso)">{{day.number}}</button>
          }
        </div>
        <button type="button" (click)="pick('')">ניקוי תאריך</button>
      </div>
    }
  `,
  styles:[`
    :host,label{display:grid;gap:6px;min-width:0}label{font-weight:500}
    .entry,.head{display:flex;align-items:center;justify-content:space-between;gap:6px}
    .entry,.calendar{border:1px solid #cddae7;border-radius:10px;padding:3px;background:#fff}
    .entry:focus-within{border-color:#0064b8}
    input,button{font:inherit;color:inherit;background:none;border:0}
    input{min-width:0;flex:1;text-align:right;padding-inline:8px}
    button{border-radius:7px;min-height:34px;min-width:32px;color:#0064b8;cursor:pointer}
    button:disabled{color:#abb6c0;cursor:default}
    button:hover:enabled{background:#eaf3ff}button[aria-pressed=true]{background:#0064b8;color:white}
    .calendar{padding:8px;box-shadow:0 4px 14px #13284012}
    .days{display:grid;grid-template-columns:repeat(7,1fr);text-align:center;gap:2px}
    .days span{color:#637486}small{color:#ae3030}
  `]
})
export class CampaignDateComponent {
  @Input({required:true}) label='';
  @Input() min?:string|null;
  @Input() set value(iso:string|null|undefined){
    this.saved=iso?.slice(0,10) ?? '';
    this.text=this.saved.split('-').reverse().join('.');
    this.invalid=false;
  }
  get value(){return this.saved;}
  @Output() valueChange=new EventEmitter<string>();
  @Input() set invalidText(text:string){
    if(text){this.text=text;this.invalid=true;}
  }
  @Output() invalidChange=new EventEmitter<string>();
  private saved='';
  readonly months=CALENDAR_MONTHS;
  readonly weekdays=['א','ב','ג','ד','ה','ו','ש'];
  open=false;
  invalid=false;
  text='';
  month=0;
  year=0;
  offset=1;
  days:{iso:string;number:number}[]=[];
  toggle(){
    this.open=!this.open;
    if(!this.open)return;
    const date=parseIsoDate(this.value) ?? parseIsoDate(this.min) ?? new Date();
    this.year=date.getFullYear();this.month=date.getMonth();this.move(0);
  }
  move(delta:number){
    const first=new Date(this.year,this.month+delta,1);
    this.month=first.getMonth();this.year=first.getFullYear();this.offset=first.getDay()+1;
    const length=new Date(this.year,this.month+1,0).getDate();
    this.days=Array.from({length},(_,i)=>({number:i+1,iso:isoDate(new Date(this.year,this.month,i+1))}));
  }
  type(text:string){this.text=text;this.invalid=false;}
  commit(){
    const text=this.text.trim();
    const iso=text.split('.').reverse().join('-');
    if(text && (!/^\d{4}-\d{2}-\d{2}$/.test(iso)|| !parseIsoDate(iso))){
      this.invalid=true;this.invalidChange.emit(text);return;
    }
    this.pick(iso);
  }
  pick(iso:string){
    const changed=iso!==this.saved;
    this.open=false;this.value=iso;this.invalidChange.emit('');
    if(changed)this.valueChange.emit(iso);
  }
}
