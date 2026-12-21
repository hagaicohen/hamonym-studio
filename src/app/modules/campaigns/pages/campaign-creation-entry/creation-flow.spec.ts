import { authReturnUrl, loginDestination } from '../../../auth/auth-navigation';
import { decideCreation, RESUME_CREATION } from './creation-flow';

describe('Campaign creation entry', () => {
  const a = {id:'a', status:'active'};
  const b = {id:'b', status:'active'};
  const draft = {id:'d', status:'draft'};
  const pending = {id:'p', status:'pending_review'};

  it('keeps the internal return target ahead of account defaults', () => {
    expect(authReturnUrl(RESUME_CREATION)).toBe('/campaigns?intent=create-campaign');
    expect(loginDestination(RESUME_CREATION, false, false, false)).toBe(RESUME_CREATION);
    expect(loginDestination(RESUME_CREATION, true, true, true)).toBe(RESUME_CREATION);
  });
  it('offers registration only for an empty membership list', () => {
    expect(decideCreation([]).kind).toBe('join');
    expect(decideCreation([{id:'x', status:'unknown'}]).kind).toBe('blocked');
  });
  it('opens the only active membership once', () => {
    expect(decideCreation([a, draft, a])).toEqual({kind:'open', organization:a});
  });
  it('offers eligible choices and honors a rechecked selection', () => {
    expect(decideCreation([a, pending, b])).toEqual({kind:'choose', options:[a,pending,b]});
    expect(decideCreation([a,b], b.id)).toEqual({kind:'open', organization:b});
  });
  it('never substitutes another organization after loss of access', () => {
    expect(decideCreation([a], b.id).kind).toBe('blocked');
    expect(decideCreation([], b.id).kind).toBe('blocked');
    expect(decideCreation([{...b, status:'suspended'}], b.id).kind).toBe('blocked');
  });
  it('resumes saved drafts without enrolling again', () => {
    expect(decideCreation([draft])).toEqual({kind:'resume', options:[draft]});
  });
  it('opens the submitted organization before and after approval without changing the selection', () => {
    expect(decideCreation([pending,draft])).toEqual({kind:'open', organization:pending});
    expect(decideCreation([a,pending], pending.id)).toEqual({kind:'open', organization:pending});
    const approved = {...pending, status:'active'};
    expect(decideCreation([a,approved], pending.id)).toEqual({kind:'open', organization:approved});
  });
  it('rejects revoked or unsubmitted selections even when another entity is active', () => {
    for (const status of ['rejected','suspended','changes_requested','deleted']) {
      expect(decideCreation([a,{...pending,status}],pending.id).kind).toBe('blocked');
    }
    expect(decideCreation([a,draft],draft.id).kind).toBe('resume');
    expect(decideCreation([pending,{...pending,id:'p2'}]).kind).toBe('choose');
  });
});
