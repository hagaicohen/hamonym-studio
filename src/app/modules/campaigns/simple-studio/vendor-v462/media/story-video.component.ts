import {Component, Input, OnChanges, inject} from '@angular/core';
import {DomSanitizer, SafeResourceUrl} from '@angular/platform-browser';
import {resolveVideoSource, VideoSource} from './video-source';

@Component({
  selector: 'ham-story-video',
  standalone: true,
  styles: [`:host{display:block} iframe{display:block;border:0;width:100%;aspect-ratio:16/9}`],
  template: `
    @if (video?.kind === 'file') {
      <video class="sb-video" controls [attr.preload]="deferFile ? 'none' : 'metadata'" [src]="video!.url" (error)="failed = true"></video>
    } @else if (embed) {
      <iframe title="סרטון במקטע הסיפור" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen [src]="embed"></iframe>
      <p>אם הסרטון חסום, יש לבדוק את הרשאת ההטמעה אצל ספק הווידאו.</p>
    } @else if (video) {
      <button type="button" (click)="play($event)">הפעלת סרטון</button>
    }
    @if (!video || failed) { <p class="sb-empty">הסרטון אינו זמין. בדקו את כתובת המקור והרשאות המדיה.</p> }
  `,
})
export class StoryVideoComponent implements OnChanges {
  @Input() source: unknown;
  @Input() deferFile = false;
  private readonly sanitizer = inject(DomSanitizer);
  video: VideoSource | null = null;
  embed: SafeResourceUrl | null = null;
  failed = false;

  ngOnChanges(): void {
    this.video = resolveVideoSource(this.source);
    this.embed = null;
    this.failed = false;
  }

  play(event: Event): void {
    event.stopPropagation();
    if (this.video && this.video.kind !== 'file') {
      this.embed = this.sanitizer.bypassSecurityTrustResourceUrl(this.video.embedUrl);
    }
  }
}
