import {NgTemplateOutlet} from '@angular/common';
import {Component, Input, OnChanges, inject} from '@angular/core';
import {DomSanitizer, SafeResourceUrl} from '@angular/platform-browser';
import {resolveVideoSource, VideoSource} from './video-source';

@Component({
  selector: 'ham-story-video',
  standalone: true,
  imports: [NgTemplateOutlet],
  styles: [`:host{display:block} iframe{display:block;border:0;width:100%;aspect-ratio:16/9}
    .story-player{position:relative;overflow:hidden;border-radius:8px;background:#142c40}
    .story-player video,.story-launch img{display:block;width:100%;height:auto}
    .story-launch{position:relative;display:grid;place-items:center;border:0;padding:0;width:100%;
      min-height:96px;cursor:pointer;color:white;background:transparent}
    .story-launch.over-file{position:absolute;inset:0;height:100%;min-height:0}
    .story-launch:focus-visible{outline:3px solid #75ceff;outline-offset:-4px}
    .story-launch svg{position:absolute;inset:0;margin:auto;width:clamp(44px,10%,64px);
      height:auto;max-height:90%;border-radius:50%;background:rgb(10 26 43 / 76%);fill:currentColor}
  `],
  template: `
    @if (archiveMedia) {
      @if (video && !failed) {
        <ng-template #playIcon>
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M19 13v22l17-11z"/></svg>
        </ng-template>
        <div class="story-player">
          @if (video.kind === 'file') {
            <video #file playsinline preload="metadata" [src]="video.url" [attr.poster]="poster || null"
              [controls]="fileStarted" (playing)="fileStarted = true" (error)="failed = true"></video>
            @if (!fileStarted) {
              <button class="story-launch over-file" type="button" aria-label="הפעלת סרטון"
                (click)="$event.stopPropagation(); startFile(file)"><ng-container *ngTemplateOutlet="playIcon"/></button>
            }
          } @else if (embed) {
            <iframe title="סרטון בסיפור הקמפיין" allow="autoplay; fullscreen; picture-in-picture"
              allowfullscreen [src]="embed" (error)="failed = true"></iframe>
          } @else {
            <button type="button" class="story-launch" aria-label="הפעלת סרטון" (click)="play($event)">
              @if (poster && !posterFailed) {
                <img [src]="poster" alt="" loading="lazy" (error)="posterFailed = true">
              }
              <ng-container *ngTemplateOutlet="playIcon"/>
            </button>
          }
        </div>
      }
    } @else if (video?.kind === 'file') {
      <video class="sb-video" controls [attr.preload]="deferFile ? 'none' : 'metadata'" [src]="video!.url" (error)="failed = true"></video>
    } @else if (embed) {
      <iframe title="סרטון במקטע הסיפור" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen [src]="embed"></iframe>
      <p>אם הסרטון חסום, יש לבדוק את הרשאת ההטמעה אצל ספק הווידאו.</p>
    } @else if (video) {
      <button type="button" (click)="play($event)">הפעלת סרטון</button>
    }
    @if (!archiveMedia && (!video || failed)) { <p class="sb-empty">הסרטון אינו זמין. בדקו את כתובת המקור והרשאות המדיה.</p> }
  `,
})
export class StoryVideoComponent implements OnChanges {
  @Input() source: unknown;
  @Input() deferFile = false;
  @Input() archiveMedia = false;
  @Input() poster = '';
  posterFailed = false;
  fileStarted = false;

  async startFile(file: HTMLVideoElement): Promise<void> {
    try { await file.play(); }
    catch { if (file.error) this.failed = true; }
  }
  private readonly sanitizer = inject(DomSanitizer);
  video: VideoSource | null = null;
  embed: SafeResourceUrl | null = null;
  failed = false;

  ngOnChanges(): void {
    this.video = resolveVideoSource(this.source);
    this.embed = null;
    this.failed = this.posterFailed = this.fileStarted = false;
  }

  play(event: Event): void {
    event.stopPropagation();
    if (this.video && this.video.kind !== 'file') {
      this.embed = this.sanitizer.bypassSecurityTrustResourceUrl(this.video.embedUrl);
    }
  }
}
