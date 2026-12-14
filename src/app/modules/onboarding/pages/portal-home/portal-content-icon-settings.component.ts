import { Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { CONTENT_ICONS, CONTENT_ICON_TONES, ContentIcon, ContentIconSettings } from './portal-content.service';

@Component({
  host: { 'class': 'admin-mobile-optin' },
  selector:'app-portal-content-icon-settings', standalone:true, imports:[FormsModule,HmIconComponent],
  template:`<label>
    אייקון <span class="icon-choice">
      @if (settings().icon; as icon) { <app-icon [name]="icon" [size]="17" /> }
      <select [class.publication-select]="publicationControls()" [ngModel]="settings().icon ?? null" (ngModelChange)="setIcon($event)">
        <option [ngValue]="null">ללא אייקון</option>
        @for (item of icons; track item[0]) { <option [ngValue]="item[0]">{{item[1]}}</option> }
      </select>
    </span>
  </label>
  @if (settings().icon) {
    <label>צבע האייקון
      <select [class.publication-select]="publicationControls()" [ngModel]="settings().iconTone ?? null" (ngModelChange)="update.emit({icon:settings().icon,iconTone:$event})">
        @for (tone of tones; track tone.value) { <option [ngValue]="tone.value">{{tone.label}}</option> }
      </select>
    </label>
  }`,
  styleUrls: ['./portal-content-select.css', '../../../platform/styles/admin-mobile.css'],
  styles:[`:host,label{display:grid;gap:6px} .icon-choice{display:flex;align-items:center;gap:8px}
    select:not(.publication-select){box-sizing:border-box;min-width:0;width:100%;height:36px;padding:0 10px;border:1px solid var(--portal-border,#dce2ec);
    border-radius:6px;background:#fff;color:inherit;font:inherit}`],
})
export class PortalContentIconSettingsComponent {
  readonly publicationControls = input(false);
  readonly settings = input.required<ContentIconSettings>();
  readonly update = output<ContentIconSettings>();
  readonly icons = Object.entries(CONTENT_ICONS);
  readonly tones = CONTENT_ICON_TONES;
  setIcon(icon:ContentIcon|null) { this.update.emit({icon,iconTone:this.settings().iconTone}); }
}
