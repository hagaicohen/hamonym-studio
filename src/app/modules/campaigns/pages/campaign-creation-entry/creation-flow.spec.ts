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
    expect(decideCreation([a, draft, pending, a])).toEqual({kind:'open', organization:a});
  });
  it('offers only active choices and honors a rechecked selection', () => {
    expect(decideCreation([a, pending, b])).toEqual({kind:'choose', options:[a,b]});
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
  it('waits for the submitted organization, then continues with that organization', () => {
    expect(decideCreation([pending]).kind).toBe('waiting');
    expect(decideCreation([a,pending], pending.id).kind).toBe('waiting');
    const approved = {...pending, status:'active'};
    expect(decideCreation([a,approved], pending.id)).toEqual({kind:'open', organization:approved});
  });
});
