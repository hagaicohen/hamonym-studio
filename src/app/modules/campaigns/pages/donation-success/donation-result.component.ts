import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { DonationStatusResult } from '../../services/donation.service';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { formatMoney } from '../../utils/donation-currency';
import { PaymentMarkComponent } from '../../shared/payment-marks.component';

@Component({
  selector: 'ham-donation-result',
  standalone: true,
  imports: [CommonModule, RouterModule, PaymentMarkComponent, HmIconComponent],
  templateUrl: './donation-result.component.html',
  styleUrls: ['./donation-result.component.css']
})
export class DonationResultComponent {
  @Input() donation: DonationStatusResult | null = null;
  @Input() pendingMethod: string | null = null;
  @Input() drawerProgress = false;
  @Input() initialCheck = false;
  @Input() delayed = false;
  @Input() cancelled = false;
  @Input() unavailable = false;
  @Input() rewardMessage = '';
  linkCopied = false;
  get ref(): string { return this.donation?.id || ''; }

  get formattedAmount(): string {
    return formatMoney(Number(this.donation?.amount), this.donation?.currency || 'ILS');
  }

  get formattedDate(): string {
    const iso = this.donation?.created_at ?? new Date().toISOString();
    const [y, m, d] = iso.slice(0, 10).split('-');
    const t = new Date(iso);
    const hh = String(t.getHours()).padStart(2, '0');
    const mm = String(t.getMinutes()).padStart(2, '0');
    return `${d}/${m}/${y} ${hh}:${mm}`;
  }

  get campaignTitle(): string {
    return this.donation?.campaign_title || '';
  }

  get campaignUrl(): string {
    return `${window.location.origin}/campaigns/${encodeURIComponent(this.donation?.campaign_slug || '')}/${encodeURIComponent(this.donation?.ambassador_slug || 'view')}`;
  }

  get receiptUrl(): string | null {
    return this.donation?.receipt_id ? `/receipts/${this.donation.receipt_id}` : null;
  }

  // Don't pitch account creation if the donor is already logged in, or this
  // donation is already linked to an account (e.g. they were logged in when
  // they donated, or a matching account already existed). has_account is a
  // boolean the backend computes from donor_user_id -- this public,
  // unauthenticated endpoint must never return the internal id itself
  // (2026-09-10, Launch Closure).
  get showCreateAccountPrompt(): boolean {
    return !localStorage.getItem('token') && !this.donation?.has_account;
  }

  // Email is deliberately NOT pre-filled here (2026-09-10, Launch Closure)
  // -- doing so would require the public success response to expose the
  // donor's email indefinitely to anyone holding the URL, not just the
  // donor themselves right after paying. The donor types it once on the
  // registration form instead; donor_name alone isn't sensitive the same
  // way and is already shown in plaintext elsewhere on this same page.
  get createAccountQueryParams(): Record<string, string> {
    const params: Record<string, string> = { returnUrl: '/my-donations' };
    if (this.donation?.donor_name) params['name'] = this.donation.donor_name;
    return params;
  }

  shareWhatsApp(): void {
    const text = encodeURIComponent(`תמכתי ב-${this.campaignTitle}! הצטרפו גם אתם: ${this.campaignUrl}`);
    window.open(`https://wa.me/?text=${text}`, '_blank');
  }

  shareFacebook(): void {
    const url = encodeURIComponent(this.campaignUrl);
    window.open(`https://www.facebook.com/sharer/sharer.php?u=${url}`, '_blank');
  }

  copyLink(): void {
    navigator.clipboard.writeText(this.campaignUrl).then(() => {
      this.linkCopied = true;
      setTimeout(() => this.linkCopied = false, 2000);
    });
  }

}
