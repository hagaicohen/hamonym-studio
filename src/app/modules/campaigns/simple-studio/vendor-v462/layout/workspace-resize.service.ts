import { Injectable, OnDestroy } from '@angular/core';

/** Angular-owned workspace layout interaction layer.
 * Replaces legacy scripts 031–034 without changing existing DOM/CSS contracts.
 * BACKEND: none. These are viewport-local UI preferences only.
 */
@Injectable({providedIn: 'root'})
export class WorkspaceResizeService implements OnDestroy {
  private readonly aborter = new AbortController();
  private readonly attached = new WeakSet<HTMLElement>();
  private readonly resizeCallbacks: Array<() => void> = [];
  private started = false;
  private readonly panelResets: Array<() => void> = [];

  resetPanels(): void { this.panelResets.forEach(reset => reset()); }

  private read(key:string, fallback:number):number {
    try { const value = Number(localStorage.getItem(key)); return Number.isFinite(value) && value > 0 ? value : fallback; }
    catch { return fallback; }
  }
  private save(key:string, width:number):void {
    try { localStorage.setItem(key,String(width)); } catch { /* blocked storage */ }
  }
  private on<T extends Event>(node:EventTarget, name:string, fn:(e:T)=>void):void {
    node.addEventListener(name, fn as EventListener, {signal:this.aborter.signal});
  }
  private resize(fn:()=>void):void {this.resizeCallbacks.push(fn);this.on(window,'resize',fn);}

  start():void {
    if(this.started) return;
    this.started=true;
    this.setupWorkspace();
    this.setupWizard();
    // v4.62: no observer. The sidebar, inspector and management shell (#huManager, #huMenu) are mounted once
    // before this runs and never replaced, so each splitter is attached here once.
  }

  setupWorkspace():void {
    const ws=document.querySelector<HTMLElement>('.workspace');
    if(!ws)return;
    const sidebar=ws.querySelector<HTMLElement>(':scope > .sidebar');
    const inspector=ws.querySelector<HTMLElement>(':scope > .inspector');
    const manager=document.getElementById('huManager');
    if (sidebar && inspector) {
      this.setupPanel(ws, inspector, sidebar, 'left');
      this.setupPanel(ws, sidebar, inspector, 'right');
    }
    const menu=document.querySelector<HTMLElement>('#huManager > #huMenu');
    if(menu)this.setupNavigation(ws,menu,'--ham-menu-width','hamonym.contentMenuWidth',205,165,430);
    if(manager)this.setupManagement(ws,manager);
  }

