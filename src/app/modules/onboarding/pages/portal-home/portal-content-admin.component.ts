import { AdminMobileCardDirective, AdminMobileDetailsComponent, injectAdminMobile } from '../../../../shared/components/admin-mobile/admin-mobile-presentation';
import { AdminMobileRecordComponent } from '../../../../shared/components/admin-mobile/admin-mobile-record.component';
import { AdminMobileFiltersComponent } from '../../../../shared/components/admin-mobile/admin-mobile-filters.component';
import helpGuides from './portal-help-guides.json';
import { Component, ElementRef, HostListener, Injector, OnDestroy, OnInit, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { isPortalContentExpired } from './portal-content-card.cjs';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { contentStory, PortalStoryEditorComponent } from './portal-story-editor.component';
import type { StoryNode } from '../../../campaigns/simple-studio/vendor-v462/public-page/parts/story-node';
import { PortalContentIconSettingsComponent } from './portal-content-icon-settings.component';
import { PortalContentImageComponent } from './portal-content-render.component';
import { RichTextEditorComponent } from '../../../../shared/ui/rich-text-editor/rich-text-editor.component';
import { CONTENT_TYPES, ContentBlock, ContentDocument, ContentRow, PortalContentService } from './portal-content.service';


@Component({
  host: { 'class': 'admin-mobile-optin' },
  selector:'app-portal-content-admin', standalone:true, imports: [AdminMobileCardDirective, AdminMobileDetailsComponent, AdminMobileRecordComponent, AdminMobileFiltersComponent, DatePipe,RouterLink,HmIconComponent,FormsModule,RichTextEditorComponent,PortalContentImageComponent,PortalStoryEditorComponent,PortalContentIconSettingsComponent],
  templateUrl:'./portal-content-admin.component.html', styleUrls: ['./portal-content-admin.component.css','./portal-content-select.css', '../../../platform/styles/admin-mobile.css', '../../../platform/styles/admin-mobile-foundation.css'],
})
export class PortalContentAdminComponent implements OnInit, OnDestroy {
  readonly mobile = injectAdminMobile();
  isHelpGuide(slug: string): boolean { return helpGuides.some(guide => guide.slug === slug); }

  helpAwaitingAcceptance(doc: ContentDocument): boolean {
    return this.isHelpGuide(doc.slug) && /ממתין לבדיקת קבלה|ממתינה לבדיקת קבלה/.test(
      JSON.stringify(doc).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
    );
  }
  readonly store = inject(PortalContentService);
  readonly homeAreaVisible = input(false);
  readonly changed = output<void>();
  readonly preview = output<void>();
  readonly homePreview = output<void>();
  readonly types = Object.entries(CONTENT_TYPES);
  readonly typeLabels = CONTENT_TYPES;
  query = '';
  typeFilter = '';
  statusFilter = '';
  order: 'newest'|'oldest'|'title' = 'newest';
  expanded = false;
  readonly visibilityPending = signal<ReadonlySet<string>>(new Set());
  readonly visibilitySaved = signal<ReadonlySet<string>>(new Set());
  readonly visibilityErrors = signal<Record<string,string>>({});
  readonly expired = isPortalContentExpired;
  message = '';
  readonly loading = signal(false);
  readonly loadError = signal('');
  row?: ContentRow;
  document?: ContentDocument;
  advanced = false;
  busy = false;
  readonly saving = signal(false);
  readonly dirty = signal(false);
  saveError = false;
  removedEditor = false;
  deleteTarget?: ContentRow;
  readonly deleting = signal(false);
  readonly deleteError = signal('');
  readonly deleteNotice = signal('');
  private savedDocument = '';
  private readonly injector = inject(Injector);
  private readonly editorHeading = viewChild<ElementRef<HTMLElement>>('editorHeading');
  private readonly newButton = viewChild<ElementRef<HTMLButtonElement>>('newButton');
  private readonly deleteDialog = viewChild<ElementRef<HTMLDialogElement>>('deletePublication');
  private readonly editorDrawer = viewChild<ElementRef<HTMLDialogElement>>('editorDrawer');
  private readonly newDialog = viewChild<ElementRef<HTMLDialogElement>>('newPublication');
  manualSlug = false;
  editorVersion = 0;

  private readonly saveForPortal = async () => {
    if (this.busy) return false;
    if (!this.dirty()) return true;
    await this.save();
    return !this.dirty() && !this.saveError;
  };
  ngOnInit() {
    this.store.saveOpenEditor = this.saveForPortal;
    void this.load();
  }
  ngOnDestroy() {
    if (this.store.saveOpenEditor === this.saveForPortal) this.store.saveOpenEditor = undefined;
    this.store.editing.set(null);
    this.store.editingId.set(undefined);
    this.store.preventEditorExit.set(false);
    this.store.editorDirty.set(false);
    this.changed.emit();
  }

  @HostListener('window:beforeunload', ['$event'])
  protectPage(event: BeforeUnloadEvent) {
    if (this.dirty() || this.busy) {
      event.preventDefault();
      event.returnValue = '';
    }
  }
  async load() {
    if (this.loading()) return;
    this.loading.set(true);
    this.loadError.set('');
    try { await this.store.load(); }
    catch (error) {
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      this.loadError.set(status === 401 ? 'נדרשת התחברות מחדש כדי לטעון את הפרסומים.' :
        status === 403 ? 'אין לחשבון הרשאה לצפות בפרסומים.' : 'טעינת הפרסומים נכשלה. אפשר לנסות שוב.');
    } finally { this.loading.set(false); }
  }
  get rows() {
    const query = this.query.trim().toLocaleLowerCase();
    return this.store.rows().filter(row => (!this.typeFilter || row.draft.type === this.typeFilter) &&
      (!this.statusFilter || this.visibilityState(row) === this.statusFilter) &&
      (row.draft.title + ' ' + row.draft.summary).toLocaleLowerCase().includes(query))
      .sort((a,b) => {
        if (this.order === 'title') return a.draft.title.localeCompare(b.draft.title,'he');
        if (!a.createdAt || !b.createdAt) return Number(!!b.createdAt)-Number(!!a.createdAt);
        return this.order === 'newest' ? b.createdAt.localeCompare(a.createdAt) : a.createdAt.localeCompare(b.createdAt);
      });
  }
  visibilityState(row:ContentRow) {
    if (this.expired(row.draft.expiresOn)) return 'expired';
    return row.draft.showOnHome && !row.archived ? 'visible' : 'hidden';
  }
  resetFilters() {
    this.query = this.typeFilter = this.statusFilter = '';
    this.order = 'newest';
  }
  async setVisibility(row:ContentRow, field:'showOnHome'|'showInStrip', event:Event) {
    const control = event.target as HTMLInputElement;
    if (this.visibilityPending().has(row.id)) return;
    this.visibilityPending.update(keys=>new Set([...keys,row.id]));
    this.visibilityErrors.update(errors=>({...errors,[row.id]:''}));
    this.visibilitySaved.update(keys=>new Set([...keys].filter(id=>id!==row.id)));
    try {
      await this.store.updateVisibility(row,{[field]:control.checked});
      this.visibilitySaved.update(keys=>new Set([...keys,row.id]));
      this.changed.emit();
    } catch (error) {
      control.checked = !!row.draft[field];
      this.visibilityErrors.update(errors=>({...errors,[row.id]:error instanceof HttpErrorResponse && error.status === 409
        ? 'הגרסה השתנתה. רעננו את הטבלה לפני ניסיון נוסף.' : 'שמירת הנראות נכשלה.'}));
    } finally {
      this.visibilityPending.update(keys=>new Set([...keys].filter(id=>id!==row.id)));
    }
  }
  status(row:ContentRow) { return row.archived ? 'בארכיון' : row.public ? 'מפורסם' : 'טיוטה'; }
  private block(type:ContentBlock['type']):ContentBlock {
    return {id:crypto.randomUUID(),type,text:'',url:'',alt:'',images:[]};
  }
  openNew() {
    if (!this.busy) this.newDialog()?.nativeElement.showModal();
  }
  cancelNew() { this.newDialog()?.nativeElement.close(); }
  private canReplace() {
    return !this.busy && (!this.dirty() || window.confirm('יש שינויים שלא נשמרו. לעבור בלי לשמור?'));
  }
  edit(row?:ContentRow, advanced = false, focus = true) {
    if (row && row.id === this.row?.id && this.document) {
      if (focus && !this.editorDrawer()?.nativeElement.open) this.editorDrawer()?.nativeElement.showModal();
      return true;
    }
    if (!this.canReplace()) return false;
    this.cancelNew();
    this.expanded = false;
    this.editorVersion++;
    this.manualSlug = !!row;
    this.row = row;
    this.removedEditor = false;
    this.document = row ? structuredClone(row.draft) : {
      slug:'',type:'announcement',title:'',summary:'',cover:'',coverAlt:'',
      blocks:[this.block('text')],campaign:null,showOnHome:true,pinned:false,sortOrder:0,intendedDate:'',
    };
    this.advanced = advanced || !!this.document.storyNodes && this.complex;
    if (this.advanced) this.document.storyNodes ??= contentStory(this.document.blocks);
    this.message = '';
    this.saveError = false;
    this.savedDocument = JSON.stringify(this.document);
    this.sync();
    if (focus) {
      const drawer = this.editorDrawer()?.nativeElement;
      if (drawer && !drawer.open) drawer.showModal();
      afterNextRender(()=>this.editorHeading()?.nativeElement.focus(),{injector:this.injector});
    }
    return true;
  }
  close(event?:Event) {
    event?.preventDefault();
    if (this.canReplace()) this.clearEditor();
  }
  private clearEditor() {
    this.editorDrawer()?.nativeElement.close();
    this.document = undefined;
    this.removedEditor = false;
    this.row = undefined;
    this.message = '';
    this.saveError = false;
    this.sync();
  }
  openDelete(row:ContentRow) {
    if (this.busy) return;
    this.deleteTarget = row;
    this.deleteError.set('');
    this.deleteNotice.set('');
    this.deleteDialog()?.nativeElement.showModal();
  }
  cancelDelete(event?:Event) {
    event?.preventDefault();
    if (!this.deleting()) this.deleteDialog()?.nativeElement.close();
  }
  onDeleteClosed() {
    this.deleteTarget = undefined;
    this.deleteError.set('');
  }
  get deleteBlocked() {
    return !!this.deleteTarget && this.row?.id === this.deleteTarget.id && this.dirty();
  }
  async confirmDelete() {
    const target = this.deleteTarget;
    if (!target || this.busy || this.deleteBlocked) return;
    this.setBusy(true);
    this.deleting.set(true);
    this.deleteError.set('');
    try {
      await this.store.remove(target);
      if (this.row?.id === target.id) {
        if (this.dirty()) {
          this.removedEditor = true;
          this.saveError = true;
          this.message = 'הפרסום הוסר. תוכן שהשתנה בזמן ההמתנה נשאר פתוח להעתקה.';
          this.sync();
        } else this.clearEditor();
      } else this.changed.emit();
      this.deleteNotice.set('הפרסום הוסר מהרשימה.');
      this.deleteDialog()?.nativeElement.close();
      afterNextRender(()=>this.newButton()?.nativeElement.focus(),{injector:this.injector});
    } catch (error) {
      this.deleteError.set(error instanceof HttpErrorResponse && error.status === 409
        ? 'הפרסום השתנה בשרת. סגרו את החלון ורעננו את הרשימה לפני ניסיון נוסף.'
        : 'הסרת הפרסום נכשלה. הפריט נשאר ברשימה.');
    } finally {
      this.deleting.set(false);
      this.setBusy(false);
    }
  }
  previewRow(row:ContentRow) {
    if (this.edit(row,false,false)) this.preview.emit();
  }
  private updateDirty() {
    const dirty = !!this.document && JSON.stringify(this.document) !== this.savedDocument;
    if (dirty && !this.dirty() && !this.saveError) this.message = '';
    this.dirty.set(dirty);
    this.store.editorDirty.set(dirty);
  }
  sync() {
    this.updateDirty();
    const document = this.removedEditor ? undefined : this.document;
    this.store.editingId.set(document ? this.row?.id : undefined);
    this.store.editing.set(document ? {...structuredClone(document),contentId:this.row?.id,publishedAt:this.row?.public?.publishedAt,createdAt:this.row?.createdAt,updatedAt:new Date().toISOString()} : null);
    this.changed.emit();
  }
  get complex() {
    const doc = this.document;
    if (!doc) return false;
    if (doc.storyNodes) {
      const node = doc.storyNodes[0];
      return doc.storyNodes.length !== 1 || node?.['type'] !== 'text' || !!node['linkUrl'] ||
        Object.values(node['style'] ?? {}).some(style=>Object.keys(style as object).length > 0);
    }
    return doc.blocks.length !== 1 || doc.blocks[0]?.type !== 'text';
  }
  get simpleText(): string {
    return this.document?.storyNodes?.[0]?.['value'] ?? this.document?.blocks[0]?.text ?? '';
  }
  setSimpleText(value:string) {
    if (!this.document || this.complex) return;
    if (this.document.storyNodes) this.document.storyNodes[0]['value'] = value;
    else this.document.blocks[0].text = value;
    this.sync();
  }
  useAdvanced() {
    if (!this.document) return;
    this.document.storyNodes ??= contentStory(this.document.blocks);
    this.advanced = true;
    this.sync();
  }
  updateStory(nodes:StoryNode[]) {
    if (!this.document) return;
    this.document.storyNodes = nodes;
    this.sync();
  }
  updateTitle(title:string) {
    if (!this.document) return;
    this.document.title = title;
    if (!this.manualSlug) this.document.slug = this.slugify(title);
    this.sync();
  }
  updateSlug(value:string) {
    if (!this.document) return;
    this.manualSlug = !!value;
    this.document.slug = this.slugify(value || this.document.title);
    this.sync();
  }
  private slugify(value:string) {
    return value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,'-').slice(0,100).replace(/^-+|-+$/g,'');
  }
  async image(event:Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    const doc = this.document;
    if (!file || !doc || this.busy) return;
    this.setBusy(true);
    try {
      const {asset} = await this.store.upload(file,'card');
      doc.cover = asset;
      this.sync();
    } catch (error) { this.message = error instanceof Error && !(error instanceof HttpErrorResponse) ? error.message : 'העלאת התמונה נכשלה.'; }
    finally { this.setBusy(false); }
  }
  private setBusy(value:boolean) {
    this.busy = value;
    this.store.preventEditorExit.set(value);
  }
  async save(action = 'save') {
    if (!this.document || this.busy || this.removedEditor) return;
    if (action === 'save' && (!this.document.slug || !this.document.title.trim())) {
      this.saveError = true;
      this.message = 'יש להזין כותרת וכתובת לפרסום.';
      return;
    }
    if (action !== 'save' && !window.confirm('לאשר את הפעולה על הגרסה השמורה?')) return;
    const submitted = structuredClone(this.document);
    const submittedDocument = JSON.stringify(submitted);
    this.message = '';
    this.saveError = false;
    this.setBusy(true);
    this.saving.set(true);
    try {
      this.row = await this.store.save(action,this.row,submitted,action === 'publish');
      if (action === 'save') this.savedDocument = submittedDocument;
      this.sync();
      this.message = action === 'save'
        ? this.dirty() ? 'הגרסה שנשלחה נשמרה. שינויים שנעשו אחריה עדיין ממתינים לשמירה.' : 'נשמר בהצלחה'
        : 'הפעולה הושלמה בהצלחה.';
    } catch (error) {
      this.saveError = true;
      this.message = error instanceof HttpErrorResponse && error.error?.error === 'help-acceptance-pending'
        ? 'המדריך כולל פעולות שממתינות לבדיקת קבלה. בדקו ועדכנו את התוכן לפני הפרסום.'
        : error instanceof HttpErrorResponse && error.status === 409
        ? 'הגרסה השתנתה בשרת. העריכה הנוכחית נשארה פתוחה.'
        : 'השמירה נכשלה. התוכן שהזנתם נשמר בעורך ואפשר לנסות שוב.';
    } finally {
      this.saving.set(false);
      this.setBusy(false);
    }
  }
}
