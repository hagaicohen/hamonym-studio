import { Component, EventEmitter, Input, Output } from '@angular/core';
import { Reward, WizardReward } from './wizard.types';
import { RewardDrawerComponent } from './reward-drawer.component';
export type { WizardReward } from './wizard.types';

@Component({selector:'ham-wizard-rewards',standalone:true,imports:[RewardDrawerComponent],
  templateUrl:'./wizard-rewards.component.html',styleUrl:'./wizard-rewards.component.css'})
export class WizardRewardsComponent {
  @Input() rewards: WizardReward[] = [];
  @Output() remove = new EventEmitter<number>();
  @Output() save = new EventEmitter<{index:number;patch:Reward}>();
}