  private setupPanel(ws: HTMLElement, panel: HTMLElement, other: HTMLElement, side: 'left' | 'right'): void {
    const left = side === 'left';
    const handle = panel.querySelector<HTMLElement>(left ? ':scope > .ham-inspector-resizer' : ':scope > .ham-workspace-tree-resizer');
    if(!handle||this.attached.has(handle))return;
    this.attached.add(handle);
    const [key, prop, preferred, min, limit] = left
      ? ['hamonym.inspectorWidth', '--ham-inspector-width', 320, 280, 520] as const
      : ['hamonym.treeWidth', '--ham-tree-width', 250, 200, 420] as const;
    const desktop = matchMedia('(min-width: 861px)');
    const direction = left ? 1 : -1;
    const apply=(raw:number,store=false)=>{
      const rail = ws.classList.contains('studio-canvas-first') ? 72 : 0;
      const inline = getComputedStyle(panel).position !== 'absolute' && getComputedStyle(other).position !== 'absolute';
      const available = ws.clientWidth - rail - 420 - (inline ? other.getBoundingClientRect().width : 0);
      const max = Math.max(min, Math.min(limit, inline ? available : ws.clientWidth - rail - 32));
      const width = Math.max(min, Math.min(max, Math.round(raw || preferred)));
      ws.style.setProperty(prop, Math.max(min, Math.min(limit, Math.round(raw || preferred))) + 'px');
      handle.setAttribute('aria-valuemin', String(min));
      handle.setAttribute('aria-valuemax', String(max));
      handle.setAttribute('aria-valuenow', String(width));
      if (store) { ws.style.setProperty(prop, width + 'px'); this.save(key, width); }
      return width;
    };
    let requested = this.read(key, preferred);
    const resize = (raw: number, store = false) => {
      if (!desktop.matches) return;
      const applied = apply(raw, store);
      if (store) requested = applied;
    };
    resize(requested);
    this.panelResets.push(() => {
      requested = preferred;
      this.save(key, preferred);
      resize(preferred);
    });
    let pointer: number | null = null;
    let startX = 0;
    let startWidth: number = preferred;
    this.on<PointerEvent>(handle, 'pointerdown', event => {
      if (!desktop.matches || event.button !== 0 || pointer !== null) return;
      event.preventDefault();
      pointer = event.pointerId;
      startX = event.clientX;
      startWidth = panel.getBoundingClientRect().width || preferred;
      handle.setPointerCapture(pointer);
      document.body.classList.add('ham-inspector-resizing');
    });
    this.on<PointerEvent>(handle, 'pointermove', event => {
      if (pointer === event.pointerId) resize(startWidth + direction * (event.clientX - startX));
    });
    const finish = (event: PointerEvent) => {
      if (pointer !== event.pointerId) return;
      pointer = null;
      document.body.classList.remove('ham-inspector-resizing');
      if (event.type === 'pointerup') resize(startWidth + direction * (event.clientX - startX), true);
      else resize(requested);
    };
    this.on<PointerEvent>(handle, 'pointerup', finish);
    this.on<PointerEvent>(handle, 'pointercancel', finish);
    this.on<PointerEvent>(handle, 'lostpointercapture', finish);
    this.on<KeyboardEvent>(handle, 'keydown', event => {
      if (!desktop.matches || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      resize(panel.getBoundingClientRect().width + direction * (event.key === 'ArrowRight' ? 16 : -16), true);
    });
    this.on<MouseEvent>(handle, 'dblclick', () => resize(preferred, true));
    this.resize(() => resize(requested));
  }

  private setupNavigation(ws:HTMLElement,element:HTMLElement,prop:string,key:string,preferred:number,min:number,max:number):void {
    if(element.querySelector(':scope > .ham-navigation-splitter'))return;
    const bar=document.createElement('div');bar.className='ham-navigation-splitter';
    bar.setAttribute('role','separator');bar.setAttribute('aria-orientation','vertical');
    bar.setAttribute('aria-label','גרור לשינוי רוחב התפריט');
    bar.title='גרור שמאלה להרחבה, ימינה לצמצום';element.appendChild(bar);
    const apply=(value:number,store=false)=>{
      const limit=Math.max(min,Math.min(max,Math.floor(window.innerWidth*.54)));
      const width=Math.max(min,Math.min(limit,Math.round(value)));
      ws.style.setProperty(prop,width+'px');if(store)this.save(key,width);return width;
    };
    apply(this.read(key,preferred));
    let x=0,start=preferred,dragging=false;
    this.on<PointerEvent>(bar,'pointerdown',e=>{
      if(e.button!==0||window.innerWidth<=860)return;
      e.preventDefault();dragging=true;x=e.clientX;
      start=parseFloat(getComputedStyle(ws).getPropertyValue(prop))||element.getBoundingClientRect().width;
      document.body.classList.add('ham-nav-resizing');
    });
    this.on<PointerEvent>(document,'pointermove',e=>{if(dragging)apply(start+x-e.clientX);});
    const finish=(e:PointerEvent)=>{
      if(!dragging)return;dragging=false;document.body.classList.remove('ham-nav-resizing');
      if(e.type==='pointerup')apply(start+x-e.clientX,true);
    };
    this.on<PointerEvent>(document,'pointerup',finish);
    this.on<PointerEvent>(document,'pointercancel',finish);
    this.on<MouseEvent>(bar,'dblclick',()=>{apply(preferred,true);});
    this.resize(()=>{const width=parseFloat(getComputedStyle(ws).getPropertyValue(prop));if(width>0)apply(width);});
  }

  private setupManagement(ws:HTMLElement,manager:HTMLElement):void {
    if(manager.querySelector('.ham-management-boundary'))return;
    const handle=document.createElement('div');handle.className='ham-management-boundary';
    handle.title='גררו שמאלה להרחבת אזור הסקירה';handle.setAttribute('role','separator');
    handle.setAttribute('aria-label','שינוי רוחב הסקירה');manager.appendChild(handle);
    const key='hamonym.managementPanelWidth',preferred=Math.min(740,window.innerWidth*.58);
    let width=this.read(key,preferred),x=0,start=width,pointer:number|null=null;
    const apply=(value:number,save=false)=>{
      const max=Math.max(390,window.innerWidth-290);
      width=Math.round(Math.max(390,Math.min(max,Math.min(1100,value))));
      ws.style.setProperty('--ham-management-width',width+'px');if(save)this.save(key,width);
    };
    apply(width);
    this.on<PointerEvent>(handle,'pointerdown',e=>{
      if(e.button!==0||window.innerWidth<=860)return;
      e.preventDefault();pointer=e.pointerId;x=e.clientX;start=width;
      try{handle.setPointerCapture(pointer);}catch{};
      document.body.classList.add('ham-management-drag');
    });
    this.on<PointerEvent>(handle,'pointermove',e=>{if(pointer===e.pointerId)apply(start+x-e.clientX);});
    const finish=(e:PointerEvent)=>{
      if(pointer!==e.pointerId)return;pointer=null;document.body.classList.remove('ham-management-drag');apply(width,true);
    };
    this.on<PointerEvent>(handle,'pointerup',finish);
    this.on<PointerEvent>(handle,'pointercancel',finish);
    this.on<MouseEvent>(handle,'dblclick',()=>apply(preferred,true));
    this.resize(()=>apply(width));
  }

  setupWizard():void {
    const layout=document.querySelector<HTMLElement>('#hwWizard .hw-layout');
    const form=layout?.querySelector<HTMLElement>('.hw-form-pane');
    if(!layout||!form||this.attached.has(form))return;
    this.attached.add(form);
    const handle=document.createElement('div');handle.className='hw-form-splitter';
    handle.setAttribute('role','separator');handle.setAttribute('tabindex','0');
    handle.setAttribute('aria-label','גרור ימינה או שמאלה לשינוי רוחב אשף הקמפיין');
    handle.setAttribute('aria-orientation','vertical');
    handle.title='גרור ימינה או שמאלה לשינוי רוחב האשף · לחיצה כפולה לאיפוס הרוחב';
    form.appendChild(handle);
    const key='hamonym.wizardFormWidth',preferred=520,min=340;
    let size=this.read(key,preferred),startX=0,startWidth=size,pointer:number|null=null;
    const apply=(raw:number,store=false)=>{
      const total=layout.getBoundingClientRect().width||window.innerWidth;
      const max=Math.max(min,total-300);
      size=Math.round(Math.max(Math.min(min,max),Math.min(raw,max)));
      layout.style.setProperty('--hw-form-width',size+'px');
      handle.setAttribute('aria-valuenow',String(size));if(store)this.save(key,size);
    };
    apply(size);
    this.on<PointerEvent>(handle,'pointerdown',e=>{
      if(e.button!==0||window.innerWidth<=940)return;
      e.preventDefault();pointer=e.pointerId;startX=e.clientX;startWidth=size;
      try{handle.setPointerCapture(pointer);}catch{};
      document.body.classList.add('hw-split-dragging');
    });
    this.on<PointerEvent>(handle,'pointermove',e=>{
      if(pointer===e.pointerId)apply(startWidth+startX-e.clientX);
    });
    const finish=(e:PointerEvent)=>{
      if(pointer!==e.pointerId)return;
      pointer=null;document.body.classList.remove('hw-split-dragging');apply(size,true);
    };
    this.on<PointerEvent>(handle,'pointerup',finish);
    this.on<PointerEvent>(handle,'pointercancel',finish);
    this.on<Event>(handle,'lostpointercapture',()=>{
      if(pointer!==null){pointer=null;document.body.classList.remove('hw-split-dragging');apply(size,true);}
    });
    this.on<MouseEvent>(handle,'dblclick',()=>apply(preferred,true));
    this.on<KeyboardEvent>(handle,'keydown',e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault();apply(size+(e.key==='ArrowLeft'?24:-24),true);
      }
    });
    this.resize(()=>{if(window.innerWidth>940)apply(size);});
  }

  ngOnDestroy():void {
    this.aborter.abort();
    document.body.classList.remove('ham-nav-resizing','hw-split-dragging','ham-management-drag','ham-inspector-resizing');
  }
}
