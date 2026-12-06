import { Component, computed, input, signal } from '@angular/core';

export function profileImageUrl(value?: string | null): string {
  const url = value?.trim() ?? '';
  return /^(https?:\/\/|data:image\/|\/(?![\/\\]))/i.test(url) ? url : '';
}

@Component({
  selector: 'app-profile-avatar',
  standalone: true,
  host: { 'aria-hidden': 'true' },
  template: `
    @if (source(); as url) {
      <img [src]="url" alt="" referrerpolicy="no-referrer" (error)="imageFailed(url)" />
    } @else {
      {{ initials() }}
    }
  `,
  styles: [`
    :host { display: grid; place-items: center; width: 100%; height: 100%; min-width: 0; min-height: 0; }
    img { display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; object-fit: cover; border-radius: 50%; }
  `],
})
export class ProfileAvatarComponent {
  readonly name = input.required<string>();
  readonly photo = input<string | null>();
  readonly fallbackPhoto = input<string | null>();
  private readonly failed = signal<ReadonlySet<string>>(new Set());

  readonly source = computed(() =>
    [this.photo(), this.fallbackPhoto()].map(profileImageUrl)
      .find(url => url && !this.failed().has(url)) ?? '',
  );
  readonly initials = computed(() =>
    this.name().trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join(''),
  );

  imageFailed(url: string): void {
    this.failed.update(previous => new Set([...previous, url]));
  }
}
