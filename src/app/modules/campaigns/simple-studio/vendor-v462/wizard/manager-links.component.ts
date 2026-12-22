import { Component, Input, inject } from '@angular/core';
import { PUBLIC_CONTACT, validEmail, validPhone } from './manager-session';

@Component({
  standalone:true, selector:'ham-manager-links',
  template:`
    @if (email) { <a dir="ltr" [href]="'mailto:'+email">{{email}}</a> }
    @if (phone) { <a dir="ltr" [href]="'tel:'+number">{{phone}}</a> }
  `,
  styles:[':host{display:contents} a{display:block;overflow-wrap:anywhere;color:inherit;text-decoration:underline}']
})
export class ManagerLinksComponent {
  private readonly visible=inject(PUBLIC_CONTACT,{optional:true});
  email='';
  phone='';
  number='';
  @Input() set revision(key:string) {
    const contact=key && this.visible ? this.visible(key) : {};
    this.email=contact.email && validEmail(contact.email) ? contact.email : '';
    this.phone=contact.phone && validPhone(contact.phone) ? contact.phone : '';
    this.number=this.phone.replace(/[^+0-9]/g,'');
  }
}
