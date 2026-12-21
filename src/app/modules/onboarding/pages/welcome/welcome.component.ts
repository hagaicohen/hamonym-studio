import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LucideAngularModule, Building2, Heart, Megaphone } from 'lucide-angular';
import { Router } from '@angular/router';
import { TopbarComponent } from '../../../../core/layout/topbar/topbar.component';
import { AuthService } from '../../../../core/services/auth.service';

@Component({
  selector: 'app-welcome',
  standalone: true,
  imports: [CommonModule, TopbarComponent, LucideAngularModule],
  templateUrl: './welcome.component.html',
  styleUrls: ['./welcome.component.css'],
})
export class WelcomeComponent {
  private router = inject(Router);
  private auth = inject(AuthService);
  get authenticated(): boolean { return !!this.auth.getToken(); }
  get fullName(): string { return this.authenticated ? this.auth.currentUser()?.full_name || this._loadUserName() : ''; }
  get userName(): string { return this.fullName.trim().split(/\s+/)[0]; }

  readonly cards = [
    {
      id: 'org',
      icon: Building2,
      title: 'אני רוצה לגייס כספים',
      description: 'יש לך עמותה, ארגון או מטרה שחשובה לך? הקם את מרחב הפעילות שלך והתחל לבנות קמפיין גיוס.',
      points: [
        'הקמת עמותה או ארגון במערכת',
        'יצירת דף קמפיין עם הסיפור שלך',
        'מעקב אחר תרומות ושגרירים',
      ],
      label: 'להקמת עמותה / ארגון',
      route: '/organization-registration',
    },
    {
      id: 'donate',
      icon: Heart,
      title: 'אני רוצה לתרום',
      description: 'גלה אנשים ויוזמות שעושים שינוי, בחר מטרה שמדברת אליך והיה חלק מההצלחה שלהם.',
      points: [
        'גילוי קמפיינים ומטרות לתמיכה',
        'תרומה בסכום שמתאים לך',
        'צפייה בתרומות ובקבלות שלך',
      ],
      label: 'למציאת קמפיין',
      route: '/campaigns/discover',
    },
    {
      id: 'ambassador',
      icon: Megaphone,
      title: 'אני רוצה להיות שגריר',
      description: 'המטרה חשובה לך? צור דף גיוס אישי, שתף עם חברים ומשפחה והגדל את ההשפעה שלך.',
      points: [
        'הצטרפות לקמפיין קיים',
        'קבלת דף שגריר אישי לשיתוף',
        'מעקב אחר הגיוס וההתקדמות שלך',
      ],
      label: 'להצטרפות כשגריר',
      route: '/campaigns/discover',
      queryParams: { mode: 'ambassador' },
    },
  ] as const;

  select(card: (typeof this.cards)[number]): void {
    this.router.navigate([card.route], {
      queryParams: 'queryParams' in card ? card.queryParams : {},
    });
  }

  private _loadUserName(): string {
    try {
      const raw = localStorage.getItem('user');
      return raw ? JSON.parse(raw)?.full_name ?? '' : '';
    } catch {
      return '';
    }
  }
}
