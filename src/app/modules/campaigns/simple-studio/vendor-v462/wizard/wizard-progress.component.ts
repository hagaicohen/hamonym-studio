import { Component, EventEmitter, inject, Input, Output } from '@angular/core';
import { WizardService } from './wizard.service';
@Component({selector:'ham-wizard-progress',standalone:true,templateUrl:'./wizard-progress.component.html',styleUrl:'./wizard-progress.component.css'})
export class WizardProgressComponent {
 @Input() step=0; @Input() simple=false;
 @Output() navigate = new EventEmitter<number>();
 readonly wizard = inject(WizardService);
 readonly shortSteps=['פרטים','מדיה','הסיפור','תרומות','מנהל'];
 readonly simpleSteps=['פרטי הדף','הגדרות תרומה','סיום'];
 readonly paths = [
   'M4 20h16M5 15l10-10 4 4-10 10H5z',
   'M3 4h18v16H3z M8 7.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3 M4 17l5-5 4 4 4-6 4 5',
   'M5 3h14v18H5z M8 8h8M8 12h8M8 16h5',
   'M12 20 4 12C-1 5 8 1 12 7c4-6 13-2 8 5z',
   'M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8 M4 21v-2a8 8 0 0 1 16 0v2'
 ];
 get simpleIndex(){return this.step===5?2:this.step===3?1:0}
 get simplePercent(){return Math.round((this.simpleIndex+1)/3*100)}
}
