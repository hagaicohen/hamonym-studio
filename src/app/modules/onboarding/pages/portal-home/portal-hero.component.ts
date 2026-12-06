import { Component, input, model, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { isLocalPortalAcceptance } from './portal-settings.service';

@Component({
  selector:'app-portal-hero', standalone:true, imports:[FormsModule,HmIconComponent],
  templateUrl:'./portal-hero.component.html', styleUrl:'./portal-hero.component.css',
})
export class PortalHeroComponent {
  readonly variant = input<'home'|'discovery'>('home');
  readonly subtitle = input<string>();
  readonly title = input<string>();
  readonly image = input<string|null>();
  readonly query = model('');
  readonly submitted = output<void>();
  readonly showPhoto = isLocalPortalAcceptance();
}
